# 数据来源与统计口径说明（METRICS）

本文档说明 TokenPulse 的全部原始数据来源、子代理归并逻辑、Token/缓存率计算公式以及参考费用估算边界，确保每一项展示数字都可追溯、可验证。

## 1. 数据来源与依赖声明

- **无第三方统计库依赖**：核心日志解析、归并聚合与成本计算逻辑均在 `internal/provider/`、`internal/store/`、`internal/pricing/` 中纯 Go 实现。
- **Antigravity 原始数据源**（严格只读）：
  - Token 与步序日志：`~/.gemini/antigravity/brain/<session-id>/.system_generated/logs/transcript.jsonl` 中 `type == "PLANNER_RESPONSE"` 的原始记录；
  - 会话可读名称：`~/.gemini/antigravity/annotations/<session-id>.pbtxt` 中的 `title` 字段。
- **去重规则**：同一会话日志中若出现重复的 `step_index`，解析器仅保留最后一条记录，避免重试或更新覆盖造成重复统计。

## 2. 子 Agent 会话归并规则

当主会话通过 `invoke_subagent` 派生出子 Agent 会话时，Antigravity 会为子 Agent 创建独立的 `brain/<child-id>/` 目录。TokenPulse 在扫描阶段自动识别主会话日志中的子会话引用（如 `Created the following subagent` / `conversationId` / `sender=`），递归建立 `child -> root` 映射：

- **会话列表仅展示根主会话**，避免出现无标题的零散子会话；
- **子会话的所有请求、Token 与费用均完整计入所属主会话**，并在主会话卡片与请求记录中标注子任务来源。

## 3. 核心指标计算公式（对照 LiteLLM / Langfuse / ccusage 行业通行口径）

经本机样本核实，Antigravity `transcript.jsonl` 中 `input_tokens` 为**非缓存新增输入 Token**（不包含 `cache_read_tokens`）：

| 指标 | 计算公式 |
| :--- | :--- |
| 总输入 / 上下文大小 | `input_tokens + cache_read_tokens + cache_write_tokens` |
| 总吞吐 Token | `input_tokens + cache_read_tokens + cache_write_tokens + output_tokens` |
| 单次请求缓存命中率 | `cache_read_tokens / (input_tokens + cache_read_tokens + cache_write_tokens) × 100%`（分母为 0 时为 `0%`） |
| 聚合平均缓存命中率（总览 / 会话） | **严格加权命中率**：`Σcache_read / Σ(input + cache_read + cache_write) × 100%` |
| 参考费用（USD） | `(input × Pin + output × Pout + cache_read × PcacheRead + cache_write × PcacheWrite) / 1,000,000` |
| 缓存参考节省（USD） | `cache_read × (Pin - PcacheRead) / 1,000,000`（当 `Pin > PcacheRead`） |
| P95 响应耗时 | 仅在有效耗时样本数 ≥ 5 条时采用标准 Nearest-Rank 法计算 |

## 4. 估算项与准确度边界声明

- **精确原生值**：新增输入 Token、输出 Token、缓存读取 Token、缓存命中率、请求次数、模型 ID。
- **按公开单价折算的参考值**：参考费用与缓存节省金额依赖本地定价表（`internal/pricing/catalog.go` 预置各厂商官网公开 API 单价，可在界面随时自定义修改）。
- **近似估算值（界面以 `≈` 标注）**：`transcript.jsonl` 仅含请求发起时的秒级 `created_at`。实时监听时以落盘时刻差估算；历史记录仅在紧邻下一步为工具启动事件（`GENERIC`）且差值在 `1~300s` 内估算，无可靠依据时诚实显示 `—`。
