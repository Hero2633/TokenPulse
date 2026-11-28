# Changelog

本项目版本遵循 [Semantic Versioning](https://semver.org/)，更新日志遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范。

## [v0.1.0] - 2026-11-28

### Added
- **Antigravity 本地会话日志采集引擎**：只读增量监听 `transcript.jsonl` 与 `annotations/*.pbtxt`，自动识别并将子 Agent 会话归并至所属主会话。
- **总览面板**：支持参考费用与缓存节省、总吞吐 Token、分级缓存命中率、平均与 P95 耗时、按小时/按日平滑折线趋势图、Token 构成占比环、近 5 小时滚动窗口、高消耗 Top 会话以及模型/Agent 分布。
- **实时请求日志**：支持 17 列自定义开关、按 Agent/模型/关键字筛选、分页渲染、实时自动同步以及单步元数据详情抽屉。
- **会话分析**：按 Agent 工具分组管理主会话，展示真实中文会话标题与可交互上下文增长条形图（自定义悬浮浮卡 + 点击锁定与明细表双向联动）。
- **官方模型参考定价表**：内置 Gemini / Claude / OpenAI 官网公开 API 定价，支持按厂商筛选与自定义编辑。
- **桌面体验**：无边框现代窗口、深浅双主题、Windows 原生系统托盘常驻（点击关闭最小化至托盘、托盘右键退出）与可配置开机自启（默认关闭）。
- **开源发版流水线**：新增 GitHub Actions 自动 Release 工作流与本地校验打包脚本。
