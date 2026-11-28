# TokenPulse

轻量、开源的本地 AI 开发工具 Token 与缓存观测桌面软件，支持实时统计 **Antigravity**、**OpenAI Codex**（CLI / Desktop App / IDE 共享）与 **Claude Code**（CLI / VS Code / Desktop 共享）的逐请求 Token 消耗、缓存命中率与官网公开单价参考费用。

## 核心特性

- **专业总览面板**：参考费用与缓存节省、总吞吐 Token、分级缓存命中率（优秀 / 正常 / 偏低）、平均与 P95 耗时、按小时/按日平滑折线趋势图、Token 构成占比环、近 5 小时滚动窗口及高消耗 Top 会话。
- **实时请求日志**：自动实时刷新，支持 17 项字段自定义显示、现代下拉筛选、分页加载与单步元数据抽屉。
- **按 Agent 分组的会话分析**：读取真实会话名称，自动将派生的子 Agent 会话归并至所属主会话，支持上下文条形图悬浮预览与点击双向联动。
- **预置官网模型定价**：内置 Gemini / Claude / OpenAI 主流模型官网公开 API 单价，支持按厂商筛选与本地自定义编辑。
- **原生桌面体验**：无边框现代界面、深浅主题切换、Windows 系统托盘常驻（点击关闭最小化至托盘、托盘右键退出）与可配置开机自启动（默认关闭）。

## 文档

- [工程架构与目录布局](docs/ARCHITECTURE.md)
- [数据来源、子代理归并及统计公式说明](docs/METRICS.md)
- [版本更新日志](CHANGELOG.md)

## 本地开发与开源发版

环境要求：Go 1.25+、Node.js 20+、Wails CLI v2、Windows WebView2。

```powershell
# 运行测试
go test -v ./...

# 开发模式（热更新）
wails dev

# 构建开源 Release 压缩包与 SHA256SUMS.txt
.\scripts\build-release.ps1 -Version v0.2.0
```

推送符合 SemVer 的标签（如 `git tag v0.1.0 && git push origin v0.1.0`）后，GitHub Actions（`.github/workflows/release.yml`）将自动运行测试、编译 Windows 产物、生成校验文件并发布 GitHub Release。

## License

基于 [MIT License](LICENSE) 开源。
