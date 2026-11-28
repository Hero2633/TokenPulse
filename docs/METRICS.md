# 数据来源与统计口径说明（METRICS）

本文档说明 TokenPulse 的全部原始数据来源、CLI 与桌面端目录共享关系、子代理归并逻辑以及 Token / 缓存命中率计算公式，确保每一项展示数字都真实可追溯。

## 1. CLI 与 App 共享目录对照表

| 工具 | 支持表面（共享同一数据源） | 监听目录 | 标题来源 | 去重机制 |
| :--- | :--- | :--- | :--- | :--- |
| **Antigravity** | IDE / Desktop App | `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` | `annotations/<id>.pbtxt` | `step_index` 取末条 |
| **OpenAI Codex** | Codex CLI / Codex Desktop App / IDE 扩展 | `~/.codex/sessions/**/*.jsonl`（及 `archived_sessions/`） | `~/.codex/session_index.jsonl` | 跳过 `info==null` 及重复 `total_token_usage` |
| **Claude Code** | Claude Code CLI / VS Code 扩展 / Desktop Code | `~/.claude/projects/<slug>/*.jsonl`（及 `subagents/agent-*.jsonl`） | 文件内 `custom-title` / `summary` | `message.id + ":" + requestId` 取末条 |

## 2. 各厂商 Token 口径差异与统一换算

不同 AI 工具在本地日志中记录 `input_tokens` 是否包含缓存存在差异，TokenPulse 在采集解析层统一换算为一致的语义：

- **Antigravity**：`input_tokens` 为**非缓存新增输入**，直接映射；`cache_write` 为 `0`。
- **OpenAI Codex**（经实测 `rollout-*.jsonl` 核验）：`last_token_usage.input_tokens` **已经包含** `cached_input_tokens`（`input_tokens + output_tokens == total_tokens`）。因此统一换算为：
  - `新增输入 = max(0, last.input_tokens - last.cached_input_tokens)`
  - `缓存读取 = last.cached_input_tokens`
  - `缓存写入 = last.cache_write_input_tokens`
  - `来源识别`：通过 `session_meta.originator` 与 `source` 自动区分 `Codex Desktop` / `Codex CLI` / `Codex IDE`。
- **Claude Code**（对照 Anthropic 官方 & ccusage 口径）：`message.usage.input_tokens` 为**非缓存新增输入**（不含缓存写/读）：
  - `新增输入 = usage.input_tokens`
  - `缓存读取 = usage.cache_read_input_tokens`
  - `缓存写入 = usage.cache_creation_input_tokens`

## 3. 子 Agent 会话归并规则

- **Antigravity**：扫描主会话 `transcript.jsonl` 中的 `Created the following subagent` 回执（并排除带独立 `annotations` 文件的用户主会话），递归归并至根主会话。
- **Claude Code**：`<session-id>/subagents/agent-*.jsonl` 文件以及 `isSidechain: true` 条目自动归并至根 `sessionId`。

## 4. 核心聚合公式

| 指标 | 计算公式 |
| :--- | :--- |
| 总输入 / 上下文大小 | `新增输入 + 缓存读取 + 缓存写入` |
| 总吞吐 Token | `新增输入 + 缓存读取 + 缓存写入 + 输出` |
| 单次请求缓存命中率 | `缓存读取 / (新增输入 + 缓存读取 + 缓存写入) × 100%` |
| 聚合平均缓存命中率 | **严格加权命中率**：`Σ缓存读取 / Σ(新增输入 + 缓存读取 + 缓存写入) × 100%` |
| 参考费用（USD） | `(新增输入 × Pin + 输出 × Pout + 缓存读取 × PcacheRead + 缓存写入 × PcacheWrite) / 1,000,000` |
| 缓存参考节省（USD） | `缓存读取 × (Pin - PcacheRead) / 1,000,000` |
