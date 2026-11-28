package pricing

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"TokenPulse/internal/model"
)

// CurrentPricingVersion 用于在官方公开定价更新时平滑刷新未自定义的旧默认单价表。
const CurrentPricingVersion = 2

// DefaultPricingRules 提供对照公开 API 定价校准的参考单价表（USD / 1M tokens）。
// 来源依据：Google AI Gemini Developer API 公开定价（ai.google.dev / blog.google），
// 以及 Anthropic / OpenAI 公开标准单价；用户可随时在定价页自定义覆盖。
func DefaultPricingRules() []model.PricingRule {
	return []model.PricingRule{
		{
			ModelPattern:         "gemini-4-neon",
			DisplayName:          "Gemini 4 Neon",
			Provider:             "Gemini",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.15,
			CacheWritePerMillion: 0.00,
			Note:                 "公开 API 单价（隐式缓存 95% 折扣）",
		},
		{
			ModelPattern:         "gemini-4-carbon",
			DisplayName:          "Gemini 4 Carbon",
			Provider:             "Gemini",
			InputPerMillion:      2.00,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.10,
			CacheWritePerMillion: 0.00,
			Note:                 "公开 API 尝鲜档单价（标准档为 $4/$20/$0.20）",
		},
		{
			ModelPattern:         "gemini-4-hydrogen",
			DisplayName:          "Gemini 4 Hydrogen",
			Provider:             "Gemini",
			InputPerMillion:      1.50,
			OutputPerMillion:     7.50,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "公开 API 单价（缓存按 95% 折扣参考）",
		},
		{
			ModelPattern:         "gemini-2.5-pro",
			DisplayName:          "Gemini 2.5 Pro",
			Provider:             "Gemini",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.3125,
			CacheWritePerMillion: 0.00,
			Note:                 "公开标准档（<=200k 上下文）",
		},
		{
			ModelPattern:         "gemini-2.5-flash",
			DisplayName:          "Gemini 2.5 Flash",
			Provider:             "Gemini",
			InputPerMillion:      0.30,
			OutputPerMillion:     2.50,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "公开标准档",
		},
		{
			ModelPattern:         "gemini",
			DisplayName:          "Gemini 通用兜底",
			Provider:             "Gemini",
			InputPerMillion:      1.50,
			OutputPerMillion:     7.50,
			CacheReadPerMillion:  0.15,
			CacheWritePerMillion: 0.00,
			Note:                 "未单独配置时的兜底参考单价",
		},
		{
			ModelPattern:         "claude-sonnet",
			DisplayName:          "Claude Sonnet 系列",
			Provider:             "Claude",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.30,
			CacheWritePerMillion: 3.75,
			Note:                 "Anthropic 公开参考单价",
		},
		{
			ModelPattern:         "claude-opus",
			DisplayName:          "Claude Opus 系列",
			Provider:             "Claude",
			InputPerMillion:      15.00,
			OutputPerMillion:     75.00,
			CacheReadPerMillion:  1.50,
			CacheWritePerMillion: 18.75,
			Note:                 "Anthropic 公开参考单价",
		},
		{
			ModelPattern:         "gpt-5",
			DisplayName:          "GPT-5 / Codex 系列",
			Provider:             "OpenAI",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.125,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 公开参考单价",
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

// ConfigFilePath 返回 TokenPulse 自身配置文件路径。
func ConfigFilePath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "tokenpulse_config.json"
	}
	return filepath.Join(home, ".tokenpulse", "config.json")
}

// LoadOrDefaultConfig 读取本地持久化配置；不存在时返回默认配置（开机自启默认关闭，关闭最小化到托盘默认开启）。
func LoadOrDefaultConfig() model.AppConfig {
	cfg := model.AppConfig{
		AntigravityBrainDir: DefaultAntigravityBrainDir(),
		WatchEnabled:        true,
		Theme:               "light",
		PricingRules:        DefaultPricingRules(),
		PricingVersion:      CurrentPricingVersion,
		DailyBudgetUSD:      5.0,
		CloseToTray:         true,
		AutoStart:           false,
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

	// 若历史配置文件来自旧版默认定价（PricingVersion < CurrentPricingVersion），自动升级到最新官方校准单价
	if loaded.PricingVersion >= CurrentPricingVersion && len(loaded.PricingRules) > 0 {
		cfg.PricingRules = loaded.PricingRules
		cfg.PricingVersion = loaded.PricingVersion
	} else {
		cfg.PricingRules = DefaultPricingRules()
		cfg.PricingVersion = CurrentPricingVersion
	}

	if loaded.DailyBudgetUSD > 0 {
		cfg.DailyBudgetUSD = loaded.DailyBudgetUSD
	}

	// 检测 JSON 中是否显式包含 closeToTray 字段；旧配置未含此字段时默认开启最小化到托盘
	var rawMap map[string]json.RawMessage
	if json.Unmarshal(raw, &rawMap) == nil {
		if _, hasClose := rawMap["closeToTray"]; hasClose {
			cfg.CloseToTray = loaded.CloseToTray
		}
		if _, hasAuto := rawMap["autoStart"]; hasAuto {
			cfg.AutoStart = loaded.AutoStart
		}
	}
	return cfg
}

// SaveConfig 将用户配置原子写入本地 ~/.tokenpulse/config.json。
func SaveConfig(cfg model.AppConfig) error {
	if cfg.PricingVersion < CurrentPricingVersion {
		cfg.PricingVersion = CurrentPricingVersion
	}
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

// EstimateCost 按行业标准按量公式计算单次请求参考成本与缓存命中节省的费用（USD）。
// 公式：
//   cost = (inputTokens*Pin + outputTokens*Pout + cacheRead*PcacheRead + cacheWrite*PcacheWrite) / 1,000,000
//   saved = cacheRead * (Pin - PcacheRead) / 1,000,000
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

	if cacheRead > 0 && rule.InputPerMillion > rule.CacheReadPerMillion {
		savedUSD = float64(cacheRead) / million * (rule.InputPerMillion - rule.CacheReadPerMillion)
	}
	return costUSD, savedUSD
}
