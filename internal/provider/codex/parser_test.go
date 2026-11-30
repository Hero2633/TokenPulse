package codex

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/klauspost/compress/zstd"

	"TokenPulse/internal/pricing"
)

func TestParseRolloutAndTokenMath(t *testing.T) {
	tmp := t.TempDir()
	rolloutPath := filepath.Join(tmp, "rollout-test.jsonl")

	// 第一条 token_count: input=22080, cached=20992 -> 非缓存新输入应为 1088, 命中率 = 20992/22080 = 95.07%
	// 第二条 total_token_usage 与第一条完全一致 -> 必须被去重跳过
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
	res, err := ParseRollout(rolloutPath, pricing.DefaultRules(), titles)
	if err != nil {
		t.Fatalf("ParseRollout failed: %v", err)
	}
	if res.SessionID != "sess-codex-1" || res.SessionTitle != "测试 Codex 中文标题" {
		t.Fatalf("unexpected meta: sid=%q title=%q", res.SessionID, res.SessionTitle)
	}
	if len(res.Records) != 1 {
		t.Fatalf("expected 1 deduplicated record, got %d", len(res.Records))
	}
	r := res.Records[0]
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
	if r.RawInputTokens != 22080 {
		t.Fatalf("expected RawInputTokens=22080, got %d", r.RawInputTokens)
	}
	// turn_context (08:30:05Z) -> token_count (08:30:20Z) = 15s 估算耗时，248 / 15 ≈ 16.53 tok/s
	if r.DurationSeconds == nil || !r.DurationApprox || *r.DurationSeconds < 14.9 || *r.DurationSeconds > 15.1 {
		t.Fatalf("expected approx duration ~15s, got dur=%v approx=%v", r.DurationSeconds, r.DurationApprox)
	}
	if r.TokensPerSec == nil || *r.TokensPerSec < 16.0 || *r.TokensPerSec > 17.0 {
		t.Fatalf("expected approx speed ~16.5 tok/s, got %v", r.TokensPerSec)
	}
}

func TestParseZstRolloutAndFallbackTitle(t *testing.T) {
	tmp := t.TempDir()
	sessDir := filepath.Join(tmp, "sessions", "2026", "09", "01")
	if err := os.MkdirAll(sessDir, 0o755); err != nil {
		t.Fatal(err)
	}
	zstPath := filepath.Join(sessDir, "rollout-2026-09-01-sess-zst.jsonl.zst")

	jsonl := `{"timestamp":"2026-09-01T10:00:00Z","type":"session_meta","payload":{"id":"sess-zst","originator":"Codex Desktop","source":"vscode"}}
{"timestamp":"2026-09-01T10:00:01Z","type":"response_item","payload":{"role":"user","content":[{"text":"<environment_context>\n  <cwd>C:\\work</cwd>\n</environment_context>"}]}}
{"timestamp":"2026-09-01T10:00:02Z","type":"response_item","payload":{"role":"user","content":[{"text":"# Files mentioned by the user:\n\n## My request:\n修复 CIFS 共享挂载只读错误"}]}}
{"timestamp":"2026-09-01T10:00:05Z","type":"turn_context","payload":{"model":"gpt-5.6-luna","effort":"medium"}}
{"timestamp":"2026-09-01T10:00:10Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":10000,"cached_input_tokens":8000,"output_tokens":200,"total_tokens":10200},"total_token_usage":{"input_tokens":10000,"cached_input_tokens":8000,"output_tokens":200}}}}
`

	f, err := os.Create(zstPath)
	if err != nil {
		t.Fatal(err)
	}
	zw, err := zstd.NewWriter(f)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := zw.Write([]byte(jsonl)); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	// 放置一个非 rollout- 前缀的文件，验证严格按官方前缀过滤
	miscPath := filepath.Join(sessDir, "misc.jsonl")
	if err := os.WriteFile(miscPath, []byte(`{"type":"note"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	files, err := DiscoverRollouts(tmp)
	if err != nil {
		t.Fatalf("DiscoverRollouts failed: %v", err)
	}
	if len(files) != 1 || files[0] != zstPath {
		t.Fatalf("expected [%s], got %v", zstPath, files)
	}

	res, err := ParseRollout(zstPath, pricing.DefaultRules(), map[string]string{})
	if err != nil {
		t.Fatalf("ParseRollout zst failed: %v", err)
	}
	if res.SessionID != "sess-zst" {
		t.Fatalf("unexpected sid: %q", res.SessionID)
	}
	if res.SessionTitle != "修复 CIFS 共享挂载只读错误" {
		t.Fatalf("unexpected fallback title: %q", res.SessionTitle)
	}
	if len(res.Records) != 1 || res.Records[0].InputTokens != 2000 || res.Records[0].CacheRead != 8000 {
		t.Fatalf("unexpected zst records: %+v", res.Records)
	}
}

func TestParseSubagentMeta(t *testing.T) {
	tmp := t.TempDir()
	rolloutPath := filepath.Join(tmp, "rollout-sub.jsonl")
	content := `{"timestamp":"2026-09-01T14:03:17.819Z","type":"session_meta","payload":{"id":"sub-guardian-1","parent_thread_id":"root-thread-1","originator":"Codex Desktop","source":{"subagent":{"other":"guardian"}}}}
{"timestamp":"2026-09-01T14:03:18Z","type":"turn_context","payload":{"model":"gpt-5.6-luna"}}
{"timestamp":"2026-09-01T14:03:20Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":5000,"cached_input_tokens":4000,"output_tokens":120},"total_token_usage":{"input_tokens":5000,"cached_input_tokens":4000,"output_tokens":120}}}}
`
	if err := os.WriteFile(rolloutPath, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	res, err := ParseRollout(rolloutPath, pricing.DefaultRules(), nil)
	if err != nil {
		t.Fatalf("ParseRollout subagent failed: %v", err)
	}
	if res.SessionID != "sub-guardian-1" || res.ParentSessionID != "root-thread-1" {
		t.Fatalf("unexpected subagent meta: %+v", res)
	}
	if res.SessionTitle != "" {
		t.Fatalf("expected empty fallback title for subagent, got %q", res.SessionTitle)
	}
	if len(res.Records) != 1 || res.Records[0].SourceLabel != "Codex Desktop (子任务)" {
		t.Fatalf("unexpected subagent records: %+v", res.Records)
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
