package codex

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/klauspost/compress/zstd"

	"TokenPulse/internal/domain"
	"TokenPulse/internal/pricing"
	"TokenPulse/internal/provider/antigravity"
)

type rawLine struct {
	Timestamp string          `json:"timestamp"`
	Type      string          `json:"type"`
	Payload   json.RawMessage `json:"payload"`
}

type sessionMetaPayload struct {
	ID             string          `json:"id"`
	ParentThreadID string          `json:"parent_thread_id"`
	Originator     string          `json:"originator"`
	Source         json.RawMessage `json:"source"`
	CLIVersion     string          `json:"cli_version"`
}

type sourceObject struct {
	Subagent *struct {
		Other       string `json:"other"`
		ThreadSpawn *struct {
			ParentThreadID string `json:"parent_thread_id"`
		} `json:"thread_spawn"`
	} `json:"subagent"`
}

type turnContextPayload struct {
	Model           string `json:"model"`
	Effort          string `json:"effort"`
	ReasoningEffort string `json:"reasoning_effort"`
}

type eventMsgPayload struct {
	Type    string          `json:"type"`
	Message string          `json:"message"`
	Info    *tokenCountInfo `json:"info"`
}

type responseItemPayload struct {
	Type    string `json:"type"`
	Role    string `json:"role"`
	Content []struct {
		Text string `json:"text"`
	} `json:"content"`
}

type tokenCountInfo struct {
	LastTokenUsage  *usageBlock `json:"last_token_usage"`
	TotalTokenUsage *usageBlock `json:"total_token_usage"`
}

type usageBlock struct {
	InputTokens           int64 `json:"input_tokens"`
	CachedInputTokens     int64 `json:"cached_input_tokens"`
	CacheWriteInputTokens int64 `json:"cache_write_input_tokens"`
	OutputTokens          int64 `json:"output_tokens"`
	ReasoningOutputTokens int64 `json:"reasoning_output_tokens"`
	TotalTokens           int64 `json:"total_tokens"`
}

type sessionIndexRow struct {
	ID         string `json:"id"`
	ThreadName string `json:"thread_name"`
}

// ParseResult 描述单个 Codex rollout 文件的只读解析结果。
type ParseResult struct {
	SessionID       string
	ParentSessionID string
	SessionTitle    string
	Records         []domain.RequestRecord
}

// DiscoverRollouts 递归扫描 ~/.codex/sessions 与 ~/.codex/archived_sessions 下全部 .jsonl 与 .jsonl.zst 文件。
// Codex CLI、Codex Desktop App 与 IDE 扩展共享同一份会话账本目录；较早会话由客户端自动压缩为 .jsonl.zst。
func DiscoverRollouts(codexHome string) ([]string, error) {
	if strings.TrimSpace(codexHome) == "" {
		return nil, nil
	}
	var out []string
	for _, sub := range []string{"sessions", "archived_sessions"} {
		dir := filepath.Join(codexHome, sub)
		if _, err := os.Stat(dir); err != nil {
			continue
		}
		err := filepath.WalkDir(dir, func(path string, d os.DirEntry, walkErr error) error {
			if walkErr != nil {
				return nil
			}
			if d.IsDir() {
				return nil
			}
			lower := strings.ToLower(d.Name())
			if strings.HasPrefix(lower, "rollout-") &&
				(strings.HasSuffix(lower, ".jsonl") || strings.HasSuffix(lower, ".jsonl.zst")) {
				out = append(out, path)
			}
			return nil
		})
		if err != nil {
			return out, err
		}
	}
	return out, nil
}

// LoadSessionTitles 从 ~/.codex/session_index.jsonl 只读加载会话标题（同 ID 取最后一条 thread_name）。
func LoadSessionTitles(codexHome string) map[string]string {
	titles := make(map[string]string)
	if strings.TrimSpace(codexHome) == "" {
		return titles
	}
	p := filepath.Join(codexHome, "session_index.jsonl")
	f, err := os.Open(p)
	if err != nil {
		return titles
	}
	defer f.Close()

	reader := bufio.NewReaderSize(f, 32*1024)
	for {
		line, err := reader.ReadString('\n')
		if len(line) > 0 {
			trimmed := strings.TrimSpace(line)
			if trimmed != "" {
				var row sessionIndexRow
				if json.Unmarshal([]byte(trimmed), &row) == nil && row.ID != "" {
					if name := strings.TrimSpace(row.ThreadName); name != "" {
						titles[row.ID] = name
					}
				}
			}
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			break
		}
	}
	return titles
}

// ParseRollout 以严格只读方式解析单个 Codex rollout-*.jsonl 或 .jsonl.zst 文件。
//
// 精确 Token 口径说明：
//   - Codex 日志中 last_token_usage.input_tokens 已包含 cached_input_tokens；
//   - 因此非缓存新增输入 = max(0, input_tokens - cached_input_tokens)；
//   - 缓存命中率 = cached_input_tokens / (非缓存输入 + cached_input_tokens + cache_write_input_tokens) * 100%；
//   - 跳过 info == nil 以及 total_token_usage 与上一条完全一致的重复事件，防止重复计数。
func ParseRollout(
	filePath string,
	rules []domain.PricingRule,
	titles map[string]string,
) (ParseResult, error) {
	var res ParseResult

	f, err := os.Open(filePath)
	if err != nil {
		return res, err
	}
	defer f.Close()

	var stream io.Reader = f
	if strings.HasSuffix(strings.ToLower(filePath), ".zst") {
		dec, zErr := zstd.NewReader(f)
		if zErr != nil {
			return res, zErr
		}
		defer dec.Close()
		stream = dec
	}

	var (
		meta              sessionMetaPayload
		parentID          string
		currentModel      string
		currentEffort     string
		lastTotalKey      string
		fallbackTitle     string
		stepCounter       int
		sourceLabel       = "Codex 本地会话"
		lastStepStart     time.Time
		lastUsageRecordTS time.Time
	)

	// 兜底从文件名提取 UUID（兼容 .jsonl 与 .jsonl.zst）
	baseName := filepath.Base(filePath)
	lowerBase := strings.ToLower(baseName)
	switch {
	case strings.HasSuffix(lowerBase, ".jsonl.zst"):
		baseName = baseName[:len(baseName)-len(".jsonl.zst")]
	case strings.HasSuffix(lowerBase, ".jsonl"):
		baseName = baseName[:len(baseName)-len(".jsonl")]
	default:
		baseName = strings.TrimSuffix(baseName, filepath.Ext(baseName))
	}
	fallbackSID := baseName

	reader := bufio.NewReaderSize(stream, 64*1024)
	for {
		lineBytes, readErr := reader.ReadBytes('\n')
		if len(lineBytes) > 0 {
			trimmed := strings.TrimSpace(string(lineBytes))
			if trimmed != "" {
				var line rawLine
				if json.Unmarshal([]byte(trimmed), &line) == nil {
					lineTS := parseCodexTimestamp(line.Timestamp)
					switch line.Type {
					case "session_meta":
						if json.Unmarshal(line.Payload, &meta) == nil {
							if meta.ID != "" {
								res.SessionID = meta.ID
							}
							var srcName, srcParent string
							srcName, srcParent = parseSourceMeta(meta.Source)
							if meta.ParentThreadID != "" {
								parentID = meta.ParentThreadID
							} else if srcParent != "" {
								parentID = srcParent
							}
							sourceLabel = mapSourceLabel(meta.Originator, srcName)
						}

					case "turn_context":
						if !lineTS.IsZero() {
							lastStepStart = lineTS
						}
						var tc turnContextPayload
						if json.Unmarshal(line.Payload, &tc) == nil {
							if tc.Model != "" {
								currentModel = tc.Model
							}
							eff := strings.TrimSpace(tc.Effort)
							if eff == "" {
								eff = strings.TrimSpace(tc.ReasoningEffort)
							}
							if eff != "" {
								currentEffort = eff
							}
						}

					case "token_usage_record":
						// token_usage_record 在模型返回后、本地工具执行前落盘，可作较精准的模型响应结束时间锚点
						if !lineTS.IsZero() {
							lastUsageRecordTS = lineTS
						}

					case "response_item":
						var ri responseItemPayload
						if json.Unmarshal(line.Payload, &ri) == nil {
							if !lineTS.IsZero() && (strings.EqualFold(ri.Role, "user") ||
								ri.Type == "custom_tool_call_output" ||
								ri.Type == "function_call_output" ||
								ri.Type == "agent_message") {
								lastStepStart = lineTS
							}
							if fallbackTitle == "" && parentID == "" && strings.EqualFold(ri.Role, "user") {
								for _, item := range ri.Content {
									if t := extractReadableTitle(item.Text); t != "" {
										fallbackTitle = t
										break
									}
								}
							}
						}

					case "event_msg":
						var ev eventMsgPayload
						if json.Unmarshal(line.Payload, &ev) == nil {
							if !lineTS.IsZero() && (ev.Type == "task_started" || ev.Type == "user_message") {
								lastStepStart = lineTS
							}
							if ev.Type == "user_message" && fallbackTitle == "" && parentID == "" {
								if t := extractReadableTitle(ev.Message); t != "" {
									fallbackTitle = t
								}
							}
							if ev.Type == "token_count" &&
								ev.Info != nil &&
								ev.Info.LastTokenUsage != nil {

								if ev.Info.TotalTokenUsage != nil {
									t := ev.Info.TotalTokenUsage
									totKey := fmt.Sprintf("%d:%d:%d:%d",
										t.InputTokens, t.CachedInputTokens, t.CacheWriteInputTokens, t.OutputTokens)
									if totKey == lastTotalKey {
										goto nextLine
									}
									lastTotalKey = totKey
								}

								u := ev.Info.LastTokenUsage
								if u.InputTokens == 0 && u.OutputTokens == 0 && u.CachedInputTokens == 0 && u.CacheWriteInputTokens == 0 {
									goto nextLine
								}

								stepCounter++
								sid := res.SessionID
								if sid == "" {
									sid = fallbackSID
								}

								cachedRead := clampNonNeg(u.CachedInputTokens)
								cacheWrite := clampNonNeg(u.CacheWriteInputTokens)
								rawIn := clampNonNeg(u.InputTokens)
								newInput := rawIn - cachedRead
								if newInput < 0 {
									newInput = 0
								}
								outTok := clampNonNeg(u.OutputTokens)

								denom := newInput + cachedRead + cacheWrite
								var hitRate float64
								if denom > 0 {
									hitRate = float64(cachedRead) / float64(denom) * 100.0
								}

								baseModel, parsedEffort := antigravity.SplitModelAndEffort(currentModel)
								eff := currentEffort
								if eff == "" {
									eff = parsedEffort
								}

								costUSD, savedUSD := pricing.EstimateCost(
									currentModel,
									newInput,
									outTok,
									cachedRead,
									cacheWrite,
									rules,
								)

								ts := lineTS
								var tsMs int64
								if !ts.IsZero() {
									tsMs = ts.UnixMilli()
								}

								// 历史兜底近似耗时估算：优先采用 token_usage_record（排除本地工具执行时间），否则回退至 token_count 时间戳
								var durationPtr *float64
								var speedPtr *float64
								durationApprox := false
								if !lastStepStart.IsZero() && !ts.IsZero() {
									endTS := ts
									if !lastUsageRecordTS.IsZero() &&
										lastUsageRecordTS.After(lastStepStart) &&
										ts.Sub(lastUsageRecordTS) >= -2*time.Second &&
										ts.Sub(lastUsageRecordTS) <= 60*time.Second {
										endTS = lastUsageRecordTS
									}
									if d := endTS.Sub(lastStepStart).Seconds(); d >= 0.5 && d <= 300 {
										dVal := d
										durationPtr = &dVal
										durationApprox = true
										if outTok >= 20 {
											spd := float64(outTok) / d
											speedPtr = &spd
										}
									}
								}
								if !ts.IsZero() {
									lastStepStart = ts
								}
								lastUsageRecordTS = time.Time{}

								res.Records = append(res.Records, domain.RequestRecord{
									ID:              fmt.Sprintf("codex:%s:%d", sid, stepCounter),
									Timestamp:       tsMs,
									TimeISO:         line.Timestamp,
									Agent:           "Codex",
									SourceLabel:     sourceLabel,
									RequestModel:    "",
									SentModel:       baseModel,
									ActualModel:     currentModel,
									ReasoningEffort: eff,
									InputTokens:     newInput,
									RawInputTokens:  rawIn,
									OutputTokens:    outTok,
									CacheWrite:      cacheWrite,
									CacheRead:       cachedRead,
									CacheHitRate:    hitRate,
									CostUSD:         costUSD,
									SavedCostUSD:    savedUSD,
									TTFTSeconds:     nil,
									DurationSeconds: durationPtr,
									DurationApprox:  durationApprox,
									TokensPerSec:    speedPtr,
									Status:          "success",
									RawStatus:       "DONE",
									SessionID:       sid,
									StepIndex:       stepCounter,
									HasThinking:     u.ReasoningOutputTokens > 0,
									ToolNames:       []string{},
								})
							}
						}
					}
				}
			}
		}
	nextLine:
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return res, readErr
		}
	}

	if res.SessionID == "" {
		res.SessionID = fallbackSID
	}
	res.ParentSessionID = parentID
	if titles != nil {
		res.SessionTitle = titles[res.SessionID]
	}
	if res.SessionTitle == "" && parentID == "" {
		res.SessionTitle = fallbackTitle
	}
	for i := range res.Records {
		res.Records[i].ID = fmt.Sprintf("codex:%s:%d", res.SessionID, res.Records[i].StepIndex)
		res.Records[i].SessionID = res.SessionID
		res.Records[i].SessionTitle = res.SessionTitle
	}
	return res, nil
}

// parseSourceMeta 兼容字符串形态（"vscode"/"cli"/"exec"）与对象形态（{"subagent":...}）的 source 字段。
func parseSourceMeta(raw json.RawMessage) (sourceName string, parentThreadID string) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return "", ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s, ""
	}
	var obj sourceObject
	if json.Unmarshal(raw, &obj) == nil && obj.Subagent != nil {
		if obj.Subagent.ThreadSpawn != nil && obj.Subagent.ThreadSpawn.ParentThreadID != "" {
			return "subagent", obj.Subagent.ThreadSpawn.ParentThreadID
		}
		if obj.Subagent.Other != "" {
			return "subagent:" + obj.Subagent.Other, ""
		}
		return "subagent", ""
	}
	return "", ""
}

// extractReadableTitle 从历史会话首条用户输入提取可读短标题，过滤系统注入块且不保存对话正文。
func extractReadableTitle(raw string) string {
	text := strings.TrimSpace(raw)
	if text == "" {
		return ""
	}
	if idx := strings.Index(text, "## My request:"); idx >= 0 {
		text = strings.TrimSpace(text[idx+len("## My request:"):])
	}
	if text == "" {
		return ""
	}
	for _, prefix := range []string{
		"<environment_context>",
		"# AGENTS.md",
		"<permissions",
		"<user_instructions>",
		"# Files mentioned",
		"# Context from my IDE setup:",
	} {
		if strings.HasPrefix(text, prefix) {
			return ""
		}
	}

	// 取首行非空内容并折叠多余空白
	var chosen string
	for _, line := range strings.Split(text, "\n") {
		fields := strings.Fields(line)
		if len(fields) > 0 {
			chosen = strings.Join(fields, " ")
			break
		}
	}
	if chosen == "" {
		return ""
	}

	const maxRunes = 42
	if utf8.RuneCountInString(chosen) > maxRunes {
		runes := []rune(chosen)
		return string(runes[:maxRunes]) + "…"
	}
	return chosen
}

func mapSourceLabel(originator, source string) string {
	origLower := strings.ToLower(originator)
	srcLower := strings.ToLower(source)
	switch {
	case strings.Contains(srcLower, "subagent"):
		if strings.Contains(origLower, "desktop") {
			return "Codex Desktop (子任务)"
		}
		return "Codex Subagent"
	case strings.Contains(origLower, "desktop"):
		return "Codex Desktop"
	case strings.Contains(origLower, "cli") || strings.Contains(origLower, "tui") || srcLower == "cli" || srcLower == "exec":
		return "Codex CLI"
	case srcLower == "vscode" || strings.Contains(origLower, "vscode"):
		return "Codex IDE"
	default:
		return "Codex 本地会话"
	}
}

func clampNonNeg(v int64) int64 {
	if v < 0 {
		return 0
	}
	return v
}

func parseCodexTimestamp(raw string) time.Time {
	if raw == "" {
		return time.Time{}
	}
	if ts, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return ts
	}
	ts, _ := time.Parse(time.RFC3339, raw)
	return ts
}
