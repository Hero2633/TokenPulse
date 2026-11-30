package otel

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"TokenPulse/internal/domain"
)

const (
	codexManagedStart = "# >>> TokenPulse OTel Managed Start >>>"
	codexManagedEnd   = "# <<< TokenPulse OTel Managed End <<<"
)

var claudeManagedEnvKeys = []string{
	"CLAUDE_CODE_ENABLE_TELEMETRY",
	"CLAUDE_CODE_ENHANCED_TELEMETRY_BETA",
	"OTEL_LOGS_EXPORTER",
	"OTEL_TRACES_EXPORTER",
	"OTEL_EXPORTER_OTLP_PROTOCOL",
	"OTEL_EXPORTER_OTLP_ENDPOINT",
	"OTEL_LOGS_EXPORT_INTERVAL",
	"OTEL_TRACES_EXPORT_INTERVAL",
}

// SyncAllAgentConfigs 根据当前配置自动同步（开启时写入、关闭时清理）Codex 与 Claude Code 的本地 OTel 配置。
// 遵循安全幂等原则：
//   - 仅当目标客户端配置目录已存在时才操作（未安装则跳过，不凭空建目录）；
//   - 首次修改前自动保留一次性原始备份 *.tokenpulse.bak；
//   - 检测到用户已有非本机自定义 OTel Collector 配置时严格跳过，绝不覆盖。
func SyncAllAgentConfigs(cfg domain.AppConfig) []domain.OtelAgentSyncState {
	port := cfg.OtelPort
	if port < 1024 || port > 65535 {
		port = 43180
	}
	return []domain.OtelAgentSyncState{
		SyncCodexConfig(cfg.CodexHomeDir, cfg.OtelEnabled, port),
		SyncClaudeConfig(cfg.ClaudeProjectsDir, cfg.OtelEnabled, port),
	}
}

// SyncCodexConfig 自动同步 ~/.codex/config.toml 的 [otel] 托管块。
func SyncCodexConfig(codexHomeDir string, enabled bool, port int) domain.OtelAgentSyncState {
	state := domain.OtelAgentSyncState{
		Agent: "Codex",
	}
	dir := strings.TrimSpace(codexHomeDir)
	if dir == "" {
		state.Status = "not_installed"
		state.Message = "未配置 Codex 目录，跳过自动配置"
		return state
	}
	cfgPath := filepath.Join(dir, "config.toml")
	state.ConfigPath = cfgPath

	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		state.Status = "not_installed"
		state.Message = "未检测到 Codex 本地目录"
		return state
	}

	rawBytes, readErr := os.ReadFile(cfgPath)
	fileExists := readErr == nil
	if readErr != nil && !os.IsNotExist(readErr) {
		state.Status = "error"
		state.Message = fmt.Sprintf("读取 config.toml 失败：%v", readErr)
		return state
	}

	content := string(rawBytes)
	lineSep := "\n"
	if strings.Contains(content, "\r\n") {
		lineSep = "\r\n"
	}

	startIdx := strings.Index(content, codexManagedStart)
	endIdx := strings.Index(content, codexManagedEnd)
	hasManaged := startIdx >= 0 && endIdx > startIdx

	if !enabled {
		if hasManaged {
			cleaned := removeManagedBlock(content, startIdx, endIdx+len(codexManagedEnd), lineSep)
			if err := atomicWriteFile(cfgPath, []byte(cleaned)); err != nil {
				state.Status = "error"
				state.Message = fmt.Sprintf("清理 config.toml 托管块失败：%v", err)
				return state
			}
			state.Status = "disabled"
			state.Message = "已停用并清理 TokenPulse OTel 托管配置"
			return state
		}
		state.Status = "disabled"
		state.Message = "已停用本地 OTel 采集"
		return state
	}

	block := buildCodexManagedBlock(port, lineSep)
	var updated string

	if hasManaged {
		updated = content[:startIdx] + block + content[endIdx+len(codexManagedEnd):]
	} else {
		// 检查是否已存在用户手动配置的非托管 [otel] 节
		if hasExistingCodexOtelSection(content) {
			state.Status = "skipped_custom"
			state.Message = "检测到已有自定义 [otel] 配置，已保留原配置未覆盖"
			return state
		}
		trimmedRight := strings.TrimRight(content, "\r\n")
		if trimmedRight == "" {
			updated = block + lineSep
		} else {
			updated = trimmedRight + lineSep + lineSep + block + lineSep
		}
	}

	if updated != content {
		if fileExists {
			ensureOneTimeBackup(cfgPath, rawBytes)
		}
		if err := atomicWriteFile(cfgPath, []byte(updated)); err != nil {
			state.Status = "error"
			state.Message = fmt.Sprintf("写入 config.toml 失败：%v", err)
			return state
		}
	}

	state.Status = "configured"
	state.Message = fmt.Sprintf("已自动配置 OTLP/HTTP (127.0.0.1:%d)，新会话生效", port)
	return state
}

func buildCodexManagedBlock(port int, sep string) string {
	lines := []string{
		codexManagedStart,
		"[otel]",
		`environment = "local"`,
		"log_user_prompt = false",
		fmt.Sprintf(`exporter = { otlp-http = { endpoint = "http://127.0.0.1:%d/v1/logs", protocol = "json" } }`, port),
		codexManagedEnd,
	}
	return strings.Join(lines, sep)
}

func hasExistingCodexOtelSection(content string) bool {
	for _, line := range strings.Split(content, "\n") {
		trimmed := strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		if trimmed == "[otel]" || strings.HasPrefix(trimmed, "[otel.") {
			return true
		}
	}
	return false
}

func removeManagedBlock(content string, startIdx, endIdx int, sep string) string {
	before := strings.TrimRight(content[:startIdx], "\r\n")
	after := strings.TrimLeft(content[endIdx:], "\r\n")
	switch {
	case before == "" && after == "":
		return ""
	case before == "":
		return after
	case after == "":
		return before + sep
	default:
		return before + sep + sep + after
	}
}

// SyncClaudeConfig 自动同步 ~/.claude/settings.json（或 $CLAUDE_CONFIG_DIR/settings.json）中的 env OTel 键。
func SyncClaudeConfig(claudeProjectsDir string, enabled bool, port int) domain.OtelAgentSyncState {
	state := domain.OtelAgentSyncState{
		Agent: "Claude Code",
	}
	projDir := strings.TrimSpace(claudeProjectsDir)
	if projDir == "" {
		state.Status = "not_installed"
		state.Message = "未配置 Claude Code 目录，跳过自动配置"
		return state
	}

	claudeDir := resolveClaudeConfigDir(projDir)
	cfgPath := filepath.Join(claudeDir, "settings.json")
	state.ConfigPath = cfgPath

	dirInfo, dirErr := os.Stat(claudeDir)
	if dirErr != nil || !dirInfo.IsDir() {
		state.Status = "not_installed"
		state.Message = "未检测到 Claude Code 本地目录"
		return state
	}

	rawBytes, readErr := os.ReadFile(cfgPath)
	fileExists := readErr == nil
	if readErr != nil && !os.IsNotExist(readErr) {
		state.Status = "error"
		state.Message = fmt.Sprintf("读取 settings.json 失败：%v", readErr)
		return state
	}

	root := make(map[string]any)
	if fileExists && len(bytes.TrimSpace(rawBytes)) > 0 {
		if err := json.Unmarshal(rawBytes, &root); err != nil {
			state.Status = "error"
			state.Message = fmt.Sprintf("settings.json 格式异常，已跳过避免损坏：%v", err)
			return state
		}
	}

	var envMap map[string]any
	if existingEnv, ok := root["env"]; ok && existingEnv != nil {
		if m, ok := existingEnv.(map[string]any); ok {
			envMap = m
		} else {
			state.Status = "error"
			state.Message = "settings.json 中 env 字段非对象类型，已跳过"
			return state
		}
	}

	existingEndpoint := ""
	if envMap != nil {
		if v, ok := envMap["OTEL_EXPORTER_OTLP_ENDPOINT"].(string); ok {
			existingEndpoint = strings.TrimSpace(v)
		}
	}

	if !enabled {
		if envMap != nil && isLoopbackEndpoint(existingEndpoint) {
			changed := false
			for _, k := range claudeManagedEnvKeys {
				if _, exists := envMap[k]; exists {
					delete(envMap, k)
					changed = true
				}
			}
			if len(envMap) == 0 {
				delete(root, "env")
			}
			if changed {
				data, err := json.MarshalIndent(root, "", "  ")
				if err != nil {
					state.Status = "error"
					state.Message = fmt.Sprintf("序列化 settings.json 失败：%v", err)
					return state
				}
				data = append(data, '\n')
				if err := atomicWriteFile(cfgPath, data); err != nil {
					state.Status = "error"
					state.Message = fmt.Sprintf("清理 settings.json 失败：%v", err)
					return state
				}
			}
			state.Status = "disabled"
			state.Message = "已停用并清理 TokenPulse OTel 环境变量"
			return state
		}
		state.Status = "disabled"
		state.Message = "已停用本地 OTel 采集"
		return state
	}

	// 若用户已配置非本机回环的远端 OTel Collector，绝不覆盖
	if existingEndpoint != "" && !isLoopbackEndpoint(existingEndpoint) {
		state.Status = "skipped_custom"
		state.Message = fmt.Sprintf("检测到已有自定义 OTLP 端点 (%s)，已保留原配置", existingEndpoint)
		return state
	}

	if envMap == nil {
		envMap = make(map[string]any)
		root["env"] = envMap
	}

	targetEndpoint := fmt.Sprintf("http://127.0.0.1:%d", port)
	desired := map[string]string{
		"CLAUDE_CODE_ENABLE_TELEMETRY":        "1",
		"CLAUDE_CODE_ENHANCED_TELEMETRY_BETA": "1",
		"OTEL_LOGS_EXPORTER":                  "otlp",
		"OTEL_TRACES_EXPORTER":                "otlp",
		"OTEL_EXPORTER_OTLP_PROTOCOL":         "http/json",
		"OTEL_EXPORTER_OTLP_ENDPOINT":         targetEndpoint,
		"OTEL_LOGS_EXPORT_INTERVAL":           "5000",
		"OTEL_TRACES_EXPORT_INTERVAL":         "5000",
	}

	changed := false
	for k, v := range desired {
		if cur, ok := envMap[k].(string); !ok || cur != v {
			envMap[k] = v
			changed = true
		}
	}

	if changed || !fileExists {
		if fileExists {
			ensureOneTimeBackup(cfgPath, rawBytes)
		}
		data, err := json.MarshalIndent(root, "", "  ")
		if err != nil {
			state.Status = "error"
			state.Message = fmt.Sprintf("序列化 settings.json 失败：%v", err)
			return state
		}
		data = append(data, '\n')
		if err := atomicWriteFile(cfgPath, data); err != nil {
			state.Status = "error"
			state.Message = fmt.Sprintf("写入 settings.json 失败：%v", err)
			return state
		}
	}

	state.Status = "configured"
	state.Message = fmt.Sprintf("已自动配置 OTLP/HTTP (127.0.0.1:%d)，新会话生效", port)
	return state
}

func resolveClaudeConfigDir(projectsDir string) string {
	clean := filepath.Clean(projectsDir)
	if strings.EqualFold(filepath.Base(clean), "projects") {
		return filepath.Dir(clean)
	}
	return clean
}

func isLoopbackEndpoint(ep string) bool {
	lower := strings.ToLower(strings.TrimSpace(ep))
	return strings.HasPrefix(lower, "http://127.0.0.1:") ||
		strings.HasPrefix(lower, "http://localhost:") ||
		strings.HasPrefix(lower, "https://127.0.0.1:") ||
		strings.HasPrefix(lower, "https://localhost:")
}

func ensureOneTimeBackup(path string, orig []byte) {
	bakPath := path + ".tokenpulse.bak"
	if _, err := os.Stat(bakPath); err == nil {
		return
	}
	_ = os.WriteFile(bakPath, orig, 0o600)
}

func atomicWriteFile(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tokenpulse.tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
