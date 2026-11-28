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
	ID         string `json:"id"`
	Originator string `json:"originator"`
	Source     string `json:"source"`
	CLIVersion string `json:"cli_version"`
}

type turnContextPayload struct {
	Model           string `json:"model"`
	Effort          string `json:"effort"`
	ReasoningEffort string `json:"reasoning_effort"`
}

type eventMsgPayload struct {
	Type string          `json:"type"`
	Info *tokenCountInfo `json:"info"`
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

// DiscoverRollouts 递归扫描 ~/.codex/sessions 与 ~/.codex/archived_sessions 下全部 rollout JSONL 文件。
// Codex CLI、Codex Desktop App 与 IDE 扩展共享同一份会话账本目录。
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
			if !d.IsDir() && strings.HasSuffix(strings.ToLower(d.Name()), ".jsonl") {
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

// ParseRollout 以严格只读方式解析单个 Codex rollout-*.jsonl 文件。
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
) (sessionID string, sessionTitle string, records []domain.RequestRecord, err error) {
	f, err := os.Open(filePath)
	if err != nil {
		return "", "", nil, err
	}
	defer f.Close()

	var (
		meta            sessionMetaPayload
		currentModel    string
		currentEffort   string
		lastTotalKey    string
		stepCounter     int
		sourceLabel     = "Codex 本地会话"
	)

	// 兜底从文件名提取 UUID（格式 rollout-...-<uuid>.jsonl）
	fallbackSID := strings.TrimSuffix(filepath.Base(filePath), filepath.Ext(filePath))

	reader := bufio.NewReaderSize(f, 64*1024)
	for {
		lineBytes, readErr := reader.ReadBytes('\n')
		if len(lineBytes) > 0 {
			trimmed := strings.TrimSpace(string(lineBytes))
			if trimmed != "" {
				var line rawLine
				if json.Unmarshal([]byte(trimmed), &line) == nil {
					switch line.Type {
					case "session_meta":
						if json.Unmarshal(line.Payload, &meta) == nil {
							if meta.ID != "" {
								sessionID = meta.ID
							}
							sourceLabel = mapSourceLabel(meta.Originator, meta.Source)
						}

					case "turn_context":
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

					case "event_msg":
						var ev eventMsgPayload
						if json.Unmarshal(line.Payload, &ev) == nil &&
							ev.Type == "token_count" &&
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
							sid := sessionID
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

							ts, _ := time.Parse(time.RFC3339Nano, line.Timestamp)
							if ts.IsZero() {
								ts, _ = time.Parse(time.RFC3339, line.Timestamp)
							}
							var tsMs int64
							if !ts.IsZero() {
								tsMs = ts.UnixMilli()
							}

							records = append(records, domain.RequestRecord{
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
								OutputTokens:    outTok,
								CacheWrite:      cacheWrite,
								CacheRead:       cachedRead,
								CacheHitRate:    hitRate,
								CostUSD:         costUSD,
								SavedCostUSD:    savedUSD,
								TTFTSeconds:     nil,
								DurationSeconds: nil,
								DurationApprox:  false,
								TokensPerSec:    nil,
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
	nextLine:
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return sessionID, "", nil, readErr
		}
	}

	if sessionID == "" {
		sessionID = fallbackSID
	}
	if titles != nil {
		sessionTitle = titles[sessionID]
	}
	for i := range records {
		records[i].SessionID = sessionID
		records[i].SessionTitle = sessionTitle
	}
	return sessionID, sessionTitle, records, nil
}

func mapSourceLabel(originator, source string) string {
	origLower := strings.ToLower(originator)
	srcLower := strings.ToLower(source)
	switch {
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
