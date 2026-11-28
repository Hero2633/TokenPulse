package antigravity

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

func TestParseTranscriptAndDedup(t *testing.T) {
	tmpDir := t.TempDir()
	sample := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-11-28T08:06:38Z","content":"secret"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"RUNNING","created_at":"2026-11-28T08:06:38Z","model":"gemini-4-neon-high","input_tokens":100,"cache_read_tokens":0,"output_tokens":10}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-11-28T08:06:38Z","model":"gemini-4-neon-high","input_tokens":20774,"cache_read_tokens":0,"output_tokens":271,"tool_calls":[{"name":"read_file"}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-11-28T08:06:44Z","content":"tool"}
{"step_index":6,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-11-28T08:06:59Z","model":"gemini-4-neon-high","input_tokens":2990,"cache_read_tokens":21927,"output_tokens":1320}
{"step_index":7,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-11-28T08:15:00Z","content":"later"}
`
	fp := filepath.Join(tmpDir, "transcript.jsonl")
	if err := os.WriteFile(fp, []byte(sample), 0o644); err != nil {
		t.Fatal(err)
	}

	recs, err := ParseTranscript(fp, "sess-1", pricing.DefaultRules(), map[int]time.Time{})
	if err != nil {
		t.Fatalf("ParseTranscript failed: %v", err)
	}
	if len(recs) != 2 {
		t.Fatalf("expected 2 deduplicated records, got %d", len(recs))
	}
	if recs[0].InputTokens != 20774 || recs[0].DurationSeconds == nil || *recs[0].DurationSeconds != 6.0 {
		t.Fatalf("unexpected r0: %+v", recs[0])
	}
	if recs[1].DurationSeconds != nil {
		t.Fatalf("expected nil duration before USER_INPUT, got %v", *recs[1].DurationSeconds)
	}
}

func TestSubagentResolution(t *testing.T) {
	parentOf := map[string]string{
		"child-1": "root-1",
		"grand-1": "child-1",
	}
	if got := ResolveRootSession("grand-1", parentOf); got != "root-1" {
		t.Fatalf("got %q, want root-1", got)
	}
	if got := ResolveRootSession("root-1", parentOf); got != "root-1" {
		t.Fatalf("got %q, want root-1", got)
	}
}

func TestParsePbtxtTitle(t *testing.T) {
	raw := `title:"AI工具Token监控软件方案评估"  last_user_view_time:{seconds:1795856505}`
	if got := ParsePbtxtTitle(raw); got != "AI工具Token监控软件方案评估" {
		t.Fatalf("got %q", got)
	}
}
