package otel

import (
	"strings"
	"sync"
	"time"
)

// codexSessionWindow 维护单个 Codex 会话在一次模型调用过程中的瞬态时间锚点，
// 用于把先后到达的 api_request / turn_ttft / sse_event(response.completed) 合并为完整单步性能样本。
type codexSessionWindow struct {
	lastReqStartMs int64   // 推导出的最近一次请求发起时间（eventTime - reqDurationMs）
	lastReqAtMs    int64   // 最近一次 api_request / websocket_request 事件时间戳
	lastReqDurMs   float64 // 最近一次 api_request / websocket_request 报告的 duration_ms
	streamStartMs  int64   // response.created 到达时间戳
	lastTTFTMs     float64 // 最近一次 codex.turn_ttft 的首字耗时
	lastTTFTAtMs   int64   // 最近一次 codex.turn_ttft 事件时间戳
}

// CodexCorrelator 负责按 conversation.id 聚合 Codex OTLP 事件流。
// 依据官方源码：openai/codex -> codex-rs/otel/src/events/session_telemetry.rs & shared.rs
type CodexCorrelator struct {
	mu       sync.Mutex
	sessions map[string]*codexSessionWindow
}

func NewCodexCorrelator() *CodexCorrelator {
	return &CodexCorrelator{
		sessions: make(map[string]*codexSessionWindow),
	}
}

// ExtractLogSamples 从 OTLP Logs 报文中提取 Codex 性能样本。
func (c *CodexCorrelator) ExtractLogSamples(req otlpLogsRequest, now time.Time) []MetricSample {
	var out []MetricSample
	nowMs := now.UnixMilli()

	for _, rl := range req.ResourceLogs {
		for _, sl := range rl.ScopeLogs {
			for _, lr := range sl.LogRecords {
				attrs := buildAttrMap(lr.Attributes)
				evName := attrs.str("event.name")
				if evName == "" && lr.Body != nil {
					evName = lr.Body.asString()
				}
				if !strings.HasPrefix(evName, "codex.") {
					continue
				}

				evTime := parseISOToMillis(attrs.str("event.timestamp"))
				if evTime == 0 {
					evTime = parseUnixNanoToMillis(lr.TimeUnixNano)
				}
				if evTime == 0 {
					evTime = parseUnixNanoToMillis(lr.ObservedTimeUnixNano)
				}
				if evTime == 0 {
					evTime = nowMs
				}

				if sample, ok := c.consumeCodexEvent(evName, attrs, evTime, nowMs); ok {
					out = append(out, sample)
				}
			}
		}
	}
	return out
}

// ExtractTraceSamples 兼容用户同时启用 Codex trace_exporter 时 Span Events 内嵌的 codex.* 事件。
func (c *CodexCorrelator) ExtractTraceSamples(req otlpTracesRequest, now time.Time) []MetricSample {
	var out []MetricSample
	nowMs := now.UnixMilli()

	for _, rs := range req.ResourceSpans {
		for _, ss := range rs.ScopeSpans {
			for _, span := range ss.Spans {
				for _, ev := range span.Events {
					attrs := buildAttrMap(ev.Attributes)
					evName := attrs.str("event.name")
					if evName == "" {
						evName = ev.Name
					}
					if !strings.HasPrefix(evName, "codex.") {
						continue
					}
					evTime := parseISOToMillis(attrs.str("event.timestamp"))
					if evTime == 0 {
						evTime = parseUnixNanoToMillis(ev.TimeUnixNano)
					}
					if evTime == 0 {
						evTime = nowMs
					}
					if sample, ok := c.consumeCodexEvent(evName, attrs, evTime, nowMs); ok {
						out = append(out, sample)
					}
				}
			}
		}
	}
	return out
}

func (c *CodexCorrelator) consumeCodexEvent(
	evName string,
	attrs attrMap,
	evTime int64,
	nowMs int64,
) (MetricSample, bool) {
	sessionID := attrs.str("conversation.id", "session.id", "thread_id")
	model := attrs.str("model", "slug")

	c.mu.Lock()
	defer c.mu.Unlock()

	var win *codexSessionWindow
	if sessionID != "" {
		win = c.sessions[sessionID]
		if win == nil {
			win = &codexSessionWindow{}
			c.sessions[sessionID] = win
		}
	}

	switch evName {
	case "codex.api_request", "codex.websocket_request":
		durMs, ok := attrs.float64Val("duration_ms")
		if !ok || !isPlausibleMs(durMs) {
			return MetricSample{}, false
		}
		if win != nil {
			win.lastReqDurMs = durMs
			win.lastReqAtMs = evTime
			win.lastReqStartMs = evTime - int64(durMs)
			// 新请求开始后清理旧流起点，避免跨步骤污染
			win.streamStartMs = 0
		}
		// 同时输出请求耗时样本：当 WebSocket 路径未产生 sse_event(response.completed) 时可按会话时间窗直接补齐耗时
		return MetricSample{
			Agent:      "Codex",
			Source:     "otel_codex_req",
			ReceivedAt: nowMs,
			EventTime:  evTime,
			SessionID:  sessionID,
			Model:      model,
			DurationMs: ptrFloat64(durMs),
		}, true

	case "codex.turn_ttft":
		ttftMs, ok := attrs.float64Val("duration_ms", "ttft_ms")
		if !ok || !isPlausibleMs(ttftMs) {
			return MetricSample{}, false
		}
		if win != nil {
			win.lastTTFTMs = ttftMs
			win.lastTTFTAtMs = evTime
		}
		return MetricSample{
			Agent:      "Codex",
			Source:     "otel_codex_ttft",
			ReceivedAt: nowMs,
			EventTime:  evTime,
			SessionID:  sessionID,
			Model:      model,
			TTFTMs:     ptrFloat64(ttftMs),
		}, true

	case "codex.sse_event":
		kind := attrs.str("event.kind")
		if kind == "response.created" {
			if win != nil {
				win.streamStartMs = evTime
			}
			return MetricSample{}, false
		}
		if kind != "response.completed" {
			return MetricSample{}, false
		}

		// response.completed 携带完整 Token 签名与原生 ttft_ms
		rawIn, _ := attrs.int64Val("input_token_count")
		outTok, _ := attrs.int64Val("output_token_count")
		cacheRead, _ := attrs.int64Val("cached_token_count")
		cacheWrite, _ := attrs.int64Val("cache_write_token_count")

		var ttftPtr *float64
		if t, ok := attrs.float64Val("ttft_ms"); ok && isPlausibleMs(t) {
			ttftPtr = ptrFloat64(t)
		} else if win != nil && win.lastTTFTMs > 0 && absInt64(evTime-win.lastTTFTAtMs) <= 60_000 {
			ttftPtr = ptrFloat64(win.lastTTFTMs)
		}

		// 统一推导单步端到端耗时：
		// 若刚收到同会话的 api_request（无论是在首响时打点还是在流结束时打点），
		// reqStart = lastReqAtMs - lastReqDurMs，则 evTime - reqStart 即端到端总耗时。
		var durPtr *float64
		if d, ok := attrs.float64Val("duration_ms"); ok && isPlausibleMs(d) {
			durPtr = ptrFloat64(d)
		} else if win != nil {
			if win.lastReqStartMs > 0 && evTime >= win.lastReqStartMs && (evTime-win.lastReqAtMs) <= 300_000 {
				totalMs := float64(evTime - win.lastReqStartMs)
				if isPlausibleMs(totalMs) {
					// 若响应流明显晚于 api_request，则取端到端差值；否则回退为 lastReqDurMs
					if totalMs >= win.lastReqDurMs {
						durPtr = ptrFloat64(totalMs)
					} else if isPlausibleMs(win.lastReqDurMs) {
						durPtr = ptrFloat64(win.lastReqDurMs)
					}
				}
			}
			if durPtr == nil && win.streamStartMs > 0 && evTime > win.streamStartMs {
				streamMs := float64(evTime - win.streamStartMs)
				if ttftPtr != nil {
					streamMs += *ttftPtr
				}
				if isPlausibleMs(streamMs) {
					durPtr = ptrFloat64(streamMs)
				}
			}
			// 本步完成后重置本步窗口，防止下一轮误复用
			win.lastReqStartMs = 0
			win.lastReqDurMs = 0
			win.streamStartMs = 0
			win.lastTTFTMs = 0
		}

		if ttftPtr == nil && durPtr == nil {
			return MetricSample{}, false
		}

		return MetricSample{
			Agent:        "Codex",
			Source:       "otel_codex_sse",
			ReceivedAt:   nowMs,
			EventTime:    evTime,
			SessionID:    sessionID,
			Model:        model,
			RawInput:     rawIn,
			CacheRead:    cacheRead,
			CacheWrite:   cacheWrite,
			OutputTokens: outTok,
			TTFTMs:       ttftPtr,
			DurationMs:   durPtr,
		}, true
	}

	return MetricSample{}, false
}

func absInt64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}
