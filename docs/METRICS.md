# 数据来源、路径规范与统计口径说明（METRICS）

本文档详细记录 TokenPulse 采集层遵循的三大 AI 工具官方存储路径规范、日志去重与压缩读取机制、Token 口径换算、子代理归并规则及全站聚合公式。

---

## 1. 官方存储路径规范对照

TokenPulse 默认配置与目录扫描器严格依据各工具的官方公开文档及官方开源源码实现：

| Agent | 共享客户端表面 | 默认根目录（及环境变量优先级） | 内部扫描规则与官方依据 |
| :--- | :--- | :--- | :--- |
| **Antigravity** | IDE / Desktop App | `~/.gemini/antigravity/brain` | • 官方文档 [agent-settings.md](https://antigravity.google/docs/agent-settings.md) 明确应用本地数据根目录为 `~/.gemini/antigravity/`（CLI 配置位于 `~/.gemini/antigravity-cli/settings.json`，见 [cli/using.md](https://antigravity.google/docs/cli/using.md)）。<br>• 本机运行实例将会话日志存于 `brain/<session-id>/.system_generated/logs/transcript.jsonl`，会话标题存于 `annotations/<session-id>.pbtxt`。 |
| **OpenAI Codex** | Codex CLI / Desktop App / IDE 扩展 | 优先环境变量 `CODEX_HOME`；未设置时默认 `~/.codex` | • 依据官方源码仓库 `openai/codex`：<br>  - [`home-dir/src/lib.rs`](https://raw.githubusercontent.com/openai/codex/main/codex-rs/utils/home-dir/src/lib.rs)（`find_codex_home`）；<br>  - [`rollout/src/lib.rs`](https://raw.githubusercontent.com/openai/codex/main/codex-rs/rollout/src/lib.rs) 与 [`list.rs`](https://raw.githubusercontent.com/openai/codex/main/codex-rs/rollout/src/list.rs) 定义活跃目录 `sessions/` 与归档目录 `archived_sessions/`；<br>  - [`rollout_file_name.rs`](https://raw.githubusercontent.com/openai/codex/main/codex-rs/rollout/src/rollout_file_name.rs) 与 [`compression.rs`](https://raw.githubusercontent.com/openai/codex/main/codex-rs/rollout/src/compression.rs) 定义文件命名规范 `rollout-*.jsonl` 及冷压缩后缀 `.jsonl.zst`；<br>  - [`session_index.rs`](https://raw.githubusercontent.com/openai/codex/main/codex-rs/rollout/src/session_index.rs) 定义 `session_index.jsonl` 标题索引。 |
| **Claude Code** | Claude Code CLI / VS Code 扩展 / Desktop | 优先环境变量 `CLAUDE_CONFIG_DIR/projects`；未设置时默认 `~/.claude/projects` | • 依据 Anthropic 官方文档：<br>  - [sessions.md](https://code.claude.com/docs/en/sessions.md) 与 [env-vars.md](https://code.claude.com/docs/en/env-vars.md) 定义 `CLAUDE_CONFIG_DIR` 及 `projects/<project>/<session>.jsonl`；<br>  - [claude-directory.md](https://code.claude.com/docs/en/claude-directory.md) 定义 `projects/<project>/<session>/subagents/` 子代理转录，以及需跳过排除的 `memory/`、`tool-results/`、`mcp-tasks/` 子目录与 `.orphaned-*.jsonl` / `.superseded-*` 防覆盖副本。 |

---

## 2. 日志去重与压缩读取机制

| 工具 | 去重策略 | 压缩 / 格式兼容 | 会话标题提取 |
| :--- | :--- | :--- | :--- |
| **Antigravity** | 同一 `step_index` 会伴随 `RUNNING` → `DONE` 多次追加，解析器按 `step_index` 保留**最后一条**并仅统计 `type == "PLANNER_RESPONSE"` 步骤。 | 纯文本 `JSONL`。 | 优先读取 `annotations/<session-id>.pbtxt` 中的 `title` 字段。 |
| **OpenAI Codex** | 跳过 `info == null` 的心跳事件；若连续两条 `token_count` 的 `total_token_usage` 四元组完全相同，直接去重跳过。 | 透明兼容未压缩 `.jsonl` 与 Zstandard 压缩 `.jsonl.zst`（纯 Go 流式只读解压，不产生临时文件）。 | 优先使用 `session_index.jsonl` 末条 `thread_name`；早期无索引会话提取首条有效用户请求前 42 字符作短标题（过滤系统注入块）。 |
| **Claude Code** | 流式响应会产生多条相同 `message.id` 与 `requestId` 的片段，按 `message.id + ":" + requestId` 仅保留**最后一条（输出最大）**的 `assistant` 记录。 | 纯文本 `JSONL`，忽略 `.orphaned-` 与 `.superseded-` 历史副本。 | 按优先级读取文件内 `custom-title` 或 `summary` 字段。 |

---

## 3. Token 语义统一换算

各工具日志中对 `input_tokens` 是否包含缓存读取存在口径差异，TokenPulse 在解析层统一归一化为以下相互独立的四维结构：

1. **Antigravity**
   - 日志字段 `input_tokens` 本身即为**非缓存新增输入**。
   - `InputTokens = raw.input_tokens`
   - `CacheRead = raw.cache_read_tokens`
   - `CacheWrite = 0`
2. **OpenAI Codex**（经本地真实 `rollout-*.jsonl` 校验：`input_tokens + output_tokens == total_tokens`）
   - 日志字段 `last_token_usage.input_tokens` **已包含** `cached_input_tokens`。
   - `InputTokens = max(0, last.input_tokens - last.cached_input_tokens)`
   - `CacheRead = last.cached_input_tokens`
   - `CacheWrite = last.cache_write_input_tokens`
   - `SourceLabel`：通过 `session_meta.originator` 与 `source` 自动识别 `Codex Desktop` / `Codex CLI` / `Codex IDE` / 子任务。
3. **Claude Code**（遵循 Anthropic Usage API 语义）
   - 日志字段 `message.usage.input_tokens` 为**非缓存新增输入**。
   - `InputTokens = usage.input_tokens`
   - `CacheRead = usage.cache_read_input_tokens`
   - `CacheWrite = usage.cache_creation_input_tokens`

---

## 4. 子代理会话归并规则

为避免主对话派生的后台子任务在会话列表中产生碎片化条目，TokenPulse 将子代理步骤自动归并至所属根主会话：

- **Antigravity**：扫描主会话 `transcript.jsonl` 中的 `Created the following subagent` 工具回执，并排除本身拥有 `annotations/<id>.pbtxt` 的独立主会话，构建单向无环父子映射后递归归并。
- **OpenAI Codex**：解析 `session_meta` 中的 `parent_thread_id` 与对象形态 `source.subagent.thread_spawn.parent_thread_id`（含 `guardian` 等后台子代理），递归归并至根线程并累计子任务数。
- **Claude Code**：位于 `<session-id>/subagents/agent-*.jsonl` 下的子代理日志以及 `isSidechain: true` 条目自动映射至所属根 `sessionId`。

---

## 5. 核心指标公式与英文计量单位

全站计量单位统一采用规范英文缩写：时长为 **`s`**、输出速度为 **`tok/s`**、滚动消耗速率为 **`tok/min`**、费用为 **`USD`（`$`）**。

| 指标 | 计算公式 / 定义 | 说明 |
| :--- | :--- | :--- |
| **单次请求总输入（上下文）** | `InputTokens + CacheRead + CacheWrite` | 体现单步模型看到的完整上下文规模 |
| **总 Token 吞吐** | `InputTokens + OutputTokens + CacheRead + CacheWrite` | 全站及单工具宏观测算总量 |
| **单次请求缓存命中率** | `CacheRead / (InputTokens + CacheRead + CacheWrite) × 100%` | `>= 85%` 优秀（绿）、`55%~84.99%` 正常（蓝）、`< 55%` 偏低（橙） |
| **聚合加权缓存命中率** | `ΣCacheRead / Σ(InputTokens + CacheRead + CacheWrite) × 100%` | 严格按 Token 体量加权，避免低流量请求扭曲均值 |
| **参考费用（USD）** | `(InputTokens × Pin + OutputTokens × Pout + CacheRead × PcacheRead + CacheWrite × PcacheWrite) / 1,000,000` | 基于内置或用户自定义的模型官方 API 单价表计算（最长前缀匹配） |
| **缓存参考节省（USD）** | `CacheRead × (Pin - PcacheRead) / 1,000,000` | 与无缓存全额按新输入计费相比估算节省金额 |
| **近 5 小时滚动净耗速率** | `NetTokensPerMin = Σ(InputTokens + OutputTokens + CacheWrite) / clamp(ElapsedMinutes, 1, 300)` | 单位 `tok/min`，剔除重复读取的 `CacheRead`，真实反映净消耗节奏；完整含缓存吞吐速率 `TokensPerMin` 于卡片悬浮提示中一并列明 |
| **P95 响应耗时** | 将有效步长耗时升序排列后取第 `ceil(0.95 × N)` 项 | 仅在可用样本数 `N >= 5` 时计算，单位 `s` |
| **首字耗时 / 耗时 / 速度（双层口径）** | • **精确层（OTel 侧车）**：内置仅监听 `127.0.0.1:43180` 的 OTLP/HTTP JSON 接收器，默认开启并自动同步官方配置至 Codex (`~/.codex/config.toml`) 与 Claude Code (`~/.claude/settings.json`)；提取 `ttft_ms` / `duration_ms` 并持久化于 `~/.tokenpulse/otel-metrics.jsonl`，读时融合覆盖对应记录（不带 `≈`）。若同时拥有精确 `TTFT` 与总耗时且解码时长 `(Duration - TTFT) >= 0.2s`，输出速度按纯解码速率 `OutputTokens / (Duration - TTFT)` 计算。<br>• **历史兜底层（本地日志估算）**：未命中 OTel 的历史记录按本地日志时间锚点近似估算耗时与速度（带 `≈`），无原生依据的首字耗时保持 `—`。 | 仅通过官方 OTel 开关采集本机回环遥测，默认关闭 Prompt 与工具正文上报，且遇到用户自定义远端 Collector 时自动跳过不覆盖。 |

---

## 6. 本地隐私边界

- 解析器仅保留模型名称、推理强度、步序、时间戳、Token 计数、思考字符长度及调用工具名称。
- **不存储、不上传、不回显**用户的对话正文、思考正文、代码内容或工具调用参数（仅在缺失标题索引的早期 Codex 会话中截取首条有效请求前 42 字符作为会话展示标题）。
- 本软件不读取或复用任何登录令牌，亦不发起任何外部遥测或代理拦截。
