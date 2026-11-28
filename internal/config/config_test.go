package config

import (
	"path/filepath"
	"testing"
)

func TestDefaultPathsHonorOfficialEnvVars(t *testing.T) {
	t.Setenv("CODEX_HOME", `C:\custom\codex_home`)
	if got := DefaultCodexHomeDir(); got != `C:\custom\codex_home` {
		t.Fatalf("expected CODEX_HOME override, got %q", got)
	}

	t.Setenv("CLAUDE_CONFIG_DIR", `C:\custom\claude_cfg`)
	wantClaude := filepath.Join(`C:\custom\claude_cfg`, "projects")
	if got := DefaultClaudeProjectsDir(); got != wantClaude {
		t.Fatalf("expected %q, got %q", wantClaude, got)
	}

	t.Setenv("CLAUDE_CONFIG_DIR", "")
	gotDefault := DefaultClaudeProjectsDir()
	if filepath.Base(gotDefault) != "projects" || filepath.Base(filepath.Dir(gotDefault)) != ".claude" {
		t.Fatalf("expected default ~/.claude/projects, got %q", gotDefault)
	}
}
