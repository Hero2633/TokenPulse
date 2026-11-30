package claude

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

// TranscriptFile 描述发现到的单个 Claude Code 会话日志及其所属根主会话关系。
type TranscriptFile struct {
	Path          string
	FileSessionID string // 当前文件对应的会话/子代理 ID
	RootSessionID string // 主会话 ID（若自身为主会话则等于 FileSessionID）
	IsSubagent    bool
}

type rawEntry struct {
	Type        string          `json:"type"`
	Timestamp   string          `json:"timestamp"`
	SessionID   string          `json:"sessionId"`
	RequestID   string          `json:"requestId"`
	IsSidechain bool            `json:"isSidechain"`
	CustomTitle string          `json:"customTitle"`
	Summary     string          `json:"summary"`
	Entrypoint  string          `json:"entrypoint"`
	Message     *assistantMsg   `json:"message"`
}

type assistantMsg struct {
	ID      string          `json:"id"`
	Model   string          `json:"model"`
	Usage   *claudeUsage    `json:"usage"`
	Content json.RawMessage `json:"content"`
}

type contentBlock struct {
	Type string `json:"type"`
	Name string `json:"name"`
}

type claudeUsage struct {
	InputTokens              int64 `json:"input_tokens"`
	CacheCreationInputTokens int64 `json:"cache_creation_input_tokens"`
	CacheReadInputTokens     int64 `json:"cache_read_input_tokens"`
	OutputTokens             int64 `json:"output_tokens"`
}

// DiscoverTranscripts 递归扫描 Claude Code projects 目录下所有有效会话及 subagents/agent-*.jsonl。
// 遵循 Anthropic 官方文档（claude-directory.md / sessions.md）：
//   - 跳过 memory / tool-results / mcp-tasks 非对话转录子目录；
//   - 跳过 .orphaned-*.jsonl 与 .superseded-* 防覆盖历史副本，避免重复计数。
func DiscoverTranscripts(projectsDir string) ([]TranscriptFile, error) {
	if strings.TrimSpace(projectsDir) == "" {
		return nil, nil
	}
	if _, err := os.Stat(projectsDir); err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}

	var out []TranscriptFile
	err := filepath.WalkDir(projectsDir, func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		lowerName := strings.ToLower(d.Name())
		if d.IsDir() {
			switch lowerName {
			case "memory", "tool-results", "mcp-tasks":
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(lowerName, ".jsonl") {
			return nil
		}
		if strings.Contains(lowerName, ".orphaned-") || strings.Contains(lowerName, ".superseded-") {
			return nil
		}
		base := strings.TrimSuffix(d.Name(), filepath.Ext(d.Name()))
		parentDir := filepath.Base(filepath.Dir(path))
		if strings.EqualFold(parentDir, "subagents") {
			rootID := filepath.Base(filepath.Dir(filepath.Dir(path)))
			out = append(out, TranscriptFile{
				Path:          path,
				FileSessionID: base,
				RootSessionID: rootID,
				IsSubagent:    true,
			})
			return nil
		}
		out = append(out, TranscriptFile{
			Path:          path,
			FileSessionID: base,
			RootSessionID: base,
			IsSubagent:    false,
		})
		return nil
	})
	return out, err
}

// ParseTranscript 只读解析单个 Claude Code 会话 JSONL 文件。
//
// 严格遵循 Anthropic / ccusage 口径：
//   - 仅提取 type == "assistant" 且含 message.usage 的行；
//   - 按 message.id + ":" + requestId 去重（保留最后一个/输出最大的流式分片）；
//   - input_tokens 为非缓存新增输入；总输入 = input + cache_read + cache_creation；
//   - 从 custom-title / summary 行提取可读会话标题；
//   - 不读取用户消息正文、模型回复正文与工具参数。
func ParseTranscript(
	tf TranscriptFile,
	rules []domain.PricingRule,
) (rootSessionID string, title string, records []domain.RequestRecord, err error) {
	f, err := os.Open(tf.Path)
	if err != nil {
		return "", "", nil, err
	}
	defer f.Close()

	type candidate struct {
		entry         rawEntry
		seq           int
		firstTS       time.Time
		lastTS        time.Time
		prevTriggerTS time.Time
	}

	dedupMap := make(map[string]int)
	var ordered []candidate
	rootSessionID = tf.RootSessionID
	var customTitle string
	var summaryTitle string
	var seqCounter int
	var lastTriggerTS time.Time

	reader := bufio.NewReaderSize(f, 64*1024)
	for {
		lineBytes, readErr := reader.ReadBytes('\n')
		if len(lineBytes) > 0 {
			trimmed := strings.TrimSpace(string(lineBytes))
			if trimmed != "" {
				var entry rawEntry
				if json.Unmarshal([]byte(trimmed), &entry) == nil {
					entryTS := parseClaudeTimestamp(entry.Timestamp)
					if !tf.IsSubagent && entry.SessionID != "" && rootSessionID == "" {
						rootSessionID = entry.SessionID
					}
					switch entry.Type {
					case "custom-title":
						if t := strings.TrimSpace(entry.CustomTitle); t != "" {
							customTitle = t
						}
					case "summary":
						if t := strings.TrimSpace(entry.Summary); t != "" && summaryTitle == "" {
							summaryTitle = t
						}
					case "user":
						// 用户消息或工具回执（Claude 日志中 tool_result 也以 type=="user" 落盘）作为下一轮模型调用起点锚点
						if !entryTS.IsZero() {
							lastTriggerTS = entryTS
						}
					case "assistant":
						if entry.Message == nil || entry.Message.Usage == nil {
							break
						}
						msgID := strings.TrimSpace(entry.Message.ID)
						reqID := strings.TrimSpace(entry.RequestID)
						var key string
						if msgID != "" && reqID != "" {
							key = msgID + ":" + reqID
						} else if msgID != "" {
							key = "msg:" + msgID
						} else if reqID != "" {
							key = "req:" + reqID
						}

						seqCounter++
						if key != "" {
							if idx, exists := dedupMap[key]; exists {
								// 保留输出更大的最终流式记录，同时保留首尾分片时间戳用于历史近似耗时估算
								if entry.Message.Usage.OutputTokens >= ordered[idx].entry.Message.Usage.OutputTokens {
									ordered[idx].entry = entry
								}
								if !entryTS.IsZero() {
									if ordered[idx].firstTS.IsZero() || entryTS.Before(ordered[idx].firstTS) {
										ordered[idx].firstTS = entryTS
									}
									if ordered[idx].lastTS.IsZero() || entryTS.After(ordered[idx].lastTS) {
										ordered[idx].lastTS = entryTS
									}
								}
								break
							}
							dedupMap[key] = len(ordered)
						}
						ordered = append(ordered, candidate{
							entry:         entry,
							seq:           seqCounter,
							firstTS:       entryTS,
							lastTS:        entryTS,
							prevTriggerTS: lastTriggerTS,
						})
					}
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return rootSessionID, "", nil, readErr
		}
	}

	if customTitle != "" {
		title = customTitle
	} else if summaryTitle != "" {
		title = summaryTitle
	}

	for _, c := range ordered {
		e := c.entry
		u := e.Message.Usage
		inTok := clampNonNeg(u.InputTokens)
		cacheWrite := clampNonNeg(u.CacheCreationInputTokens)
		cacheRead := clampNonNeg(u.CacheReadInputTokens)
		outTok := clampNonNeg(u.OutputTokens)

		if e.Message.Model == "" && inTok == 0 && cacheWrite == 0 && cacheRead == 0 && outTok == 0 {
			continue
		}

		denom := inTok + cacheRead + cacheWrite
		var hitRate float64
		if denom > 0 {
			hitRate = float64(cacheRead) / float64(denom) * 100.0
		}

		baseModel, effort := antigravity.SplitModelAndEffort(e.Message.Model)
		costUSD, savedUSD := pricing.EstimateCost(e.Message.Model, inTok, outTok, cacheRead, cacheWrite, rules)

		toolNames, hasThinking := extractMetaFromContent(e.Message.Content)

		ts := parseClaudeTimestamp(e.Timestamp)
		if ts.IsZero() {
			ts = c.lastTS
		}
		var tsMs int64
		if !ts.IsZero() {
			tsMs = ts.UnixMilli()
		}

		// 历史兜底近似耗时估算：优先按紧邻前一条 user/tool_result 至末条分片时间差，其次按流式首尾分片差
		var durationPtr *float64
		var speedPtr *float64
		durationApprox := false
		endTS := c.lastTS
		if endTS.IsZero() {
			endTS = ts
		}
		if !endTS.IsZero() {
			var durSec float64
			hasDur := false
			if !c.prevTriggerTS.IsZero() {
				if d := endTS.Sub(c.prevTriggerTS).Seconds(); d >= 0.5 && d <= 300 {
					durSec = d
					hasDur = true
				}
			}
			if !hasDur && !c.firstTS.IsZero() {
				if d := endTS.Sub(c.firstTS).Seconds(); d >= 0.5 && d <= 300 {
					durSec = d
					hasDur = true
				}
			}
			if hasDur {
				dVal := durSec
				durationPtr = &dVal
				durationApprox = true
				if outTok >= 20 {
					spd := float64(outTok) / durSec
					speedPtr = &spd
				}
			}
		}

		srcLabel := "Claude Code"
		if strings.Contains(strings.ToLower(e.Entrypoint), "desktop") {
			srcLabel = "Claude Desktop"
		} else if strings.Contains(strings.ToLower(e.Entrypoint), "vscode") {
			srcLabel = "Claude IDE"
		}

		subID := ""
		if tf.IsSubagent || e.IsSidechain {
			subID = tf.FileSessionID
		}

		records = append(records, domain.RequestRecord{
			ID:                fmt.Sprintf("claude:%s:%d", tf.FileSessionID, c.seq),
			RequestID:         strings.TrimSpace(e.RequestID),
			Timestamp:         tsMs,
			TimeISO:           e.Timestamp,
			Agent:             "Claude Code",
			SourceLabel:       srcLabel,
			RequestModel:      "",
			SentModel:         baseModel,
			ActualModel:       e.Message.Model,
			ReasoningEffort:   effort,
			InputTokens:       inTok,
			OutputTokens:      outTok,
			CacheWrite:        cacheWrite,
			CacheRead:         cacheRead,
			CacheHitRate:      hitRate,
			CostUSD:           costUSD,
			SavedCostUSD:      savedUSD,
			TTFTSeconds:       nil,
			DurationSeconds:   durationPtr,
			DurationApprox:    durationApprox,
			TokensPerSec:      speedPtr,
			Status:            "success",
			RawStatus:         "DONE",
			SessionID:         rootSessionID,
			SessionTitle:      title,
			SubagentSessionID: subID,
			StepIndex:         c.seq,
			HasThinking:       hasThinking,
			ToolNames:         toolNames,
		})
	}

	return rootSessionID, title, records, nil
}

func extractMetaFromContent(raw json.RawMessage) (tools []string, hasThinking bool) {
	tools = []string{}
	if len(raw) == 0 {
		return tools, false
	}
	var blocks []contentBlock
	if json.Unmarshal(raw, &blocks) != nil {
		return tools, false
	}
	for _, b := range blocks {
		if b.Type == "thinking" {
			hasThinking = true
		} else if b.Type == "tool_use" && b.Name != "" {
			tools = append(tools, b.Name)
		}
	}
	return tools, hasThinking
}

func clampNonNeg(v int64) int64 {
	if v < 0 {
		return 0
	}
	return v
}

func parseClaudeTimestamp(raw string) time.Time {
	if raw == "" {
		return time.Time{}
	}
	if ts, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return ts
	}
	ts, _ := time.Parse(time.RFC3339, raw)
	return ts
}
