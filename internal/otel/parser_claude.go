package otel

import (
	"strings"
	"time"
)

// ExtractClaudeTraceSamples 从 OTLP Traces 报文中提取 Claude Code 的 claude_code.llm_request Span 性能数据。
// 官方文档依据：https://code.claude.com/docs/en/monitoring-usage.md (Traces beta -> claude_code.llm_request)
func ExtractClaudeTraceSamples(req otlpTracesRequest, now time.Time) []MetricSample {
	var out []MetricSample
	nowMs := now.UnixMilli()

	for _, rs := range req.ResourceSpans {
		var resAttrs attrMap
		if rs.Resource != nil {
			resAttrs = buildAttrMap(rs.Resource.Attributes)
		}
		serviceName := strings.ToLower(resAttrs.str("service.name"))

		for _, ss := range rs.ScopeSpans {
			for _, span := range ss.Spans {
				attrs := buildAttrMap(span.Attributes)
				spanType := attrs.str("span.type")
				isClaudeLLM := span.Name == "claude_code.llm_request" ||
					spanType == "claude_code.llm_request" ||
					(strings.Contains(serviceName, "claude") && strings.HasSuffix(span.Name, "llm_request"))
				if !isClaudeLLM {
					continue
				}

				reqID := attrs.str("request_id", "gen_ai.response.id")
				sessionID := attrs.str("session.id", "session_id")
				model := attrs.str("model", "gen_ai.request.model")

				var durPtr *float64
				if d, ok := attrs.float64Val("duration_ms"); ok && isPlausibleMs(d) {
					durPtr = ptrFloat64(d)
				} else {
					startMs := parseUnixNanoToMillis(span.StartTimeUnixNano)
					endMs := parseUnixNanoToMillis(span.EndTimeUnixNano)
					if startMs > 0 && endMs > startMs {
						d := float64(endMs - startMs)
						if isPlausibleMs(d) {
							durPtr = ptrFloat64(d)
						}
					}
				}

				var ttftPtr *float64
				if t, ok := attrs.float64Val("ttft_ms", "first_content_ms"); ok && isPlausibleMs(t) {
					ttftPtr = ptrFloat64(t)
				}

				if durPtr == nil && ttftPtr == nil {
					continue
				}

				inTok, _ := attrs.int64Val("input_tokens")
				outTok, _ := attrs.int64Val("output_tokens")
				cacheRead, _ := attrs.int64Val("cache_read_tokens")
				cacheWrite, _ := attrs.int64Val("cache_creation_tokens")

				evTime := parseUnixNanoToMillis(span.EndTimeUnixNano)
				if evTime == 0 {
					evTime = parseUnixNanoToMillis(span.StartTimeUnixNano)
				}
				if evTime == 0 {
					evTime = nowMs
				}

				out = append(out, MetricSample{
					Agent:        "Claude Code",
					Source:       "otel_trace",
					ReceivedAt:   nowMs,
					EventTime:    evTime,
					SessionID:    sessionID,
					RequestID:    reqID,
					Model:        model,
					RawInput:     inTok,
					CacheRead:    cacheRead,
					CacheWrite:   cacheWrite,
					OutputTokens: outTok,
					TTFTMs:       ttftPtr,
					DurationMs:   durPtr,
				})
			}
		}
	}
	return out
}

// ExtractClaudeLogSamples 从 OTLP Logs 报文中提取 Claude Code 的 claude_code.api_request 事件。
// 官方文档依据：https://code.claude.com/docs/en/monitoring-usage.md (Events -> claude_code.api_request)
func ExtractClaudeLogSamples(req otlpLogsRequest, now time.Time) []MetricSample {
	var out []MetricSample
	nowMs := now.UnixMilli()

	for _, rl := range req.ResourceLogs {
		var resAttrs attrMap
		if rl.Resource != nil {
			resAttrs = buildAttrMap(rl.Resource.Attributes)
		}
		serviceName := strings.ToLower(resAttrs.str("service.name"))

		for _, sl := range rl.ScopeLogs {
			for _, lr := range sl.LogRecords {
				attrs := buildAttrMap(lr.Attributes)
				evName := attrs.str("event.name")
				body := ""
				if lr.Body != nil {
					body = lr.Body.asString()
				}

				isClaudeAPIReq := body == "claude_code.api_request" ||
					evName == "claude_code.api_request" ||
					(evName == "api_request" && (strings.Contains(serviceName, "claude") || attrs.str("request_id") != ""))
				if !isClaudeAPIReq {
					continue
				}

				var durPtr *float64
				if d, ok := attrs.float64Val("duration_ms"); ok && isPlausibleMs(d) {
					durPtr = ptrFloat64(d)
				}
				var ttftPtr *float64
				if t, ok := attrs.float64Val("ttft_ms", "first_content_ms"); ok && isPlausibleMs(t) {
					ttftPtr = ptrFloat64(t)
				}
				if durPtr == nil && ttftPtr == nil {
					continue
				}

				inTok, _ := attrs.int64Val("input_tokens")
				outTok, _ := attrs.int64Val("output_tokens")
				cacheRead, _ := attrs.int64Val("cache_read_tokens")
				cacheWrite, _ := attrs.int64Val("cache_creation_tokens")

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

				out = append(out, MetricSample{
					Agent:        "Claude Code",
					Source:       "otel_log",
					ReceivedAt:   nowMs,
					EventTime:    evTime,
					SessionID:    attrs.str("session.id", "session_id"),
					RequestID:    attrs.str("request_id"),
					Model:        attrs.str("model"),
					RawInput:     inTok,
					CacheRead:    cacheRead,
					CacheWrite:   cacheWrite,
					OutputTokens: outTok,
					TTFTMs:       ttftPtr,
					DurationMs:   durPtr,
				})
			}
		}
	}
	return out
}
