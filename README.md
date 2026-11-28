# TokenPulse

面向 AI 开发者的轻量级本地桌面观测工具，用于实时统计 **Antigravity**、**Codex CLI**、**Claude Code** 等工具的逐请求 Token 消耗、缓存命中率与参考费用。

## 功能概览

- **概览仪表盘**：总吞吐双曲线脉动图、缓存效能环形仪表（优秀 / 正常 / 偏低分级色彩）、实时最近请求动态流与模型消耗分布。
- **精细请求日志**：支持最多 17 项字段自定义显示（时间、Agent、模型、推理强度、输入/输出、缓存写入/读取、分级缓存命中率、参考费用、耗时、速度、状态），支持筛选、搜索、分页与详情抽屉。
- **会话上下文分析**：按单次对话追踪上下文窗口增长轨迹与缓存命中变化。
- **自定义模型定价**：支持本地编辑各模型每百万 Token 单价与日预算参考，修改后即时重算历史统计。
- **纯本地轻量架构**：基于 Wails v2（Go + React + TypeScript + Tailwind CSS），通过只读解析本地会话日志与官方 OpenTelemetry 协议采集元数据，默认离线运行且不留存对话正文。

## 开发与构建

环境要求：Go 1.25+、Node.js 20+、Wails CLI v2、Windows WebView2。

```bash
# 运行后端测试
go test -v ./...

# 开发模式
wails dev

# 构建独立可执行文件
wails build
```

构建产物位于 `build/bin/TokenPulse.exe`。

## 路线图

- [x] Antigravity 本地会话日志只读解析与实时监听
- [x] 总览折线趋势、17 列实时请求日志、按 Agent 分组会话分析、本地自定义定价表
- [x] Windows 系统托盘常驻与可配置开机自启动（默认关闭）
- [ ] 接入 OpenAI Codex CLI（本地 JSONL & OpenTelemetry）
- [ ] 接入 Claude Code（OpenTelemetry OTLP）
