package pricing

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"TokenPulse/internal/model"
)

// DefaultPricingRules 提供可由用户随时覆盖的公开参考单价表（USD / 1M tokens）。
// 说明：不同账号形态（如订阅制）并无按次账单，此处仅作为等效 API 价值估算参考。
func DefaultPricingRules() []model.PricingRule {
	return []model.PricingRule{
		{
			ModelPattern:         "gemini-4-neon",
			DisplayName:          "Gemini 4 Neon",
			Provider:             "Gemini",
			InputPerMillion:      2.00,
			OutputPerMillion:     12.00,
			CacheReadPerMillion:  0.20,
			CacheWritePerMillion: 0.00,
			Note:                 "可自定义参考单价",
		},
		{
			ModelPattern:         "gemini-4-carbon",
			DisplayName:          "Gemini 4 Carbon",
			Provider:             "Gemini",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.125,
			CacheWritePerMillion: 0.00,
			Note:                 "可自定义参考单价",
		},
		{
			ModelPattern:         "gemini-2.5-pro",
			DisplayName:          "Gemini 2.5 Pro",
			Provider:             "Gemini",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.3125,
			CacheWritePerMillion: 0.00,
			Note:                 "公开标准档参考价",
		},
		{
			ModelPattern:         "gemini-2.5-flash",
			DisplayName:          "Gemini 2.5 Flash",
			Provider:             "Gemini",
			InputPerMillion:      0.30,
			OutputPerMillion:     2.50,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "公开标准档参考价",
		},
		{
			ModelPattern:         "gemini",
			DisplayName:          "Gemini 通用兜底",
			Provider:             "Gemini",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.20,
			CacheWritePerMillion: 0.00,
			Note:                 "未单独配置时的 Gemini 兜底单价",
		},
		{
			ModelPattern:         "claude-sonnet",
			DisplayName:          "Claude Sonnet 系列",
			Provider:             "Claude",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.30,
			CacheWritePerMillion: 3.75,
			Note:                 "预留给 Claude Code 扩展",
		},
		{
			ModelPattern:         "claude-opus",
			DisplayName:          "Claude Opus 系列",
			Provider:             "Claude",
			InputPerMillion:      15.00,
			OutputPerMillion:     75.00,
			CacheReadPerMillion:  1.50,
			CacheWritePerMillion: 18.75,
			Note:                 "预留给 Claude Code 扩展",
		},
		{
			ModelPattern:         "gpt-5",
			DisplayName:          "GPT-5 / Codex 系列",
			Provider:             "OpenAI",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.125,
			CacheWritePerMillion: 0.00,
			Note:                 "预留给 Codex CLI 扩展",
		},
	}
}

// DefaultAntigravityBrainDir 返回默认 Antigravity 会话日志根目录。
func DefaultAntigravityBrainDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".gemini", "antigravity", "brain")
}

// ConfigFilePath 返回 TokenPulse 自身配置文件路径（独立目录，不触碰任何 AI 工具目录）。
func ConfigFilePath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "tokenpulse_config.json"
	}
	return filepath.Join(home, ".tokenpulse", "config.json")
}

// LoadOrDefaultConfig 读取本地持久化配置；不存在时返回默认配置。
func LoadOrDefaultConfig() model.AppConfig {
	cfg := model.AppConfig{
		AntigravityBrainDir: DefaultAntigravityBrainDir(),
		WatchEnabled:        true,
		Theme:               "light",
		PricingRules:        DefaultPricingRules(),
		DailyBudgetUSD:      5.0,
	}

	raw, err := os.ReadFile(ConfigFilePath())
	if err != nil {
		return cfg
	}

	var loaded model.AppConfig
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return cfg
	}
	if strings.TrimSpace(loaded.AntigravityBrainDir) != "" {
		cfg.AntigravityBrainDir = loaded.AntigravityBrainDir
	}
	if loaded.Theme == "light" || loaded.Theme == "dark" {
		cfg.Theme = loaded.Theme
	}
	cfg.WatchEnabled = loaded.WatchEnabled
	if len(loaded.PricingRules) > 0 {
		cfg.PricingRules = loaded.PricingRules
	}
	if loaded.DailyBudgetUSD > 0 {
		cfg.DailyBudgetUSD = loaded.DailyBudgetUSD
	}
	return cfg
}

// SaveConfig 将用户配置原子写入本地 ~/.tokenpulse/config.json。
func SaveConfig(cfg model.AppConfig) error {
	path := ConfigFilePath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// MatchRule 按最长前缀匹配模型对应的定价规则，保证具体模型优先于泛化兜底规则。
func MatchRule(modelName string, rules []model.PricingRule) (model.PricingRule, bool) {
	lowerModel := strings.ToLower(strings.TrimSpace(modelName))
	if lowerModel == "" || len(rules) == 0 {
		return model.PricingRule{}, false
	}

	sorted := make([]model.PricingRule, len(rules))
	copy(sorted, rules)
	sort.SliceStable(sorted, func(i, j int) bool {
		return len(sorted[i].ModelPattern) > len(sorted[j].ModelPattern)
	})

	for _, rule := range sorted {
		pat := strings.ToLower(strings.TrimSpace(rule.ModelPattern))
		if pat == "" {
			continue
		}
		if strings.HasPrefix(lowerModel, pat) || strings.Contains(lowerModel, pat) {
			return rule, true
		}
	}
	return model.PricingRule{}, false
}

// EstimateCost 计算单次请求的参考成本与缓存命中节省的参考成本（USD）。
func EstimateCost(modelName string, inputTokens, outputTokens, cacheRead, cacheWrite int64, rules []model.PricingRule) (costUSD float64, savedUSD float64) {
	rule, ok := MatchRule(modelName, rules)
	if !ok {
		return 0, 0
	}
	const million = 1_000_000.0
	inputCost := float64(inputTokens) / million * rule.InputPerMillion
	outputCost := float64(outputTokens) / million * rule.OutputPerMillion
	cacheReadCost := float64(cacheRead) / million * rule.CacheReadPerMillion
	cacheWriteCost := float64(cacheWrite) / million * rule.CacheWritePerMillion

	costUSD = inputCost + outputCost + cacheReadCost + cacheWriteCost

	// 若没有命中缓存，cacheRead 这部分原本需按普通新增输入单价计费
	if cacheRead > 0 && rule.InputPerMillion > rule.CacheReadPerMillion {
		savedUSD = float64(cacheRead) / million * (rule.InputPerMillion - rule.CacheReadPerMillion)
	}
	return costUSD, savedUSD
}
