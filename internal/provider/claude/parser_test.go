package claude

import (
	"os"
	"path/filepath"
	"testing"

	"TokenPulse/internal/pricing"
)

func TestParseClaudeStreamingDedupAndSubagent(t *testing.T) {
	tmp := t.TempDir()
	projDir := filepath.Join(tmp, "proj-a")
	subDir := filepath.Join(projDir, "sess-main-1", "subagents")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}

	mainFile := filepath.Join(projDir, "sess-main-1.jsonl")
	// 相同 message.id + requestId 出现两次流式分片（output 10 -> 250），应只保留最后一次 250
	mainContent := `{"type":"summary","summary":"自动摘要标题","timestamp":"2026-11-20T10:00:00Z"}
{"type":"custom-title","customTitle":"重构支付模块","timestamp":"2026-11-20T10:00:01Z"}
{"type":"assistant","sessionId":"sess-main-1","requestId":"req-1","timestamp":"2026-11-20T10:00:05Z","message":{"id":"msg-1","model":"claude-sonnet-5.5","usage":{"input_tokens":500,"cache_creation_input_tokens":1500,"cache_read_input_tokens":8000,"output_tokens":10},"content":[{"type":"thinking"},{"type":"tool_use","name":"Bash"}]}}
{"type":"assistant","sessionId":"sess-main-1","requestId":"req-1","timestamp":"2026-11-20T10:00:08Z","message":{"id":"msg-1","model":"claude-sonnet-5.5","usage":{"input_tokens":500,"cache_creation_input_tokens":1500,"cache_read_input_tokens":8000,"output_tokens":250},"content":[{"type":"thinking"},{"type":"tool_use","name":"Bash"}]}}
`
	if err := os.WriteFile(mainFile, []byte(mainContent), 0o644); err != nil {
		t.Fatal(err)
	}

	subFile := filepath.Join(subDir, "agent-abc.jsonl")
	subContent := `{"type":"assistant","sessionId":"sess-main-1","requestId":"req-2","isSidechain":true,"timestamp":"2026-11-20T10:01:00Z","message":{"id":"msg-2","model":"claude-haiku-5.5","usage":{"input_tokens":200,"cache_creation_input_tokens":0,"cache_read_input_tokens":800,"output_tokens":100}}}
`
	if err := os.WriteFile(subFile, []byte(subContent), 0o644); err != nil {
		t.Fatal(err)
	}

	// 验证非正式副本及非会话目录将被忽略
	ignoredFiles := []string{
		filepath.Join(projDir, "sess-main-1.orphaned-2026-11-20-1.jsonl"),
		filepath.Join(projDir, "sess-main-1.jsonl.superseded-1234.jsonl"),
		filepath.Join(projDir, "memory", "notes.jsonl"),
		filepath.Join(projDir, "sess-main-1", "tool-results", "dump.jsonl"),
	}
	for _, p := range ignoredFiles {
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(subContent), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	discovered, err := DiscoverTranscripts(tmp)
	if err != nil {
		t.Fatalf("DiscoverTranscripts failed: %v", err)
	}
	if len(discovered) != 2 {
		t.Fatalf("expected 2 files, got %d", len(discovered))
	}

	for _, tf := range discovered {
		rootID, title, recs, parseErr := ParseTranscript(tf, pricing.DefaultRules())
		if parseErr != nil {
			t.Fatalf("ParseTranscript failed: %v", parseErr)
		}
		if rootID != "sess-main-1" {
			t.Fatalf("expected rootID sess-main-1, got %q", rootID)
		}
		if !tf.IsSubagent {
			if title != "重构支付模块" {
				t.Fatalf("expected custom title, got %q", title)
			}
			if len(recs) != 1 || recs[0].OutputTokens != 250 || recs[0].CacheHitRate != 80.0 {
				t.Fatalf("unexpected main record: %+v", recs)
			}
			if !recs[0].HasThinking || len(recs[0].ToolNames) != 1 || recs[0].ToolNames[0] != "Bash" {
				t.Fatalf("unexpected tool/thinking metadata: %+v", recs[0])
			}
			if recs[0].RequestID != "req-1" {
				t.Fatalf("expected RequestID req-1, got %q", recs[0].RequestID)
			}
			// 两条流式分片 10:00:05Z -> 10:00:08Z = 3s 近似耗时，250 / 3 ≈ 83.33 tok/s
			if recs[0].DurationSeconds == nil || !recs[0].DurationApprox || *recs[0].DurationSeconds < 2.9 || *recs[0].DurationSeconds > 3.1 {
				t.Fatalf("expected approx duration ~3s, got dur=%v approx=%v", recs[0].DurationSeconds, recs[0].DurationApprox)
			}
			if recs[0].TokensPerSec == nil || *recs[0].TokensPerSec < 80 || *recs[0].TokensPerSec > 85 {
				t.Fatalf("expected approx speed ~83.3 tok/s, got %v", recs[0].TokensPerSec)
			}
		} else {
			if len(recs) != 1 || recs[0].SubagentSessionID != "agent-abc" || recs[0].SessionID != "sess-main-1" {
				t.Fatalf("unexpected subagent record: %+v", recs)
			}
		}
	}
}
