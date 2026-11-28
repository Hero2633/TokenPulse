# Changelog

本项目版本遵循 [Semantic Versioning](https://semver.org/)，更新日志遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范。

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
