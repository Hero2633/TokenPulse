package otel

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
)

// MetricSample 表示从官方 OTel 遥测事件/Span 中白名单提取的最小性能侧车记录。
// 严格遵循最小元数据原则：绝不保存任何用户 Prompt、模型回复正文或工具参数。
type MetricSample struct {
	Agent        string   `json:"agent"`                  // "Codex" / "Claude Code"
	Source       string   `json:"source"`                 // "otel_trace" / "otel_log" / "otel_codex_sse" / "otel_codex_req" / "otel_codex_ttft"
	ReceivedAt   int64    `json:"receivedAt"`             // 本机接收 Unix 毫秒
	EventTime    int64    `json:"eventTime"`              // 遥测事件 Unix 毫秒
	SessionID    string   `json:"sessionId,omitempty"`    // conversation.id / session.id
	RequestID    string   `json:"requestId,omitempty"`    // Claude request_id
	Model        string   `json:"model,omitempty"`        // 模型 ID
	RawInput     int64    `json:"rawInput,omitempty"`     // 原始输入（Codex 为含缓存 input_token_count，Claude 为非缓存 input_tokens）
	CacheRead    int64    `json:"cacheRead,omitempty"`    // 缓存读取 Token
	CacheWrite   int64    `json:"cacheWrite,omitempty"`   // 缓存写入 Token
	OutputTokens int64    `json:"outputTokens,omitempty"` // 输出 Token
	TTFTMs       *float64 `json:"ttftMs,omitempty"`       // 首字耗时（毫秒）
	DurationMs   *float64 `json:"durationMs,omitempty"`   // 总耗时（毫秒）
}

// --- 标准 OTLP/HTTP JSON 解码结构（OpenTelemetry Protobuf-JSON 映射） ---

type otlpLogsRequest struct {
	ResourceLogs []otlpResourceLogs `json:"resourceLogs"`
}

type otlpResourceLogs struct {
	Resource  *otlpResource   `json:"resource"`
	ScopeLogs []otlpScopeLogs `json:"scopeLogs"`
}

type otlpScopeLogs struct {
	LogRecords []otlpLogRecord `json:"logRecords"`
}

type otlpLogRecord struct {
	TimeUnixNano         json.RawMessage `json:"timeUnixNano"`
	ObservedTimeUnixNano json.RawMessage `json:"observedTimeUnixNano"`
	Body                 *otlpAnyValue   `json:"body"`
	Attributes           []otlpKeyValue  `json:"attributes"`
}

type otlpTracesRequest struct {
	ResourceSpans []otlpResourceSpans `json:"resourceSpans"`
}

type otlpResourceSpans struct {
	Resource   *otlpResource    `json:"resource"`
	ScopeSpans []otlpScopeSpans `json:"scopeSpans"`
}

type otlpScopeSpans struct {
	Spans []otlpSpan `json:"spans"`
}

type otlpSpan struct {
	Name              string          `json:"name"`
	StartTimeUnixNano json.RawMessage `json:"startTimeUnixNano"`
	EndTimeUnixNano   json.RawMessage `json:"endTimeUnixNano"`
	Attributes        []otlpKeyValue  `json:"attributes"`
	Events            []otlpSpanEvent `json:"events"`
}

type otlpSpanEvent struct {
	TimeUnixNano json.RawMessage `json:"timeUnixNano"`
	Name         string          `json:"name"`
	Attributes   []otlpKeyValue  `json:"attributes"`
}

type otlpResource struct {
	Attributes []otlpKeyValue `json:"attributes"`
}

type otlpKeyValue struct {
	Key   string       `json:"key"`
	Value otlpAnyValue `json:"value"`
}

type otlpAnyValue struct {
	StringValue *string         `json:"stringValue"`
	IntValue    json.RawMessage `json:"intValue"`
	DoubleValue json.RawMessage `json:"doubleValue"`
	BoolValue   *bool           `json:"boolValue"`
}

// attrMap 将 OTLP KeyValue 列表解析为轻量 map，并在入口处直接过滤敏感文本键。
type attrMap map[string]otlpAnyValue

func buildAttrMap(kvs []otlpKeyValue) attrMap {
	m := make(attrMap, len(kvs))
	for _, kv := range kvs {
		k := strings.TrimSpace(kv.Key)
		if k == "" || isSensitiveAttrKey(k) {
			continue
		}
		m[k] = kv.Value
	}
	return m
}

func isSensitiveAttrKey(key string) bool {
	lower := strings.ToLower(key)
	switch lower {
	case "prompt", "user_prompt", "tool_input", "tool_output", "tool_parameters",
		"content", "message", "completion", "gen_ai.prompt", "gen_ai.completion":
		return true
	}
	return strings.Contains(lower, "prompt_text") || strings.Contains(lower, "tool_content")
}

func (m attrMap) str(keys ...string) string {
	for _, k := range keys {
		v, ok := m[k]
		if !ok {
			continue
		}
		if s := v.asString(); s != "" {
			return s
		}
	}
	return ""
}

func (m attrMap) int64Val(keys ...string) (int64, bool) {
	for _, k := range keys {
		v, ok := m[k]
		if !ok {
			continue
		}
		if n, valid := v.asInt64(); valid {
			return n, true
		}
	}
	return 0, false
}

func (m attrMap) float64Val(keys ...string) (float64, bool) {
	for _, k := range keys {
		v, ok := m[k]
		if !ok {
			continue
		}
		if f, valid := v.asFloat64(); valid {
			return f, true
		}
	}
	return 0, false
}

func (v otlpAnyValue) asString() string {
	if v.StringValue != nil {
		return strings.TrimSpace(*v.StringValue)
	}
	if len(v.IntValue) > 0 {
		return strings.Trim(strings.TrimSpace(string(v.IntValue)), `"`)
	}
	if len(v.DoubleValue) > 0 {
		return strings.Trim(strings.TrimSpace(string(v.DoubleValue)), `"`)
	}
	return ""
}

func (v otlpAnyValue) asInt64() (int64, bool) {
	if len(v.IntValue) > 0 {
		s := strings.Trim(strings.TrimSpace(string(v.IntValue)), `"`)
		if n, err := strconv.ParseInt(s, 10, 64); err == nil {
			return n, true
		}
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			return int64(f), true
		}
	}
	if len(v.DoubleValue) > 0 {
		s := strings.Trim(strings.TrimSpace(string(v.DoubleValue)), `"`)
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			return int64(f), true
		}
	}
	if v.StringValue != nil {
		s := strings.TrimSpace(*v.StringValue)
		if s != "" {
			if n, err := strconv.ParseInt(s, 10, 64); err == nil {
				return n, true
			}
			if f, err := strconv.ParseFloat(s, 64); err == nil {
				return int64(f), true
			}
		}
	}
	return 0, false
}

func (v otlpAnyValue) asFloat64() (float64, bool) {
	if len(v.DoubleValue) > 0 {
		s := strings.Trim(strings.TrimSpace(string(v.DoubleValue)), `"`)
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			return f, true
		}
	}
	if len(v.IntValue) > 0 {
		s := strings.Trim(strings.TrimSpace(string(v.IntValue)), `"`)
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			return f, true
		}
	}
	if v.StringValue != nil {
		s := strings.TrimSpace(*v.StringValue)
		if s != "" {
			if f, err := strconv.ParseFloat(s, 64); err == nil {
				return f, true
			}
		}
	}
	return 0, false
}

func parseUnixNanoToMillis(raw json.RawMessage) int64 {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	if s == "" || s == "null" || s == "0" {
		return 0
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n <= 0 {
		return 0
	}
	return n / int64(time.Millisecond)
}

func parseISOToMillis(raw string) int64 {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0
	}
	if ts, err := time.Parse(time.RFC3339Nano, s); err == nil && !ts.IsZero() {
		return ts.UnixMilli()
	}
	if ts, err := time.Parse(time.RFC3339, s); err == nil && !ts.IsZero() {
		return ts.UnixMilli()
	}
	return 0
}

func ptrFloat64(v float64) *float64 {
	cp := v
	return &cp
}

func isPlausibleMs(ms float64) bool {
	return ms > 0 && ms <= 600_000
}
