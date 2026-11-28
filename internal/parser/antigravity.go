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

// rawTranscriptLine 仅反序列化元数据字段，不留存对话正文与工具参数。
type rawTranscriptLine struct {
	StepIndex       int           `json:"step_index"`
	Source          string        `json:"source"`
	Type            string        `json:"type"`
	Status          string        `json:"status"`
	CreatedAt       string        `json:"created_at"`
	Model           string        `json:"model"`
	InputTokens     int64         `json:"input_tokens"`
	OutputTokens    int64         `json:"output_tokens"`
	CacheReadTokens int64         `json:"cache_read_tokens"`
	Thinking        string        `json:"thinking"`
	ToolCalls       []rawToolCall `json:"tool_calls"`
}

type rawToolCall struct {
	Name string `json:"name"`
}

// ParseAntigravityTranscript 以严格只读模式解析单个 Antigravity transcript.jsonl 文件。
//
// 数据准确性保障规则（对照实测样本与行业标准口径）：
// 1. 严格按 step_index 去重：若同一 step_index 出现多条记录，以最后一条为准，杜绝重试/覆写导致的重复累加；
// 2. 经实测核验，Antigravity transcript.jsonl 中 input_tokens 为非缓存新增输入，不包含 cache_read_tokens；
//    总输入/上下文窗口 = input_tokens + cache_read_tokens + cache_write_tokens；
//    缓存命中率 = cache_read_tokens / (input_tokens + cache_read_tokens + cache_write_tokens) * 100%；
// 3. 负数防御：任何异常负值均钳位为 0；
// 4. 耗时估算防失真：仅当满足以下任一可靠条件时才计算近似耗时（否则留 nil 显示 "—"）：
//    a) 实时监听捕获到本步首次落盘时刻，且 observedAt - created_at 在 [0.2s, 300s] 内；
//    b) 紧邻下一条记录为 GENERIC（实测为工具启动时刻，不包含工具运行耗时）且差值在 [1s, 300s] 内。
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

	// 按 step_index 去重，保留最后一次出现的位置索引，避免重复行导致重复统计
	dedupOrder := make([]int, 0, len(allLines))
	stepPos := make(map[int]int, len(allLines))
	for i, item := range allLines {
		if prevIdx, exists := stepPos[item.raw.StepIndex]; exists {
			dedupOrder[prevIdx] = i
		} else {
			stepPos[item.raw.StepIndex] = len(dedupOrder)
			dedupOrder = append(dedupOrder, i)
		}
	}

	var records []model.RequestRecord
	for ordIdx, lineIdx := range dedupOrder {
		item := allLines[lineIdx]
		raw := item.raw
		if raw.Type != "PLANNER_RESPONSE" {
			continue
		}

		inTok := clampNonNegative(raw.InputTokens)
		outTok := clampNonNegative(raw.OutputTokens)
		cacheRead := clampNonNegative(raw.CacheReadTokens)
		cacheWrite := int64(0)

		// 跳过尚未产生任何 token 与模型信息的占位行
		if raw.Model == "" && inTok == 0 && outTok == 0 && cacheRead == 0 {
			continue
		}

		baseModel, effort := SplitModelAndEffort(raw.Model)
		totalInput := inTok + cacheRead + cacheWrite
		var hitRate float64
		if totalInput > 0 {
			hitRate = float64(cacheRead) / float64(totalInput) * 100.0
		}

		costUSD, savedUSD := pricing.EstimateCost(
			raw.Model,
			inTok,
			outTok,
			cacheRead,
			cacheWrite,
			rules,
		)

		var durationPtr *float64
		var speedPtr *float64
		durationApprox := false

		if !item.ts.IsZero() {
			var durSec float64
			hasDur := false

			// 1) 实时监听落盘时刻估算
			if observedAt, ok := liveObserved[raw.StepIndex]; ok && !observedAt.IsZero() {
				d := observedAt.Sub(item.ts).Seconds()
				if d >= 0.2 && d <= 300 {
					durSec = d
					hasDur = true
					durationApprox = true
				}
			}

			// 2) 历史记录：仅当紧邻下一步为 GENERIC（工具启动时刻）且时间差合理时估算，绝不把用户输入间隔计入模型耗时
			if !hasDur && ordIdx+1 < len(dedupOrder) {
				nextItem := allLines[dedupOrder[ordIdx+1]]
				if nextItem.raw.Type == "GENERIC" && !nextItem.ts.IsZero() {
					d := nextItem.ts.Sub(item.ts).Seconds()
					if d >= 1.0 && d <= 300 {
						durSec = d
						hasDur = true
						durationApprox = true
					}
				}
			}

			if hasDur {
				dVal := durSec
				durationPtr = &dVal
				if outTok >= 20 && durSec >= 0.5 {
					spd := float64(outTok) / durSec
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
			InputTokens:     inTok,
			OutputTokens:    outTok,
			CacheWrite:      cacheWrite,
			CacheRead:       cacheRead,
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

func clampNonNegative(v int64) int64 {
	if v < 0 {
		return 0
	}
	return v
}

// DiscoverAntigravityTranscripts 扫描 brain 目录下所有会话的 transcript.jsonl 文件。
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
