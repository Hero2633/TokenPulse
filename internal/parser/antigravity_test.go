package parser

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"TokenPulse/internal/pricing"
)

func TestSplitModelAndEffort(t *testing.T) {
	cases := []struct {
		in     string
		model  string
		effort string
	}{
		{"gemini-4-neon-high", "gemini-4-neon", "high"},
		{"gemini-4-carbon-medium", "gemini-4-carbon", "medium"},
		{"gemini-2.5-pro", "gemini-2.5-pro", ""},
		{"gpt-5-codex-xhigh", "gpt-5-codex", "xhigh"},
	}
	for _, tc := range cases {
		m, e := SplitModelAndEffort(tc.in)
		if m != tc.model || e != tc.effort {
			t.Fatalf("SplitModelAndEffort(%q) = (%q, %q), want (%q, %q)", tc.in, m, e, tc.model, tc.effort)
		}
	}
}

func TestParseAntigravityTranscript(t *testing.T) {
	tmpDir := t.TempDir()
	sample := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-11-28T08:06:38Z","content":"secret user prompt"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-11-28T08:06:38Z","model":"gemini-4-neon-high","input_tokens":20774,"cache_read_tokens":0,"output_tokens":271,"thinking":"internal thought","tool_calls":[{"name":"read_file","args":{"Path":"secret"}}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-11-28T08:06:44Z","content":"tool result"}
{"step_index":6,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-11-28T08:06:59Z","model":"gemini-4-neon-high","input_tokens":2990,"cache_read_tokens":21927,"output_tokens":1320,"thinking":"more thought","tool_calls":[{"name":"run_command"},{"name":"search_web"}]}
`
	fp := filepath.Join(tmpDir, "transcript.jsonl")
	if err := os.WriteFile(fp, []byte(sample), 0o644); err != nil {
		t.Fatal(err)
	}

	obs := map[int]time.Time{
		6: time.Date(2026, 11, 28, 8, 7, 11, 500_000_000, time.UTC),
	}
	recs, err := ParseAntigravityTranscript(fp, "sess-test-1", pricing.DefaultPricingRules(), obs)
	if err != nil {
		t.Fatalf("ParseAntigravityTranscript failed: %v", err)
	}
	if len(recs) != 2 {
		t.Fatalf("expected 2 records, got %d", len(recs))
	}

	r0 := recs[0]
	if r0.SentModel != "gemini-4-neon" || r0.ReasoningEffort != "high" {
		t.Fatalf("unexpected model split: %s / %s", r0.SentModel, r0.ReasoningEffort)
	}
	if r0.DurationSeconds == nil || *r0.DurationSeconds != 6.0 {
		t.Fatalf("expected adjacent-step duration 6.0s, got %v", r0.DurationSeconds)
	}
	if len(r0.ToolNames) != 1 || r0.ToolNames[0] != "read_file" {
		t.Fatalf("unexpected tools: %v", r0.ToolNames)
	}

	r1 := recs[1]
	if r1.CacheRead != 21927 || r1.CacheHitRate < 87.9 || r1.CacheHitRate > 88.1 {
		t.Fatalf("unexpected cache hit rate: %f", r1.CacheHitRate)
	}
	if r1.DurationSeconds == nil || *r1.DurationSeconds != 12.5 {
		t.Fatalf("expected live observed duration 12.5s, got %v", r1.DurationSeconds)
	}
	if r1.CostUSD <= 0 || r1.SavedCostUSD <= 0 {
		t.Fatalf("expected positive cost and saved cost, got cost=%f saved=%f", r1.CostUSD, r1.SavedCostUSD)
	}
}

func TestParsePbtxtTitle(t *testing.T) {
	raw := `title:"AI工具Token监控软件方案评估"  last_user_view_time:{seconds:1795856505  nanos:199000000}`
	if got := ParsePbtxtTitle(raw); got != "AI工具Token监控软件方案评估" {
		t.Fatalf("got %q, want %q", got, "AI工具Token监控软件方案评估")
	}

	rawEscaped := `title:"测试 \"引号\" 标题" plan_execute:true`
	if got := ParsePbtxtTitle(rawEscaped); got != `测试 "引号" 标题` {
		t.Fatalf("got %q, want %q", got, `测试 "引号" 标题`)
	}
}

func TestDeduplicateStepIndexAndPreventFalseDuration(t *testing.T) {
	tmpDir := t.TempDir()
	// step_index=10 重复出现两次，应只计数最后一次；且其后紧跟 USER_INPUT（间隔 120s），绝不能把用户等待时间算成耗时
	sample := `{"step_index":10,"source":"MODEL","type":"PLANNER_RESPONSE","status":"RUNNING","created_at":"2026-11-28T08:10:00Z","model":"gemini-4-neon-high","input_tokens":1000,"cache_read_tokens":5000,"output_tokens":50}
{"step_index":10,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-11-28T08:10:00Z","model":"gemini-4-neon-high","input_tokens":1000,"cache_read_tokens":9000,"output_tokens":300}
{"step_index":11,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-11-28T08:12:00Z","content":"next message"}
`
	fp := filepath.Join(tmpDir, "transcript.jsonl")
	if err := os.WriteFile(fp, []byte(sample), 0o644); err != nil {
		t.Fatal(err)
	}

	recs, err := ParseAntigravityTranscript(fp, "sess-dedup", pricing.DefaultPricingRules(), nil)
	if err != nil {
		t.Fatalf("ParseAntigravityTranscript failed: %v", err)
	}
	if len(recs) != 1 {
		t.Fatalf("expected 1 deduplicated record, got %d", len(recs))
	}
	if recs[0].CacheRead != 9000 || recs[0].OutputTokens != 300 {
		t.Fatalf("expected latest step values (9000/300), got (%d/%d)", recs[0].CacheRead, recs[0].OutputTokens)
	}
	if recs[0].CacheHitRate != 90.0 {
		t.Fatalf("expected exact cache hit rate 90.0%%, got %.2f%%", recs[0].CacheHitRate)
	}
	if recs[0].DurationSeconds != nil {
		t.Fatalf("expected nil duration before USER_INPUT, got %v", *recs[0].DurationSeconds)
	}
}
