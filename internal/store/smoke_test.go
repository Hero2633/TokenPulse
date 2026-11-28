package store

import (
	"testing"

	"TokenPulse/internal/config"
)

func TestSmokeRealLocalAntigravityScan(t *testing.T) {
	cfg := config.LoadOrDefault()
	st := New(cfg)
	_, err := st.ScanAll(false)
	if err != nil {
		t.Fatalf("ScanAll failed: %v", err)
	}
	stats := st.GetDashboardStats("all")
	t.Logf("Scanned rootSessions=%d requests=%d input=%d output=%d cacheRead=%d hitRate=%.2f%% cost=$%.4f",
		stats.ActiveSessions, stats.TotalRequests, stats.TotalInputTokens, stats.TotalOutputTokens,
		stats.TotalCacheRead, stats.AvgCacheHitRate, stats.TotalCostUSD)
	for _, s := range st.GetSessions("all") {
		t.Logf("  MainSession [%s] title=%q steps=%d subagents=%d cost=$%.4f",
			s.Agent, s.SessionTitle, s.RequestCount, s.SubagentCount, s.TotalCostUSD)
	}
}
