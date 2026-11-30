package otel

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"TokenPulse/internal/domain"
)

func TestReceiverClaudeTracesAndLogsEnrichment(t *testing.T) {
	tmp := t.TempDir()
	sidecarPath := filepath.Join(tmp, "otel-metrics.jsonl")
	store := NewSidecarStore(sidecarPath)

	rec := NewReceiver(store, nil)
	if err := rec.Start(43191); err != nil {
		t.Fatalf("Receiver Start failed: %v", err)
	}
	defer rec.Stop()

	// 1. 发送 Claude Code Beta Traces Span (claude_code.llm_request) 且使用 gzip 压缩，同时包含敏感 prompt 确认会被丢弃
	tracePayload := `{
		"resourceSpans": [{
			"resource": { "attributes": [{"key": "service.name", "value": {"stringValue": "claude-code"}}] },
			"scopeSpans": [{
				"spans": [{
					"name": "claude_code.llm_request",
					"startTimeUnixNano": "1796000000000000000",
					"endTimeUnixNano": "1796000005000000000",
					"attributes": [
						{"key": "request_id", "value": {"stringValue": "req_claude_001"}},
						{"key": "session.id", "value": {"stringValue": "sess-claude-1"}},
						{"key": "model", "value": {"stringValue": "claude-sonnet-5.5"}},
						{"key": "duration_ms", "value": {"doubleValue": 5200}},
						{"key": "ttft_ms", "value": {"doubleValue": 1200}},
						{"key": "output_tokens", "value": {"intValue": "400"}},
						{"key": "user_prompt", "value": {"stringValue": "TOP_SECRET_SHOULD_NOT_BE_SAVED"}}
					]
				}]
			}]
		}]
	}`

	var gzBuf bytes.Buffer
	zw := gzip.NewWriter(&gzBuf)
	_, _ = zw.Write([]byte(tracePayload))
	_ = zw.Close()

	httpReq, _ := http.NewRequest(http.MethodPost, "http://127.0.0.1:43191/v1/traces", &gzBuf)
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Content-Encoding", "gzip")
	resp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		t.Fatalf("POST /v1/traces failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}

	// 验证磁盘持久化文件不包含敏感 prompt 文本
	diskRaw, err := os.ReadFile(sidecarPath)
	if err != nil {
		t.Fatalf("expected persisted sidecar file: %v", err)
	}
	if strings.Contains(string(diskRaw), "TOP_SECRET") {
		t.Fatalf("sensitive prompt leaked into sidecar file")
	}

	// 2. 重启后从磁盘重新加载侧车，验证 1:1 requestId 精确融合与解码速度公式
	reloaded := NewSidecarStore(sidecarPath)
	recs := []domain.RequestRecord{
		{
			ID:           "claude:sess-claude-1:1",
			Agent:        "Claude Code",
			SessionID:    "sess-claude-1",
			RequestID:    "req_claude_001",
			Timestamp:    1796000005000,
			OutputTokens: 400,
		},
	}
	reloaded.EnrichRecords(recs)

	r := recs[0]
	if !r.TelemetryMatched || r.DurationApprox || r.TTFTApprox {
		t.Fatalf("expected exact OTel match, got matched=%v durApprox=%v ttftApprox=%v",
			r.TelemetryMatched, r.DurationApprox, r.TTFTApprox)
	}
	if r.TTFTSeconds == nil || *r.TTFTSeconds != 1.2 {
		t.Fatalf("expected ttft 1.2s, got %v", r.TTFTSeconds)
	}
	if r.DurationSeconds == nil || *r.DurationSeconds != 5.2 {
		t.Fatalf("expected duration 5.2s, got %v", r.DurationSeconds)
	}
	// 纯解码阶段时长 = 5.2 - 1.2 = 4.0s -> 400 / 4.0 = 100 tok/s
	if r.TokensPerSec == nil || *r.TokensPerSec < 99.9 || *r.TokensPerSec > 100.1 {
		t.Fatalf("expected decode speed 100 tok/s, got %v", r.TokensPerSec)
	}
}

func TestCodexOtelCorrelationAndEnrichment(t *testing.T) {
	tmp := t.TempDir()
	sidecarPath := filepath.Join(tmp, "otel-metrics.jsonl")
	store := NewSidecarStore(sidecarPath)
	corr := NewCodexCorrelator()

	// 模拟 Codex 先发出 codex.api_request（首响耗时 900ms），4 秒后流结束发出 codex.sse_event(response.completed) 携带 ttft_ms=850
	t0 := time.Date(2026, 11, 27, 14, 42, 0, 0, time.UTC)
	logsJSON := fmt.Sprintf(`{
		"resourceLogs": [{
			"scopeLogs": [{
				"logRecords": [
					{
						"attributes": [
							{"key": "event.name", "value": {"stringValue": "codex.api_request"}},
							{"key": "event.timestamp", "value": {"stringValue": "%s"}},
							{"key": "conversation.id", "value": {"stringValue": "codex-sess-99"}},
							{"key": "model", "value": {"stringValue": "gpt-6.1-sol"}},
							{"key": "duration_ms", "value": {"stringValue": "900"}}
						]
					},
					{
						"attributes": [
							{"key": "event.name", "value": {"stringValue": "codex.sse_event"}},
							{"key": "event.kind", "value": {"stringValue": "response.completed"}},
							{"key": "event.timestamp", "value": {"stringValue": "%s"}},
							{"key": "conversation.id", "value": {"stringValue": "codex-sess-99"}},
							{"key": "model", "value": {"stringValue": "gpt-6.1-sol"}},
							{"key": "input_token_count", "value": {"stringValue": "158150"}},
							{"key": "cached_token_count", "value": {"intValue": "158000"}},
							{"key": "output_token_count", "value": {"stringValue": "200"}},
							{"key": "ttft_ms", "value": {"intValue": "850"}}
						]
					}
				]
			}]
		}]
	}`, t0.Format(time.RFC3339Nano), t0.Add(4*time.Second).Format(time.RFC3339Nano))

	var req otlpLogsRequest
	if err := json.Unmarshal([]byte(logsJSON), &req); err != nil {
		t.Fatal(err)
	}
	samples := corr.ExtractLogSamples(req, t0.Add(4*time.Second))
	store.Append(samples)

	recs := []domain.RequestRecord{
		{
			ID:             "codex:codex-sess-99:1",
			Agent:          "Codex",
			SessionID:      "codex-sess-99",
			Timestamp:      t0.Add(4*time.Second + 300*time.Millisecond).UnixMilli(),
			InputTokens:    150,
			CacheRead:      158000,
			RawInputTokens: 158150,
			OutputTokens:   200,
		},
	}
	store.EnrichRecords(recs)

	r := recs[0]
	if !r.TelemetryMatched || r.DurationApprox {
		t.Fatalf("expected Codex exact match, got %+v", r)
	}
	if r.TTFTSeconds == nil || *r.TTFTSeconds != 0.85 {
		t.Fatalf("expected ttft 0.85s, got %v", r.TTFTSeconds)
	}
	// reqStart = t0 - 900ms, completed = t0 + 4000ms -> 端到端总耗时 4.9s
	if r.DurationSeconds == nil || *r.DurationSeconds < 4.89 || *r.DurationSeconds > 4.91 {
		t.Fatalf("expected end-to-end duration 4.9s, got %v", r.DurationSeconds)
	}
	if r.TokensPerSec == nil || *r.TokensPerSec <= 0 {
		t.Fatalf("expected positive tokens/sec, got %v", r.TokensPerSec)
	}
}

func TestAutoConfigCodexAndClaudeSafeLifecycle(t *testing.T) {
	tmp := t.TempDir()

	// --- 1. Codex: 原有配置 + 自动追加托管块 + 改端口幂等更新 + 关闭清理 ---
	codexDir := filepath.Join(tmp, "codex")
	_ = os.MkdirAll(codexDir, 0o755)
	codexOrig := "model = \"gpt-6.1-sol\"\r\n[windows]\r\nsandbox = \"elevated\"\r\n"
	codexPath := filepath.Join(codexDir, "config.toml")
	_ = os.WriteFile(codexPath, []byte(codexOrig), 0o644)

	st := SyncCodexConfig(codexDir, true, 43180)
	if st.Status != "configured" {
		t.Fatalf("expected codex configured, got %+v", st)
	}
	afterAdd, _ := os.ReadFile(codexPath)
	if !strings.Contains(string(afterAdd), `sandbox = "elevated"`) ||
		!strings.Contains(string(afterAdd), "http://127.0.0.1:43180/v1/logs") {
		t.Fatalf("unexpected codex config after enable:\n%s", string(afterAdd))
	}
	if _, err := os.Stat(codexPath + ".tokenpulse.bak"); err != nil {
		t.Fatalf("expected one-time backup file for codex config.toml")
	}

	// 改端口幂等更新
	st2 := SyncCodexConfig(codexDir, true, 43222)
	if st2.Status != "configured" {
		t.Fatalf("expected codex port update configured, got %+v", st2)
	}
	afterPort, _ := os.ReadFile(codexPath)
	if strings.Contains(string(afterPort), "43180") || !strings.Contains(string(afterPort), "43222") {
		t.Fatalf("expected port updated cleanly:\n%s", string(afterPort))
	}

	// 关闭时完整清理托管块，恢复原内容
	stOff := SyncCodexConfig(codexDir, false, 43222)
	if stOff.Status != "disabled" {
		t.Fatalf("expected codex disabled, got %+v", stOff)
	}
	afterOff, _ := os.ReadFile(codexPath)
	if string(afterOff) != codexOrig {
		t.Fatalf("expected original codex config restored:\ngot:  %q\nwant: %q", string(afterOff), codexOrig)
	}

	// 用户已有自定义 [otel] 区块时绝不覆盖
	codexCustomDir := filepath.Join(tmp, "codex-custom")
	_ = os.MkdirAll(codexCustomDir, 0o755)
	_ = os.WriteFile(filepath.Join(codexCustomDir, "config.toml"),
		[]byte("[otel]\nexporter = { otlp-http = { endpoint = \"https://otel.corp.example/v1/logs\" } }\n"), 0o644)
	stSkip := SyncCodexConfig(codexCustomDir, true, 43180)
	if stSkip.Status != "skipped_custom" {
		t.Fatalf("expected skipped_custom for user-managed codex otel, got %+v", stSkip)
	}

	// --- 2. Claude Code: 保留已有 hooks 字段 + 写入 env + 关闭清理 ---
	claudeProjDir := filepath.Join(tmp, "claude", "projects")
	_ = os.MkdirAll(claudeProjDir, 0o755)
	claudeSettingsPath := filepath.Join(tmp, "claude", "settings.json")
	_ = os.WriteFile(claudeSettingsPath, []byte(`{"hooks":{"Stop":[{"command":"echo done"}]}}`), 0o644)

	clSt := SyncClaudeConfig(claudeProjDir, true, 43180)
	if clSt.Status != "configured" {
		t.Fatalf("expected claude configured, got %+v", clSt)
	}
	rawClaude, _ := os.ReadFile(claudeSettingsPath)
	var parsed map[string]any
	if err := json.Unmarshal(rawClaude, &parsed); err != nil {
		t.Fatal(err)
	}
	if _, hasHooks := parsed["hooks"]; !hasHooks {
		t.Fatalf("expected existing hooks preserved")
	}
	envMap := parsed["env"].(map[string]any)
	if envMap["OTEL_EXPORTER_OTLP_ENDPOINT"] != "http://127.0.0.1:43180" ||
		envMap["CLAUDE_CODE_ENHANCED_TELEMETRY_BETA"] != "1" {
		t.Fatalf("unexpected claude env: %+v", envMap)
	}

	// 关闭时移除托管 env 并保留 hooks
	clOff := SyncClaudeConfig(claudeProjDir, false, 43180)
	if clOff.Status != "disabled" {
		t.Fatalf("expected claude disabled, got %+v", clOff)
	}
	rawClaudeOff, _ := os.ReadFile(claudeSettingsPath)
	var parsedOff map[string]any
	_ = json.Unmarshal(rawClaudeOff, &parsedOff)
	if _, hasHooks := parsedOff["hooks"]; !hasHooks {
		t.Fatalf("expected hooks preserved after disable")
	}
	if _, hasEnv := parsedOff["env"]; hasEnv {
		t.Fatalf("expected empty env removed after disable, got %+v", parsedOff["env"])
	}
}
