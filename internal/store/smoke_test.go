package store

import (
	"testing"
	"TokenPulse/internal/pricing"
)

func TestSmokeRealLocalAntigravityScan(t *testing.T) {
	cfg := pricing.LoadOrDefaultConfig()
	st := New(cfg)
	_, err := st.ScanAll(false)
	if err != nil {
		t.Fatalf("ScanAll failed: %v", err)
	}
	stats := st.GetDashboardStats("all")
	t.Logf("Scanned sessions=%d requests=%d input=%d output=%d cacheRead=%d hitRate=%.2f%% cost=$%.4f",
		stats.ActiveSessions, stats.TotalRequests, stats.TotalInputTokens, stats.TotalOutputTokens,
		stats.TotalCacheRead, stats.AvgCacheHitRate, stats.TotalCostUSD)
	for _, s := range st.GetSessions("all") {
		t.Logf("  Session [%s] title=%q steps=%d", s.Agent, s.SessionTitle, s.RequestCount)
	}
	if stats.TotalRequests == 0 {
		t.Log("Warning: no local Antigravity requests found")
	}
}
