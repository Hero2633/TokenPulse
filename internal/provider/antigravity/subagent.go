package antigravity

import (
	"bufio"
	"io"
	"os"
	"regexp"
)

// uuidPattern 匹配标准 UUID（v4 等），用于识别主会话 transcript 中引用的子代理 conversationId。
var uuidPattern = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)

// ExtractSpawnedSubagents 只读扫描单个会话日志中引用到的已知子代理会话 ID。
// 仅当某行包含子代理委派或回调特征（如 "conversationId" / "Created the following subagent" / "sender="）
// 且提取到的 UUID 同时存在于 knownSessions（且非自身）时，才建立 parent -> child 归属关系。
func ExtractSpawnedSubagents(filePath, selfSessionID string, knownSessions map[string]string) []string {
	f, err := os.Open(filePath)
	if err != nil {
		return nil
	}
	defer f.Close()

	found := make(map[string]struct{})
	reader := bufio.NewReaderSize(f, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		if len(line) > 0 {
			if containsSubagentMarker(line) {
				matches := uuidPattern.FindAllString(line, -1)
				for _, id := range matches {
					if id == selfSessionID {
						continue
					}
					if _, exists := knownSessions[id]; exists {
						found[id] = struct{}{}
					}
				}
			}
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			break
		}
	}

	if len(found) == 0 {
		return nil
	}
	out := make([]string, 0, len(found))
	for id := range found {
		out = append(out, id)
	}
	return out
}

func containsSubagentMarker(line string) bool {
	return containsAny(line,
		"Created the following subagent",
		"conversationId",
		"invoke_subagent",
		"sender=",
	)
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if len(sub) > 0 && indexString(s, sub) >= 0 {
			return true
		}
	}
	return false
}

func indexString(s, substr string) int {
	// 避免引入过多依赖，直接使用字节滑窗
	n, m := len(s), len(substr)
	if m == 0 || m > n {
		return -1
	}
	for i := 0; i <= n-m; i++ {
		if s[i:i+m] == substr {
			return i
		}
	}
	return -1
}

// ResolveRootSession 递归追溯子会话的最顶层主会话 ID（带环路保护）。
func ResolveRootSession(sessionID string, parentOf map[string]string) string {
	cur := sessionID
	visited := make(map[string]bool)
	for {
		if visited[cur] {
			return cur
		}
		visited[cur] = true
		p, ok := parentOf[cur]
		if !ok || p == "" {
			return cur
		}
		cur = p
	}
}
