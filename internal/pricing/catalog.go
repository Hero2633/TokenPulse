package pricing

import (
	"sort"
	"strings"

	"TokenPulse/internal/domain"
)

// CurrentPricingVersion 每次官方定价目录扩充校准后递增，便于平滑升级旧默认配置。
const CurrentPricingVersion = 4

// DefaultRules 预置主流 AI 模型官网公开 API 定价表（单位：USD / 1M tokens）。
// 规则匹配采用“最长前缀优先”，确保更具体的型号（如 gpt-4.1-mini）优先于泛化前缀（gpt-4.1）。
func DefaultRules() []domain.PricingRule {
	return []domain.PricingRule{
		// ==================== Google Gemini ====================
		{
			ModelPattern:         "gemini-4-neon",
			DisplayName:          "Gemini 4 Neon",
			Provider:             "Gemini",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.15,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方公开单价（隐式缓存 95% 折扣）",
		},
		{
			ModelPattern:         "gemini-4-carbon",
			DisplayName:          "Gemini 4 Carbon",
			Provider:             "Gemini",
			InputPerMillion:      2.00,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.10,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 尝鲜档单价（标准档 $4/$20/$0.20）",
		},
		{
			ModelPattern:         "gemini-4-hydrogen",
			DisplayName:          "Gemini 4 Hydrogen",
			Provider:             "Gemini",
			InputPerMillion:      1.50,
			OutputPerMillion:     7.50,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方公开单价",
		},
		{
			ModelPattern:         "gemini-3.8-flash",
			DisplayName:          "Gemini 3.8 Flash",
			Provider:             "Gemini",
			InputPerMillion:      0.30,
			OutputPerMillion:     2.50,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方公开单价",
		},
		{
			ModelPattern:         "gemini-3.5-flash-lite",
			DisplayName:          "Gemini 3.5 Flash-Lite",
			Provider:             "Gemini",
			InputPerMillion:      0.10,
			OutputPerMillion:     0.40,
			CacheReadPerMillion:  0.03,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方公开单价",
		},
		{
			ModelPattern:         "gemini-3.1-pro",
			DisplayName:          "Gemini 3.1 Pro",
			Provider:             "Gemini",
			InputPerMillion:      2.00,
			OutputPerMillion:     12.00,
			CacheReadPerMillion:  0.20,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方标准档单价",
		},
		{
			ModelPattern:         "gemini-2.5-pro",
			DisplayName:          "Gemini 2.5 Pro",
			Provider:             "Gemini",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.3125,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方标准档（<=200k）",
		},
		{
			ModelPattern:         "gemini-2.5-flash-lite",
			DisplayName:          "Gemini 2.5 Flash-Lite",
			Provider:             "Gemini",
			InputPerMillion:      0.10,
			OutputPerMillion:     0.40,
			CacheReadPerMillion:  0.025,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方标准档",
		},
		{
			ModelPattern:         "gemini-2.5-flash",
			DisplayName:          "Gemini 2.5 Flash",
			Provider:             "Gemini",
			InputPerMillion:      0.30,
			OutputPerMillion:     2.50,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "Google AI 官方标准档",
		},
		{
			ModelPattern:         "gemini",
			DisplayName:          "Gemini 通用兜底",
			Provider:             "Gemini",
			InputPerMillion:      1.50,
			OutputPerMillion:     7.50,
			CacheReadPerMillion:  0.15,
			CacheWritePerMillion: 0.00,
			Note:                 "未单独配置时的 Gemini 兜底参考单价",
		},

		// ==================== Anthropic Claude ====================
		{
			ModelPattern:         "claude-opus-5.5",
			DisplayName:          "Claude Opus 5.5",
			Provider:             "Claude",
			InputPerMillion:      4.00,
			OutputPerMillion:     20.00,
			CacheReadPerMillion:  0.20,
			CacheWritePerMillion: 5.00,
			Note:                 "Anthropic 官方单价（5m 缓存写 1.25x / 读 0.05x）",
		},
		{
			ModelPattern:         "claude-sonnet-5.5",
			DisplayName:          "Claude Sonnet 5.5",
			Provider:             "Claude",
			InputPerMillion:      2.00,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.10,
			CacheWritePerMillion: 2.50,
			Note:                 "Anthropic 官方单价（5m 缓存写 1.25x / 读 0.05x）",
		},
		{
			ModelPattern:         "claude-haiku-5.5",
			DisplayName:          "Claude Haiku 5.5",
			Provider:             "Claude",
			InputPerMillion:      0.10,
			OutputPerMillion:     0.50,
			CacheReadPerMillion:  0.01,
			CacheWritePerMillion: 0.125,
			Note:                 "Anthropic 官方单价（<=100k）",
		},
		{
			ModelPattern:         "claude-fable",
			DisplayName:          "Claude Fable 5.x",
			Provider:             "Claude",
			InputPerMillion:      8.00,
			OutputPerMillion:     40.00,
			CacheReadPerMillion:  0.20,
			CacheWritePerMillion: 10.00,
			Note:                 "Anthropic 官方单价（缓存读 0.025x）",
		},
		{
			ModelPattern:         "claude-opus-4",
			DisplayName:          "Claude Opus 4.x",
			Provider:             "Claude",
			InputPerMillion:      15.00,
			OutputPerMillion:     75.00,
			CacheReadPerMillion:  1.50,
			CacheWritePerMillion: 18.75,
			Note:                 "Anthropic 官方单价（缓存写 1.25x / 读 0.1x）",
		},
		{
			ModelPattern:         "claude-sonnet-4",
			DisplayName:          "Claude Sonnet 4.x",
			Provider:             "Claude",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.30,
			CacheWritePerMillion: 3.75,
			Note:                 "Anthropic 官方单价（缓存写 1.25x / 读 0.1x）",
		},
		{
			ModelPattern:         "claude-haiku-4",
			DisplayName:          "Claude Haiku 4.x",
			Provider:             "Claude",
			InputPerMillion:      0.80,
			OutputPerMillion:     4.00,
			CacheReadPerMillion:  0.08,
			CacheWritePerMillion: 1.00,
			Note:                 "Anthropic 官方单价",
		},
		{
			ModelPattern:         "claude-3-5-sonnet",
			DisplayName:          "Claude 3.5 Sonnet",
			Provider:             "Claude",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.30,
			CacheWritePerMillion: 3.75,
			Note:                 "Anthropic 官方单价",
		},
		{
			ModelPattern:         "claude-opus",
			DisplayName:          "Claude Opus 兜底",
			Provider:             "Claude",
			InputPerMillion:      15.00,
			OutputPerMillion:     75.00,
			CacheReadPerMillion:  1.50,
			CacheWritePerMillion: 18.75,
			Note:                 "Anthropic Opus 系列兜底单价",
		},
		{
			ModelPattern:         "claude-sonnet",
			DisplayName:          "Claude Sonnet 兜底",
			Provider:             "Claude",
			InputPerMillion:      3.00,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.30,
			CacheWritePerMillion: 3.75,
			Note:                 "Anthropic Sonnet 系列兜底单价",
		},
		{
			ModelPattern:         "claude-haiku",
			DisplayName:          "Claude Haiku 兜底",
			Provider:             "Claude",
			InputPerMillion:      0.80,
			OutputPerMillion:     4.00,
			CacheReadPerMillion:  0.08,
			CacheWritePerMillion: 1.00,
			Note:                 "Anthropic Haiku 系列兜底单价",
		},

		// ==================== OpenAI GPT / Codex ====================
		{
			ModelPattern:         "gpt-6-astra",
			DisplayName:          "GPT-6 Astra",
			Provider:             "OpenAI",
			InputPerMillion:      10.00,
			OutputPerMillion:     50.00,
			CacheReadPerMillion:  1.00,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "gpt-6.1-sol",
			DisplayName:          "GPT-6.1 Sol",
			Provider:             "OpenAI",
			InputPerMillion:      2.00,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.10,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方编码均衡档单价",
		},
		{
			ModelPattern:         "gpt-6-luna",
			DisplayName:          "GPT-6 Luna",
			Provider:             "OpenAI",
			InputPerMillion:      0.10,
			OutputPerMillion:     0.50,
			CacheReadPerMillion:  0.01,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方轻量档单价",
		},
		{
			ModelPattern:         "gpt-5.6",
			DisplayName:          "GPT-5.6 系列",
			Provider:             "OpenAI",
			InputPerMillion:      4.00,
			OutputPerMillion:     20.00,
			CacheReadPerMillion:  0.40,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价（匹配 gpt-5.6-sol / gpt-5.6-terra 等）",
		},
		{
			ModelPattern:         "gpt-5.5-pro",
			DisplayName:          "GPT-5.5 Pro",
			Provider:             "OpenAI",
			InputPerMillion:      30.00,
			OutputPerMillion:     180.00,
			CacheReadPerMillion:  3.00,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方高算力推理档",
		},
		{
			ModelPattern:         "gpt-5.5",
			DisplayName:          "GPT-5.5",
			Provider:             "OpenAI",
			InputPerMillion:      5.00,
			OutputPerMillion:     30.00,
			CacheReadPerMillion:  0.50,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "gpt-5.4",
			DisplayName:          "GPT-5.4",
			Provider:             "OpenAI",
			InputPerMillion:      2.50,
			OutputPerMillion:     15.00,
			CacheReadPerMillion:  0.25,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "gpt-5",
			DisplayName:          "GPT-5 / Codex",
			Provider:             "OpenAI",
			InputPerMillion:      1.25,
			OutputPerMillion:     10.00,
			CacheReadPerMillion:  0.125,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方基础单价",
		},
		{
			ModelPattern:         "gpt-4.1-mini",
			DisplayName:          "GPT-4.1 Mini",
			Provider:             "OpenAI",
			InputPerMillion:      0.80,
			OutputPerMillion:     3.20,
			CacheReadPerMillion:  0.20,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "gpt-4.1",
			DisplayName:          "GPT-4.1",
			Provider:             "OpenAI",
			InputPerMillion:      3.00,
			OutputPerMillion:     12.00,
			CacheReadPerMillion:  0.75,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "gpt-4o-mini",
			DisplayName:          "GPT-4o Mini",
			Provider:             "OpenAI",
			InputPerMillion:      0.15,
			OutputPerMillion:     0.60,
			CacheReadPerMillion:  0.075,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "o4-mini",
			DisplayName:          "OpenAI o4-mini",
			Provider:             "OpenAI",
			InputPerMillion:      1.10,
			OutputPerMillion:     4.40,
			CacheReadPerMillion:  0.275,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
		{
			ModelPattern:         "o3",
			DisplayName:          "OpenAI o3",
			Provider:             "OpenAI",
			InputPerMillion:      2.00,
			OutputPerMillion:     8.00,
			CacheReadPerMillion:  0.50,
			CacheWritePerMillion: 0.00,
			Note:                 "OpenAI 官方单价",
		},
	}
}

// MatchRule 按最长前缀匹配模型对应的定价规则，保证具体型号优先于泛化规则。
func MatchRule(modelName string, rules []domain.PricingRule) (domain.PricingRule, bool) {
	lowerModel := strings.ToLower(strings.TrimSpace(modelName))
	if lowerModel == "" || len(rules) == 0 {
		return domain.PricingRule{}, false
	}

	sorted := make([]domain.PricingRule, len(rules))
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
	return domain.PricingRule{}, false
}

// EstimateCost 按行业标准按量公式计算单次请求参考费用与缓存命中节省费用（USD）。
func EstimateCost(modelName string, inputTokens, outputTokens, cacheRead, cacheWrite int64, rules []domain.PricingRule) (costUSD float64, savedUSD float64) {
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
