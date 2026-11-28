package parser

import "strings"

// knownEfforts 定义常见模型名末尾的推理强度后缀。
var knownEfforts = []string{
	"xhigh",
	"high",
	"medium",
	"med",
	"low",
	"minimal",
	"none",
}

// SplitModelAndEffort 将原始模型 ID 拆分为基础模型名与推理强度。
// 例如："gemini-4-neon-high" -> ("gemini-4-neon", "high")。
// 若无匹配后缀，则返回原模型名和空字符串。
func SplitModelAndEffort(rawModel string) (baseModel string, effort string) {
	trimmed := strings.TrimSpace(rawModel)
	if trimmed == "" {
		return "", ""
	}
	lower := strings.ToLower(trimmed)
	for _, suffix := range knownEfforts {
		tag := "-" + suffix
		if strings.HasSuffix(lower, tag) && len(trimmed) > len(tag) {
			return trimmed[:len(trimmed)-len(tag)], suffix
		}
	}
	return trimmed, ""
}
