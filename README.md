# TokenPulse

一款现代、轻量的本地 AI 开发工具 Token 与缓存消耗监控桌面软件（Wails v2 + Go + React + Tailwind CSS）。

## 核心特性

- **零封号风险的合规架构**：
  - 仅以**只读共享模式**解析本地会话日志（Antigravity `transcript.jsonl`），后续扩展 Codex CLI / Claude Code 仅走官方 OpenTelemetry（OTLP）与本地会话日志；
  - 零网络代理劫持、零账号凭证读取、零厂商私有接口调用、不锁外部工具数据库；
  - 严格隐私脱敏：解析层不留存对话正文、思考文本或工具参数，仅保留时间、模型、Token 数值与工具名称。
- **FlClash 风格现代桌面界面**：
  - 无边框自定义标题栏（窗口置顶、最小化/最大化/关闭）、浅色/深色主题切换；
  - Bento Grid 仪表盘（主监听启停卡片、新增输入/输出折线微图、Material 3 波浪缓存命中进度条、模型分布条）；
  - 高密度请求明细表（支持全部 17 列按需开关、耗时语义着色、点击行滑出元数据抽屉）；
  - 会话分析（单对话上下文窗口增长轨迹图）与本地可编辑模型参考定价表。

## 开发与构建

环境要求：Go 1.25+、Node.js 20+、Wails CLI v2、Windows WebView2。

```bash
# 运行后端单元测试
go test -v ./...

# 开发模式（热更新）
wails dev

# 编译独立 Windows 桌面可执行文件
wails build
```

构建产物位于 `build/bin/TokenPulse.exe`。

## 路线图

- [x] Phase 1：Antigravity 本地会话日志只读解析、实时增量监听、Bento 仪表盘、17 列请求日志、会话上下文分析、本地自定义定价表
- [ ] Phase 2：内置本地 OTLP 接收端，合规接入 OpenAI Codex CLI 与 Claude Code
- [ ] Phase 3：Windows 系统托盘常驻与开机自启选项
