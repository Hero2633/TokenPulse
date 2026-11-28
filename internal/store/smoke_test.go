package store

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"TokenPulse/internal/config"
	"TokenPulse/internal/domain"
	"TokenPulse/internal/pricing"
)

func TestBuildRollingWindowBuckets(t *testing.T) {
	now := time.Now()
	recs := []domain.RequestRecord{
		{Timestamp: now.Add(-6 * time.Hour).UnixMilli(), Agent: "A", SessionID: "old", SentModel: "m-old", InputTokens: 999, CostUSD: 9},
		{Timestamp: now.Add(-2 * time.Hour).UnixMilli(), Agent: "A", SessionID: "s1", SentModel: "m1", InputTokens: 100, OutputTokens: 20, CacheRead: 300, CostUSD: 1, SavedCostUSD: 0.5},
		{Timestamp: now.Add(-10 * time.Minute).UnixMilli(), Agent: "B", SessionID: "s2", SentModel: "m2", InputTokens: 200, OutputTokens: 40, CacheRead: 600, CostUSD: 3, SavedCostUSD: 1},
	}
	w := buildRollingWindow(recs, 5)
	if len(w.Buckets) != 20 || w.Requests != 2 || w.ActiveSessions != 2 {
		t.Fatalf("unexpected window: buckets=%d req=%d sess=%d", len(w.Buckets), w.Requests, w.ActiveSessions)
	}
	if w.CacheHitRate <= 0 || w.SavedCostUSD != 1.5 || w.TopModel != "m2" || w.PeakSlotTokens <= 0 {
		t.Fatalf("unexpected aggregates: %+v", w)
	}
	var reqSum int
	var tokSum int64
	for _, b := range w.Buckets {
		reqSum += b.Requests
		tokSum += b.TotalTokens
	}
	if reqSum != w.Requests || tokSum != w.TotalTokens {
		t.Fatalf("bucket sums mismatch: req %d/%d tok %d/%d", reqSum, w.Requests, tokSum, w.TotalTokens)
	}
}

func TestSmokeRealLocalMultiProviderScan(t *testing.T) {
	cfg := config.LoadOrDefault()
	st := New(cfg)
	_, err := st.ScanAll(false)
	if err != nil {
		t.Fatalf("ScanAll failed: %v", err)
	}
	stats := st.GetDashboardStats("all", "")
	t.Logf("Total sessions=%d requests=%d allCount=%d input=%d output=%d cacheRead=%d hitRate=%.2f%% cost=$%.4f",
		stats.ActiveSessions, stats.TotalRequests, stats.AllRequestsCount, stats.TotalInputTokens, stats.TotalOutputTokens,
		stats.TotalCacheRead, stats.AvgCacheHitRate, stats.TotalCostUSD)
	for _, ds := range stats.DataSources {
		t.Logf("  DataSource [%s] status=%s files=%d records=%d", ds.Name, ds.Status, ds.FileCount, ds.RecordCount)
	}
	codexStats := st.GetDashboardStats("all", "Codex")
	agStats := st.GetDashboardStats("all", "Antigravity")
	t.Logf("Codex only: sessions=%d requests=%d cost=$%.4f | Antigravity only: sessions=%d requests=%d cost=$%.4f",
		codexStats.ActiveSessions, codexStats.TotalRequests, codexStats.TotalCostUSD,
		agStats.ActiveSessions, agStats.TotalRequests, agStats.TotalCostUSD)
	if codexStats.AllRequestsCount != stats.TotalRequests {
		t.Fatalf("expected AllRequestsCount=%d, got %d", stats.TotalRequests, codexStats.AllRequestsCount)
	}
	if len(codexStats.AgentDistributions) != len(stats.AgentDistributions) {
		t.Fatalf("expected full AgentDistributions preserved under single agent filter")
	}
	for _, s := range st.GetSessions("all") {
		t.Logf("  Session [%s] title=%q steps=%d subagents=%d cost=$%.4f",
			s.Agent, s.SessionTitle, s.RequestCount, s.SubagentCount, s.TotalCostUSD)
	}
}

func TestDashboardAgentFilterAndCodexSubagentMerge(t *testing.T) {
	tmp := t.TempDir()
	codexSess := filepath.Join(tmp, "codex", "sessions", "2026", "09", "01")
	if err := os.MkdirAll(codexSess, 0o755); err != nil {
		t.Fatal(err)
	}

	rootFile := filepath.Join(codexSess, "rollout-root.jsonl")
	rootContent := `{"timestamp":"2026-09-01T14:00:00Z","type":"session_meta","payload":{"id":"codex-root","originator":"Codex Desktop","source":"vscode"}}
{"timestamp":"2026-09-01T14:00:01Z","type":"turn_context","payload":{"model":"gpt-5.6-luna"}}
{"timestamp":"2026-09-01T14:00:02Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":1000,"cached_input_tokens":800,"output_tokens":100},"total_token_usage":{"input_tokens":1000,"cached_input_tokens":800,"output_tokens":100}}}}
`
	subFile := filepath.Join(codexSess, "rollout-sub.jsonl")
	subContent := `{"timestamp":"2026-09-01T14:03:00Z","type":"session_meta","payload":{"id":"codex-sub","parent_thread_id":"codex-root","originator":"Codex Desktop","source":{"subagent":{"other":"guardian"}}}}
{"timestamp":"2026-09-01T14:03:01Z","type":"turn_context","payload":{"model":"gpt-5.6-luna"}}
{"timestamp":"2026-09-01T14:03:02Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":500,"cached_input_tokens":400,"output_tokens":50},"total_token_usage":{"input_tokens":500,"cached_input_tokens":400,"output_tokens":50}}}}
`
	if err := os.WriteFile(rootFile, []byte(rootContent), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(subFile, []byte(subContent), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmp, "codex", "session_index.jsonl"),
		[]byte(`{"id":"codex-root","thread_name":"主会话标题"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	agBrain := filepath.Join(tmp, "ag", "ag-1", ".system_generated", "logs")
	if err := os.MkdirAll(agBrain, 0o755); err != nil {
		t.Fatal(err)
	}
	agContent := `{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-09-01T14:05:00Z","model":"gemini-4-neon-high","input_tokens":300,"output_tokens":60,"cache_read_tokens":700}` + "\n"
	if err := os.WriteFile(filepath.Join(agBrain, "transcript.jsonl"), []byte(agContent), 0o644); err != nil {
		t.Fatal(err)
	}

	cfg := domain.AppConfig{
		AntigravityBrainDir: filepath.Join(tmp, "ag"),
		CodexHomeDir:        filepath.Join(tmp, "codex"),
		ClaudeProjectsDir:   filepath.Join(tmp, "claude-missing"),
		WatchEnabled:        true,
		PricingRules:        pricing.DefaultRules(),
	}
	st := New(cfg)
	if _, err := st.ScanAll(false); err != nil {
		t.Fatalf("ScanAll failed: %v", err)
	}

	allStats := st.GetDashboardStats("all", "")
	if allStats.TotalRequests != 3 || allStats.ActiveSessions != 2 {
		t.Fatalf("expected 3 requests across 2 root sessions, got req=%d sess=%d",
			allStats.TotalRequests, allStats.ActiveSessions)
	}

	codexStats := st.GetDashboardStats("all", "Codex")
	if codexStats.SelectedAgent != "Codex" || codexStats.TotalRequests != 2 || codexStats.ActiveSessions != 1 {
		t.Fatalf("unexpected Codex filtered stats: %+v", codexStats)
	}
	if codexStats.AllRequestsCount != 3 || len(codexStats.AgentDistributions) != 2 {
		t.Fatalf("expected AllRequestsCount=3 and 2 agent distributions, got %d / %d",
			codexStats.AllRequestsCount, len(codexStats.AgentDistributions))
	}
	if len(codexStats.TopSessions) != 1 || codexStats.TopSessions[0].SessionTitle != "主会话标题" || codexStats.TopSessions[0].SubagentCount != 1 {
		t.Fatalf("expected merged Codex root session with 1 subagent, got %+v", codexStats.TopSessions)
	}
	if len(allStats.ModelDistributions) != 2 {
		t.Fatalf("expected 2 model distributions, got %d", len(allStats.ModelDistributions))
	}
	for _, mb := range allStats.ModelDistributions {
		if len(mb.Agents) == 0 || mb.CacheHitRate <= 0 || mb.CostSharePercent <= 0 || mb.RequestSharePercent <= 0 {
			t.Fatalf("expected enriched model breakdown fields, got %+v", mb)
		}
	}
}
