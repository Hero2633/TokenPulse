package parser

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"TokenPulse/internal/model"
	"TokenPulse/internal/pricing"
)

// rawTranscriptLine 仅反序列化元数据字段，刻意不声明 content、media 及 tool_calls[].args，
// 从解析层彻底杜绝读取或留存用户的对话正文与代码内容。
type rawTranscriptLine struct {
	StepIndex       int            `json:"step_index"`
	Source          string         `json:"source"`
	Type            string         `json:"type"`
	Status          string         `json:"status"`
	CreatedAt       string         `json:"created_at"`
	Model           string         `json:"model"`
	InputTokens     int64          `json:"input_tokens"`
	OutputTokens    int64          `json:"output_tokens"`
	CacheReadTokens int64          `json:"cache_read_tokens"`
	Thinking        string         `json:"thinking"`
	ToolCalls       []rawToolCall  `json:"tool_calls"`
}

type rawToolCall struct {
	Name string `json:"name"`
}

// ParseAntigravityTranscript 以严格只读模式解析单个 Antigravity transcript.jsonl 文件。
// 说明：Windows 上 Go 的 os.Open 使用共享读/写标志，不会锁住正在写入日志的 Antigravity 进程。
// liveObservedEnd：当某条新增记录是在实时监听中刚刚落盘捕获时，可用当前本机毫秒时间戳估算单次耗时；
// 历史文件回扫时则通过“同会话下一条 step 的 created_at - 本条 created_at”做合理近似估算。
func ParseAntigravityTranscript(
	filePath string,
	sessionID string,
	rules []model.PricingRule,
	liveObserved map[int]time.Time,
) ([]model.RequestRecord, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	type parsedLine struct {
		raw rawTranscriptLine
		ts  time.Time
	}

	var allLines []parsedLine
	reader := bufio.NewReaderSize(f, 64*1024)
	for {
		lineBytes, err := reader.ReadBytes('\n')
		if len(lineBytes) > 0 {
			trimmed := strings.TrimSpace(string(lineBytes))
			if trimmed != "" {
				var raw rawTranscriptLine
				if jsonErr := json.Unmarshal([]byte(trimmed), &raw); jsonErr == nil {
					ts, _ := time.Parse(time.RFC3339Nano, raw.CreatedAt)
					if ts.IsZero() {
						ts, _ = time.Parse(time.RFC3339, raw.CreatedAt)
					}
					allLines = append(allLines, parsedLine{raw: raw, ts: ts})
				}
			}
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
	}

	var records []model.RequestRecord
	for i, item := range allLines {
		raw := item.raw
		if raw.Type != "PLANNER_RESPONSE" {
			continue
		}
		// 跳过尚未产生任何 token 与模型信息的占位行
		if raw.Model == "" && raw.InputTokens == 0 && raw.OutputTokens == 0 && raw.CacheReadTokens == 0 {
			continue
		}

		baseModel, effort := SplitModelAndEffort(raw.Model)
		totalInput := raw.InputTokens + raw.CacheReadTokens
		var hitRate float64
		if totalInput > 0 {
			hitRate = float64(raw.CacheReadTokens) / float64(totalInput) * 100.0
		}

		costUSD, savedUSD := pricing.EstimateCost(
			raw.Model,
			raw.InputTokens,
			raw.OutputTokens,
			raw.CacheReadTokens,
			0,
			rules,
		)

		// 估算耗时（秒）：优先采用实时监听捕获到的落盘时刻差，其次采用同会话下一条相邻 step 的时间差。
		var durationPtr *float64
		var speedPtr *float64
		durationApprox := false

		if !item.ts.IsZero() {
			var durSec float64
			hasDur := false

			if observedAt, ok := liveObserved[raw.StepIndex]; ok && !observedAt.IsZero() {
				d := observedAt.Sub(item.ts).Seconds()
				if d >= 0.2 && d <= 600 {
					durSec = d
					hasDur = true
					durationApprox = true
				}
			}

			if !hasDur && i+1 < len(allLines) && !allLines[i+1].ts.IsZero() {
				// 仅在下一条不是新的一轮用户输入（避免把用户思考间隔算作模型耗时）时使用相邻步时间差
				nextLine := allLines[i+1]
				if nextLine.raw.Type != "USER_INPUT" {
					d := nextLine.ts.Sub(item.ts).Seconds()
					if d >= 1.0 && d <= 600 {
						durSec = d
						hasDur = true
						durationApprox = true
					}
				}
			}

			if hasDur {
				dVal := durSec
				durationPtr = &dVal
				if raw.OutputTokens >= 20 && durSec >= 0.5 {
					spd := float64(raw.OutputTokens) / durSec
					speedPtr = &spd
				}
			}
		}

		toolNames := make([]string, 0, len(raw.ToolCalls))
		for _, tc := range raw.ToolCalls {
			if tc.Name != "" {
				toolNames = append(toolNames, tc.Name)
			}
		}

		normStatus := normalizeStatus(raw.Status)
		tsMillis := int64(0)
		if !item.ts.IsZero() {
			tsMillis = item.ts.UnixMilli()
		}

		rec := model.RequestRecord{
			ID:              fmt.Sprintf("antigravity:%s:%d", sessionID, raw.StepIndex),
			Timestamp:       tsMillis,
			TimeISO:         raw.CreatedAt,
			Agent:           "Antigravity",
			SourceLabel:     "本地会话",
			RequestModel:    "",
			SentModel:       baseModel,
			ActualModel:     raw.Model,
			ReasoningEffort: effort,
			InputTokens:     raw.InputTokens,
			OutputTokens:    raw.OutputTokens,
			CacheWrite:      0,
			CacheRead:       raw.CacheReadTokens,
			CacheHitRate:    hitRate,
			CostUSD:         costUSD,
			SavedCostUSD:    savedUSD,
			TTFTSeconds:     nil, // transcript.jsonl 无原生首字时间戳，诚实留空
			DurationSeconds: durationPtr,
			DurationApprox:  durationApprox,
			TokensPerSec:    speedPtr,
			Status:          normStatus,
			RawStatus:       raw.Status,
			SessionID:       sessionID,
			StepIndex:       raw.StepIndex,
			HasThinking:     len(raw.Thinking) > 0,
			ThinkingChars:   len([]rune(raw.Thinking)),
			ToolNames:       toolNames,
		}
		records = append(records, rec)
	}

	return records, nil
}

// DiscoverAntigravityTranscripts 扫描 brain 目录下所有会话的 transcript.jsonl 文件。
// 返回 map[sessionID]filePath。
func DiscoverAntigravityTranscripts(brainDir string) (map[string]string, error) {
	result := make(map[string]string)
	if strings.TrimSpace(brainDir) == "" {
		return result, nil
	}
	entries, err := os.ReadDir(brainDir)
	if err != nil {
		if os.IsNotExist(err) {
			return result, nil
		}
		return nil, err
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		sessionID := entry.Name()
		candidate := filepath.Join(brainDir, sessionID, ".system_generated", "logs", "transcript.jsonl")
		if info, statErr := os.Stat(candidate); statErr == nil && !info.IsDir() {
			result[sessionID] = candidate
		}
	}
	return result, nil
}

func normalizeStatus(raw string) string {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case "DONE", "COMPLETED", "OK", "SUCCESS":
		return "success"
	case "RUNNING", "PENDING", "IN_PROGRESS":
		return "running"
	case "ERROR", "FAILED", "CANCELLED":
		return "error"
	default:
		if raw == "" {
			return "success"
		}
		return "unknown"
	}
}

// AntigravityAnnotationsDir 返回与 brain 目录同级的 annotations 目录路径。
func AntigravityAnnotationsDir(brainDir string) string {
	if strings.TrimSpace(brainDir) == "" {
		return ""
	}
	return filepath.Join(filepath.Dir(filepath.Clean(brainDir)), "annotations")
}

// ReadAntigravitySessionTitle 以只读方式从 annotations/<sessionID>.pbtxt 解析会话标题。
// 示例格式：title:"AI工具Token监控软件方案评估"  last_user_view_time:{...}
func ReadAntigravitySessionTitle(brainDir, sessionID string) string {
	annDir := AntigravityAnnotationsDir(brainDir)
	if annDir == "" || sessionID == "" {
		return ""
	}
	pbtxtPath := filepath.Join(annDir, sessionID+".pbtxt")
	data, err := os.ReadFile(pbtxtPath)
	if err != nil {
		return ""
	}
	return ParsePbtxtTitle(string(data))
}

// ParsePbtxtTitle 从 protobuf 文本格式中安全提取 title:"..." 字符串值。
func ParsePbtxtTitle(content string) string {
	idx := strings.Index(content, "title:")
	if idx < 0 {
		return ""
	}
	rest := strings.TrimSpace(content[idx+len("title:"):])
	if len(rest) == 0 || rest[0] != '"' {
		return ""
	}
	// 查找成对结束双引号（正确跳过 \" 与 \\ 转义）
	escaped := false
	endIdx := -1
	for i := 1; i < len(rest); i++ {
		if escaped {
			escaped = false
			continue
		}
		if rest[i] == '\\' {
			escaped = true
			continue
		}
		if rest[i] == '"' {
			endIdx = i
			break
		}
	}
	if endIdx < 1 {
		return ""
	}
	quoted := rest[:endIdx+1]
	if unquoted, err := strconv.Unquote(quoted); err == nil {
		return strings.TrimSpace(unquoted)
	}
	return strings.TrimSpace(rest[1:endIdx])
}
