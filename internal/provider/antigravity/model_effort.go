package antigravity

import "strings"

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
