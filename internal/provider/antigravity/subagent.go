package antigravity

import (
	"bufio"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var uuidPattern = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)

// HasAnnotation 判断会话是否存在独立的 annotations/<id>.pbtxt（主会话有，子 Agent 无）。
func HasAnnotation(brainDir, sessionID string) bool {
	annDir := AnnotationsDir(brainDir)
	if annDir == "" || sessionID == "" {
		return false
	}
	_, err := os.Stat(filepath.Join(annDir, sessionID+".pbtxt"))
	return err == nil
}

// ExtractSpawnedSubagents 精准提取当前会话通过 invoke_subagent 派生出的子代理会话 ID。
// 仅匹配明确的子代理创建回执（"Created the following subagent"），避免将子代理收到父会话消息时的
// "sender=<parentId>" 反向误判成父子环路；同时排除带有独立 annotation 文件的主会话。
func ExtractSpawnedSubagents(brainDir, filePath, selfSessionID string, knownSessions map[string]string) []string {
	f, err := os.Open(filePath)
	if err != nil {
		return nil
	}
	defer f.Close()

	found := make(map[string]struct{})
	reader := bufio.NewReaderSize(f, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		if len(line) > 0 && strings.Contains(line, "Created the following subagent") {
			for _, id := range uuidPattern.FindAllString(line, -1) {
				if id == selfSessionID {
					continue
				}
				if _, exists := knownSessions[id]; !exists {
					continue
				}
				// 拥有独立 annotation 文件的会话是用户主会话，绝不作为子代理归并
				if HasAnnotation(brainDir, id) {
					continue
				}
				found[id] = struct{}{}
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
