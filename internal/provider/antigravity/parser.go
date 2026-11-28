package antigravity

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

	"TokenPulse/internal/domain"
	"TokenPulse/internal/pricing"
)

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

// ParseTranscript 只读解析单个 Antigravity transcript.jsonl 文件并按 step_index 去重。
func ParseTranscript(
	filePath string,
	sessionID string,
	rules []domain.PricingRule,
	liveObserved map[int]time.Time,
) ([]domain.RequestRecord, error) {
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

	var records []domain.RequestRecord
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

		if raw.Model == "" && inTok == 0 && outTok == 0 && cacheRead == 0 {
			continue
		}

		baseModel, effort := SplitModelAndEffort(raw.Model)
		totalInput := inTok + cacheRead + cacheWrite
		var hitRate float64
		if totalInput > 0 {
			hitRate = float64(cacheRead) / float64(totalInput) * 100.0
		}

		costUSD, savedUSD := pricing.EstimateCost(raw.Model, inTok, outTok, cacheRead, cacheWrite, rules)

		var durationPtr *float64
		var speedPtr *float64
		durationApprox := false

		if !item.ts.IsZero() {
			var durSec float64
			hasDur := false

			if observedAt, ok := liveObserved[raw.StepIndex]; ok && !observedAt.IsZero() {
				d := observedAt.Sub(item.ts).Seconds()
				if d >= 0.2 && d <= 300 {
					durSec = d
					hasDur = true
					durationApprox = true
				}
			}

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

		tsMillis := int64(0)
		if !item.ts.IsZero() {
			tsMillis = item.ts.UnixMilli()
		}

		records = append(records, domain.RequestRecord{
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
			TTFTSeconds:     nil,
			DurationSeconds: durationPtr,
			DurationApprox:  durationApprox,
			TokensPerSec:    speedPtr,
			Status:          normalizeStatus(raw.Status),
			RawStatus:       raw.Status,
			SessionID:       sessionID,
			StepIndex:       raw.StepIndex,
			HasThinking:     len(raw.Thinking) > 0,
			ThinkingChars:   len([]rune(raw.Thinking)),
			ToolNames:       toolNames,
		})
	}

	return records, nil
}

func clampNonNegative(v int64) int64 {
	if v < 0 {
		return 0
	}
	return v
}

// DiscoverTranscripts 扫描 brain 目录下所有会话的 transcript.jsonl 文件。
func DiscoverTranscripts(brainDir string) (map[string]string, error) {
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

// AnnotationsDir 返回与 brain 目录同级的 annotations 目录路径。
func AnnotationsDir(brainDir string) string {
	if strings.TrimSpace(brainDir) == "" {
		return ""
	}
	return filepath.Join(filepath.Dir(filepath.Clean(brainDir)), "annotations")
}

// ReadSessionTitle 从 annotations/<sessionID>.pbtxt 只读提取会话标题。
func ReadSessionTitle(brainDir, sessionID string) string {
	annDir := AnnotationsDir(brainDir)
	if annDir == "" || sessionID == "" {
		return ""
	}
	data, err := os.ReadFile(filepath.Join(annDir, sessionID+".pbtxt"))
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
