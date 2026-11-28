package codex

import (
	"os"
	"path/filepath"
	"testing"

	"TokenPulse/internal/pricing"
)

func TestParseRolloutAndTokenMath(t *testing.T) {
	tmp := t.TempDir()
	rolloutPath := filepath.Join(tmp, "rollout-test.jsonl")

	// 第一条 token_count: input=22080, cached=20992 -> 非缓存新输入应为 1088, 命中率 = 20992/22080 = 95.07%
	// 第二条 total_token_usage 与第一条完全一致 -> 必须被去重跳过
	// 第三条来自 CLI originator
	content := `{"timestamp":"2026-11-08T08:30:00Z","type":"session_meta","payload":{"id":"sess-codex-1","originator":"Codex Desktop","source":"vscode"}}
{"timestamp":"2026-11-08T08:30:05Z","type":"turn_context","payload":{"model":"gpt-5.6-terra","effort":"high"}}
{"timestamp":"2026-11-08T08:30:10Z","type":"event_msg","payload":{"type":"token_count","info":null}}
{"timestamp":"2026-11-08T08:30:20Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":22080,"cached_input_tokens":20992,"cache_write_input_tokens":0,"output_tokens":248,"reasoning_output_tokens":27,"total_tokens":22328},"total_token_usage":{"input_tokens":22080,"cached_input_tokens":20992,"cache_write_input_tokens":0,"output_tokens":248}}}}
{"timestamp":"2026-11-08T08:30:21Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":22080,"cached_input_tokens":20992,"cache_write_input_tokens":0,"output_tokens":248,"reasoning_output_tokens":27,"total_tokens":22328},"total_token_usage":{"input_tokens":22080,"cached_input_tokens":20992,"cache_write_input_tokens":0,"output_tokens":248}}}}
`
	if err := os.WriteFile(rolloutPath, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	titles := map[string]string{"sess-codex-1": "测试 Codex 中文标题"}
	sid, title, recs, err := ParseRollout(rolloutPath, pricing.DefaultRules(), titles)
	if err != nil {
		t.Fatalf("ParseRollout failed: %v", err)
	}
	if sid != "sess-codex-1" || title != "测试 Codex 中文标题" {
		t.Fatalf("unexpected meta: sid=%q title=%q", sid, title)
	}
	if len(recs) != 1 {
		t.Fatalf("expected 1 deduplicated record, got %d", len(recs))
	}
	r := recs[0]
	if r.SourceLabel != "Codex Desktop" {
		t.Fatalf("expected Codex Desktop, got %q", r.SourceLabel)
	}
	if r.InputTokens != 1088 || r.CacheRead != 20992 || r.OutputTokens != 248 {
		t.Fatalf("unexpected token math: in=%d cacheRead=%d out=%d", r.InputTokens, r.CacheRead, r.OutputTokens)
	}
	if r.CacheHitRate < 95.0 || r.CacheHitRate > 95.1 {
		t.Fatalf("unexpected hit rate: %.2f", r.CacheHitRate)
	}
	if r.ReasoningEffort != "high" || r.CostUSD <= 0 {
		t.Fatalf("unexpected effort=%q cost=%f", r.ReasoningEffort, r.CostUSD)
	}
}

func TestLoadSessionTitles(t *testing.T) {
	tmp := t.TempDir()
	idx := `{"id":"s1","thread_name":"旧标题"}
{"id":"s1","thread_name":"新中文标题"}
{"id":"s2","thread_name":"第二个会话"}
`
	if err := os.WriteFile(filepath.Join(tmp, "session_index.jsonl"), []byte(idx), 0o644); err != nil {
		t.Fatal(err)
	}
	titles := LoadSessionTitles(tmp)
	if titles["s1"] != "新中文标题" || titles["s2"] != "第二个会话" {
		t.Fatalf("unexpected titles: %+v", titles)
	}
}
