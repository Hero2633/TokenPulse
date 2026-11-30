# Changelog

本项目版本遵循 [Semantic Versioning](https://semver.org/)，更新日志遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范。

## [v0.2.4] - 2026-11-30

### Added
- **本地 OTel 精确性能采集与自动同步（`127.0.0.1:43180`）**：内置基于标准库的轻量 OTLP/HTTP JSON 接收器（零新增第三方依赖），默认开启并仅监听本机回环地址，启动即自动配置至 OpenAI Codex（`~/.codex/config.toml` 托管块）与 Claude Code（`~/.claude/settings.json` 的 `env` 字段），支持自动备份原文件、跳过用户自定义远端 Collector 并在关闭开关时自动清理托管配置；精准采集并持久化首字耗时（`TTFT`）、总耗时与纯解码输出速度。
- **Codex / Claude 历史会话耗时与速度兜底估算**：为未命中 OTel 的历史本地 JSONL 记录补充基于时间锚点（含 Codex `token_usage_record` 与 Claude `user`/流式首尾分片）的近似耗时与速度估算（带 `≈` 标记），实现「OTel 精确值优先 + 历史日志近似估算兜底」双层口径。
- **数据源页 OTel 管理卡片与请求明细区分标识**：数据源页新增本地 OTel 监听状态、启停开关、端口调整、手动重新同步与各客户端同步状态/样本数展示；请求日志及详情抽屉明确区分 `OTel 精确` 与 `日志估算`。

### Fixed
- **修复暗黑模式下 Codex 图标消失及 Tailwind v4 `dark:` 变体未跟随 `.dark` 类的问题**：在 `frontend/src/index.css` 中声明 `@custom-variant dark (&:where(.dark, .dark *));` 并加固 Codex 暗色图标对比度。
- **修复小窗口下「模型定价表」顶栏操作区折行跳动问题**：将顶栏改为单行固定布局（左侧副标题自适应截断、右侧保存按钮固定宽度），点击保存切换文案或缩放至最小窗口宽度时不再上下跳行。

## [v0.2.3] - 2026-11-28

### Added
- **模型排行页**：新增独立「模型排行」导航页，支持按费用（`$`）、总 Token、调用次数、缓存命中率排序（升/降序），明细表除排名与明细外所有列头均可点击排序；支持时间范围、Agent 切换、模型搜索，并可点击下钻至「请求日志」自动筛选该模型。
- **首页模型消耗排行多维切换**：支持「费用 / Token / 次数」三种排序，展示 Top 8，并附带 Agent 图标与缓存命中率徽标，提供「完整排行」入口。
- **近 5 小时滚动窗口重构**：新增 15 分钟分桶活动脉冲图（悬停柱子在面板右上角显示该时段请求数、Token 与费用）、Token 构成条、主力模型、缓存节省与活跃会话数。

### Changed
- **总览页精简冗余信息**：移除右下「按 Agent 工具分布」卡片、侧栏重复的监听状态文字、环图标题「总计」与中心命中率、KPI 中重复的「入/出/缓」与「缓存读取」等；高消耗 Top 会话由 5 条扩展为 8 条以平衡版面。
- 「净耗速率」单位缩小并保持单行，避免窄窗口下溢出。

## [v0.2.2] - 2026-11-28

### Added
- **防重复启动单实例锁**：基于 Wails v2 `SingleInstanceLock` 实现进程级单实例互斥保护；重复启动时自动拦截新实例并将最小化或隐藏在系统托盘的已有主窗口唤醒置前。
- **全站规范化文档与实机预览图**：重写 [README.md](README.md)、[ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [METRICS.md](docs/METRICS.md)，并附带 v0.2.2 实机首页截图（`docs/assets/dashboard-preview.png`）。

### Changed
- **高密度交互折线图与 60fps 双层解耦重构**：
  - 将总览页「消耗趋势」与会话分析页「上下文增长轨迹」统一升级为高密度折线图，新增顶部 4 项走势速览条、Y 轴 4 档刻度、活跃均值/85%优秀参考线、自动峰值标注、线性/对数刻度切换及可点击显隐图例；
  - 会话分析页彻底移除条形图，改为支持「上下文增长 / 缓存命中率 / 单步费用」三口径且与明细表双向联动的交互折线图；
  - 将静态 SVG 底图（`React.memo`）与悬浮准星叠加层分离，采用容器级 `onPointerMove` + `requestAnimationFrame` + `getScreenCTM()` 缓存实现 60fps 丝滑跟随。
- **按官方规范校准存储路径与展示细节**：
  - Claude Code 默认路径严格遵循 `CLAUDE_CONFIG_DIR/projects`（默认 `~/.claude/projects`），并过滤 `memory/`、`tool-results/`、`mcp-tasks/` 与 `.orphaned-`/`.superseded-` 历史副本；Codex 严格匹配 `rollout-*.jsonl(.zst)` 前缀；
  - 全站时间展示统一为完整 `YYYY-MM-DD HH:mm:ss`；默认隐藏「缓存写入」列表列与零值详情框；
  - 全站计量单位统一改为规范英文单位（`s`、`tok/s`、`tok/min`），近 5 小时滚动窗口卡片精确统计并展示**净耗速率**（`tok/min`）。

### Fixed
- **修复首屏启动扫描竞态漏刷新**：在 `app.Service.Startup` 完成首次全量扫描后显式触发 `tokenpulse:updated` 事件，避免前端在扫描中途拉取到不完整数据时无法自动同步至全量状态。

## [v0.2.1] - 2026-11-28

### Added
- **Codex 压缩归档日志完整支持**：引入纯 Go Zstandard 解压支持，完整读取 `~/.codex/sessions/**/*.jsonl.zst` 历史压缩会话账本，识别子代理会话关系并归并至主会话，同时为早期无索引会话自动提取首条可读短标题（不保存对话正文）。
- **总览页按 Agent 维度切换**：首页新增 `全部 Agent` / `Antigravity` / `Codex` / `Claude Code` 分段切换胶囊与分布卡点击联动，支持独立查看单个 AI 工具的费用、Token 吞吐、趋势图、滚动窗口与会话排行。

### Changed
- **OpenAI Codex 官方图标**：将 Codex 图标更新为 OpenAI 官方 Blossom 矢量徽标。

## [v0.2.0] - 2026-11-28

### Added
- **OpenAI Codex 数据源（CLI / Desktop / IDE 共享）**：只读增量监听 `~/.codex/sessions/**/*.jsonl` 与 `session_index.jsonl`，自动识别 `Codex Desktop` / `Codex CLI` / `Codex IDE` 来源，精确扣除 `cached_input_tokens` 还原非缓存新增输入并按 `total_token_usage` 去重。
- **Claude Code 数据源（CLI / VS Code / Desktop 共享）**：只读增量监听 `~/.claude/projects/**/*.jsonl`（兼容 `~/.config/claude/projects`），按 `message.id:requestId` 对流式分片精准去重，支持缓存写入/读取四维 Token、真实会话标题提取以及 `subagents/agent-*.jsonl` 归并主会话。
- **多源设置中心**：数据源页支持分别配置和选择 Antigravity、Codex、Claude Code 的本地日志目录；总览实时胶囊自动展示全部活跃工具图标；内置定价目录新增 `gpt-5.6` 及 Claude/Gemini 兜底规则。

## [v0.1.0] - 2026-11-28

### Added
- **Antigravity 本地会话日志采集引擎**：只读增量监听 `transcript.jsonl` 与 `annotations/*.pbtxt`，自动识别并将子 Agent 会话归并至所属主会话。
- **总览面板**：支持参考费用与缓存节省、总吞吐 Token、分级缓存命中率、平均与 P95 耗时、按小时/按日平滑折线趋势图、Token 构成占比环、近 5 小时滚动窗口、高消耗 Top 会话以及模型/Agent 分布。
- **实时请求日志**：支持 17 列自定义开关、按 Agent/模型/关键字筛选、分页渲染、实时自动同步以及单步元数据详情抽屉。
- **会话分析**：按 Agent 工具分组管理主会话，展示真实中文会话标题与可交互上下文增长条形图。
- **官方模型参考定价表** & **Windows 系统托盘常驻与可配置开机自启**。
