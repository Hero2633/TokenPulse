package otel

import (
	"bufio"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"TokenPulse/internal/domain"
)

const (
	maxPersistedSamples = 50000
	retentionDays       = 90
)

// SidecarStore 维护本地 OTel 性能侧车样本的内存索引与 JSONL 持久化，
// 负责在 Store 读取聚合阶段将精确 TTFT / 耗时 / 速度无副作用地融合到 RequestRecord。
type SidecarStore struct {
	mu               sync.RWMutex
	filePath         string
	claudeByReqID    map[string]MetricSample
	claudeBySession  map[string][]MetricSample
	codexBySession   map[string][]MetricSample
	totalSamples     int
	codexEventCount  int
	codexLastEvent   int64
	claudeEventCount int
	claudeLastEvent  int64
}

// NewSidecarStore 创建侧车存储并从持久化 JSONL 加载历史样本。
func NewSidecarStore(filePath string) *SidecarStore {
	s := &SidecarStore{
		filePath:        filePath,
		claudeByReqID:   make(map[string]MetricSample),
		claudeBySession: make(map[string][]MetricSample),
		codexBySession:  make(map[string][]MetricSample),
	}
	if strings.TrimSpace(filePath) != "" {
		s.loadFromDisk()
	}
	return s
}

func (s *SidecarStore) loadFromDisk() {
	f, err := os.Open(s.filePath)
	if err != nil {
		return
	}
	defer f.Close()

	cutoffMs := time.Now().AddDate(0, 0, -retentionDays).UnixMilli()
	var loaded []MetricSample
	needCompact := false

	reader := bufio.NewReaderSize(f, 64*1024)
	for {
		line, readErr := reader.ReadBytes('\n')
		if len(line) > 0 {
			trimmed := strings.TrimSpace(string(line))
			if trimmed != "" {
				var sample MetricSample
				if json.Unmarshal([]byte(trimmed), &sample) == nil {
					if sample.EventTime > 0 && sample.EventTime < cutoffMs {
						needCompact = true
					} else {
						loaded = append(loaded, sample)
					}
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			break
		}
	}

	if len(loaded) > maxPersistedSamples {
		loaded = loaded[len(loaded)-maxPersistedSamples:]
		needCompact = true
	}

	s.mu.Lock()
	for _, sample := range loaded {
		s.indexLocked(sample)
	}
	s.mu.Unlock()

	if needCompact {
		_ = s.rewriteDisk(loaded)
	}
}

func (s *SidecarStore) rewriteDisk(samples []MetricSample) error {
	if strings.TrimSpace(s.filePath) == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(s.filePath), 0o755); err != nil {
		return err
	}
	tmp := s.filePath + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	bw := bufio.NewWriter(f)
	for _, sample := range samples {
		b, mErr := json.Marshal(sample)
		if mErr != nil {
			continue
		}
		_, _ = bw.Write(b)
		_ = bw.WriteByte('\n')
	}
	_ = bw.Flush()
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, s.filePath)
}

// Append 批量追加新接收到的 OTel 性能样本至内存索引与磁盘侧车文件。
func (s *SidecarStore) Append(samples []MetricSample) int {
	if len(samples) == 0 {
		return 0
	}

	s.mu.Lock()
	added := 0
	var toPersist []MetricSample
	for _, sample := range samples {
		if sample.TTFTMs == nil && sample.DurationMs == nil {
			continue
		}
		s.indexLocked(sample)
		toPersist = append(toPersist, sample)
		added++
	}
	filePath := s.filePath
	s.mu.Unlock()

	if added > 0 && strings.TrimSpace(filePath) != "" {
		s.appendToDisk(filePath, toPersist)
	}
	return added
}

func (s *SidecarStore) appendToDisk(filePath string, samples []MetricSample) {
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return
	}
	f, err := os.OpenFile(filePath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()

	bw := bufio.NewWriter(f)
	for _, sample := range samples {
		b, mErr := json.Marshal(sample)
		if mErr != nil {
			continue
		}
		_, _ = bw.Write(b)
		_ = bw.WriteByte('\n')
	}
	_ = bw.Flush()
}

func (s *SidecarStore) indexLocked(sample MetricSample) {
	s.totalSamples++
	switch sample.Agent {
	case "Claude Code":
		s.claudeEventCount++
		if sample.EventTime > s.claudeLastEvent {
			s.claudeLastEvent = sample.EventTime
		}
		if sample.RequestID != "" {
			if prev, exists := s.claudeByReqID[sample.RequestID]; exists {
				s.claudeByReqID[sample.RequestID] = mergeClaudeSample(prev, sample)
			} else {
				s.claudeByReqID[sample.RequestID] = sample
			}
		}
		if sample.SessionID != "" {
			s.claudeBySession[sample.SessionID] = append(s.claudeBySession[sample.SessionID], sample)
		}
	case "Codex":
		s.codexEventCount++
		if sample.EventTime > s.codexLastEvent {
			s.codexLastEvent = sample.EventTime
		}
		if sample.SessionID != "" {
			s.codexBySession[sample.SessionID] = append(s.codexBySession[sample.SessionID], sample)
		}
	}
}

func mergeClaudeSample(a, b MetricSample) MetricSample {
	merged := a
	if b.Source == "otel_trace" {
		// Traces Span (claude_code.llm_request) 同时携带 ttft_ms 与 duration_ms，优先级更高
		merged = b
		if merged.TTFTMs == nil && a.TTFTMs != nil {
			merged.TTFTMs = a.TTFTMs
		}
		if merged.DurationMs == nil && a.DurationMs != nil {
			merged.DurationMs = a.DurationMs
		}
		return merged
	}
	if merged.TTFTMs == nil && b.TTFTMs != nil {
		merged.TTFTMs = b.TTFTMs
	}
	if merged.DurationMs == nil && b.DurationMs != nil {
		merged.DurationMs = b.DurationMs
	}
	return merged
}

// Stats 返回已收集的侧车统计信息。
func (s *SidecarStore) Stats() (total, codexCount int, codexLast int64, claudeCount int, claudeLast int64) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.totalSamples, s.codexEventCount, s.codexLastEvent, s.claudeEventCount, s.claudeLastEvent
}

// EnrichRecords 无副作用地将 OTel 精确性能数据融合进标准化 RequestRecord 列表。
// 命中 OTel 侧车时覆盖 DurationSeconds / TTFTSeconds / TokensPerSec 并置 DurationApprox=false；
// 未命中时完整保留各解析器计算的历史估算兜底值。
func (s *SidecarStore) EnrichRecords(records []domain.RequestRecord) {
	if s == nil || len(records) == 0 {
		return
	}

	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.totalSamples == 0 {
		return
	}

	// 记录本次融合中已被消费的 Codex 侧车样本索引，防止同会话多步重复复用同一条样本
	consumedCodex := make(map[string]map[int]bool)

	// 按时间升序遍历索引，使同一会话多步按先后顺序与 OTel 样本稳定一一配对
	order := make([]int, len(records))
	for i := range records {
		order[i] = i
	}
	sort.Slice(order, func(i, j int) bool {
		a, b := records[order[i]], records[order[j]]
		if a.Timestamp != b.Timestamp {
			return a.Timestamp < b.Timestamp
		}
		return a.StepIndex < b.StepIndex
	})

	for _, idx := range order {
		r := &records[idx]
		switch r.Agent {
		case "Claude Code":
			s.enrichClaudeLocked(r)
		case "Codex":
			s.enrichCodexLocked(r, consumedCodex)
		}
	}
}

func (s *SidecarStore) enrichClaudeLocked(r *domain.RequestRecord) {
	// 1. 优先按 request_id 精确 1:1 匹配
	if r.RequestID != "" {
		if sample, ok := s.claudeByReqID[r.RequestID]; ok {
			applySampleToRecord(r, sample.TTFTMs, sample.DurationMs)
			return
		}
	}
	// 2. 兜底按 sessionId + Token 签名 + 30 秒时间窗匹配
	list := s.claudeBySession[r.SessionID]
	if len(list) == 0 {
		return
	}
	bestIdx := -1
	bestDiff := int64(30_001)
	for i, sample := range list {
		if sample.OutputTokens > 0 && sample.OutputTokens != r.OutputTokens {
			continue
		}
		if sample.CacheRead > 0 && sample.CacheRead != r.CacheRead {
			continue
		}
		diff := absInt64(sample.EventTime - r.Timestamp)
		if diff < bestDiff {
			bestDiff = diff
			bestIdx = i
		}
	}
	if bestIdx >= 0 {
		applySampleToRecord(r, list[bestIdx].TTFTMs, list[bestIdx].DurationMs)
	}
}

func (s *SidecarStore) enrichCodexLocked(r *domain.RequestRecord, consumed map[string]map[int]bool) {
	// 子代理的 conversation.id 对应原线程 ID（SubagentSessionID），主会话对应 SessionID
	sid := r.SubagentSessionID
	if sid == "" {
		sid = r.SessionID
	}
	list := s.codexBySession[sid]
	if len(list) == 0 && r.SubagentSessionID != "" {
		sid = r.SessionID
		list = s.codexBySession[sid]
	}
	if len(list) == 0 {
		return
	}

	used := consumed[sid]
	if used == nil {
		used = make(map[int]bool)
		consumed[sid] = used
	}

	rawIn := r.RawInputTokens
	if rawIn == 0 {
		rawIn = r.InputTokens + r.CacheRead
	}

	// 第一轮：优先匹配带有 Token 签名的 codex.sse_event(response.completed)
	bestSSE := -1
	bestSSEDiff := int64(30_001)
	for i, sample := range list {
		if used[i] || sample.Source != "otel_codex_sse" {
			continue
		}
		if sample.OutputTokens != r.OutputTokens || sample.CacheRead != r.CacheRead {
			continue
		}
		if sample.RawInput > 0 && rawIn > 0 && sample.RawInput != rawIn {
			continue
		}
		diff := absInt64(sample.EventTime - r.Timestamp)
		if diff < bestSSEDiff {
			bestSSEDiff = diff
			bestSSE = i
		}
	}
	if bestSSE >= 0 {
		used[bestSSE] = true
		sample := list[bestSSE]
		ttftMs := sample.TTFTMs
		durMs := sample.DurationMs

		// 若 SSE 样本只带了 ttft_ms 而缺少 duration_ms，尝试在同一时间窗内补齐同会话的 req 耗时
		if durMs == nil {
			if reqIdx := findNearestCodexAux(list, used, "otel_codex_req", r.Timestamp, 15_000); reqIdx >= 0 {
				used[reqIdx] = true
				durMs = list[reqIdx].DurationMs
			}
		}
		applySampleToRecord(r, ttftMs, durMs)
		return
	}

	// 第二轮（如 WebSocket 模式无 sse_event_completed）：按时间窗就近配对 req 与 ttft 样本
	var ttftMs, durMs *float64
	if reqIdx := findNearestCodexAux(list, used, "otel_codex_req", r.Timestamp, 15_000); reqIdx >= 0 {
		used[reqIdx] = true
		durMs = list[reqIdx].DurationMs
	}
	if ttftIdx := findNearestCodexAux(list, used, "otel_codex_ttft", r.Timestamp, 15_000); ttftIdx >= 0 {
		used[ttftIdx] = true
		ttftMs = list[ttftIdx].TTFTMs
	}
	if ttftMs != nil || durMs != nil {
		applySampleToRecord(r, ttftMs, durMs)
	}
}

func findNearestCodexAux(list []MetricSample, used map[int]bool, source string, targetMs, maxWindowMs int64) int {
	bestIdx := -1
	bestDiff := maxWindowMs + 1
	for i, sample := range list {
		if used[i] || sample.Source != source {
			continue
		}
		diff := absInt64(sample.EventTime - targetMs)
		if diff < bestDiff {
			bestDiff = diff
			bestIdx = i
		}
	}
	return bestIdx
}

func applySampleToRecord(r *domain.RequestRecord, ttftMs, durMs *float64) {
	matched := false
	if ttftMs != nil && *ttftMs > 0 {
		v := *ttftMs / 1000.0
		r.TTFTSeconds = &v
		r.TTFTApprox = false
		matched = true
	}
	if durMs != nil && *durMs > 0 {
		v := *durMs / 1000.0
		r.DurationSeconds = &v
		r.DurationApprox = false
		matched = true
	}
	if !matched {
		return
	}
	r.TelemetryMatched = true

	// 仅在存在精确总耗时（或已有估算耗时）且输出足够时重算精确输出速度：
	// 若同时拥有 TTFT 且生成阶段时长 (Duration - TTFT) >= 0.2s，则按纯解码生成速率计算。
	if r.DurationSeconds != nil && *r.DurationSeconds >= 0.2 && r.OutputTokens >= 10 {
		denom := *r.DurationSeconds
		if r.TTFTSeconds != nil && (*r.DurationSeconds-*r.TTFTSeconds) >= 0.2 {
			denom = *r.DurationSeconds - *r.TTFTSeconds
		}
		spd := float64(r.OutputTokens) / denom
		r.TokensPerSec = &spd
	}
}
