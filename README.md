<div align="center">

# TokenPulse

**面向主流 AI 编码助手的本地 Token 吞吐、缓存效率与参考费用观测桌面应用**

[![Go](https://img.shields.io/badge/Go-1.26+-00ADD8?style=flat-square&logo=go&logoColor=white)](https://go.dev/)
[![Wails](https://img.shields.io/badge/Wails-v2.17-DF0000?style=flat-square)](https://wails.io/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20amd64-0078D6?style=flat-square&logo=windows&logoColor=white)](#快速开始)
[![License](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](LICENSE)

支持 **Antigravity**、**OpenAI Codex**（CLI / Desktop App / IDE 共享）与 **Claude Code**（CLI / VS Code / Desktop 共享）本地账本的纯只读、实时、可追溯用量分析。

</div>

---

![TokenPulse Dashboard](docs/assets/dashboard-preview.png)

## 核心功能

- **多维总览面板（支持按 Agent 独立切换）**
  - 支持「全部 Agent」汇总视图与单个工具（Antigravity / Codex / Claude Code）独立观测切换。
  - 展示参考总费用与缓存节省、总 Token 吞吐与峰值上下文、分级缓存命中率（优秀 / 正常 / 偏低）与平均输出速度（`tok/s`）、请求次数与平均/P95 耗时（`s`）。
  - 内置**近 5 小时滚动窗口**统计与透明**净耗速率**（`tok/min`），区分新增净消耗与历史缓存重复读取。
- **高密度交互式趋势折线图**
  - 首页「消耗趋势」支持按小时/按日展示，支持 **Token 构成 / 参考费用 / 请求次数** 三口径切换、**线性 / 对数**坐标刻度切换、可点击显隐图例、活跃均值参考线与自动峰值标注。
  - 采用静态 SVG 底图与悬浮叠加层解耦渲染架构，配合 `requestAnimationFrame` 指针追踪，实现丝滑跟手交互。
- **按 Agent 分组的会话分析**
  - 自动读取各工具真实会话标题，并将派生的子 Agent / 子任务消耗递归归并至所属根主会话。
  - 会话详情页提供「上下文增长 / 缓存命中率 / 单步费用」交互折线图，与下方逐步骤明细表双向联动定位，并可一键打开单步请求元数据抽屉。
- **实时请求日志与自定义列**
  - 基于 `fsnotify` 与轻量轮询兜底机制实时自动同步新请求，无需手动刷新。
  - 支持 17 个字段自由开关（默认隐藏 `缓存写入`）、按 Agent / 模型 / 关键字筛选与分页浏览，时间统一精确至 `YYYY-MM-DD HH:mm:ss`。
- **预置官方参考定价与原生桌面体验**
  - 内置 Gemini / Claude / OpenAI 主流模型官网公开 API 参考单价，支持按厂商检索、本地覆盖与一键重置。
  - 支持无边框现代界面（浅色 / 深色主题切换）、Windows 原生系统托盘常驻、可配置开机自启动（默认关闭）以及单实例防重复启动与窗口唤醒。

---

## 数据源与官方目录规范

TokenPulse 严格遵循各工具官方文档或官方开源源码定义的本地会话存储规范，以**纯只读方式**扫描本地账本文件：

| Agent | 覆盖客户端表面 | 官方默认目录（支持环境变量） | 日志与索引文件 |
| :--- | :--- | :--- | :--- |
| **Antigravity** | IDE / Desktop App | `~/.gemini/antigravity/brain` | `<session-id>/.system_generated/logs/transcript.jsonl`、`annotations/<id>.pbtxt` |
| **OpenAI Codex** | CLI / Desktop App / IDE 扩展 | `$CODEX_HOME` 或 `~/.codex` | `sessions/**/rollout-*.jsonl(.zst)`、`archived_sessions/`、`session_index.jsonl` |
| **Claude Code** | CLI / VS Code / Desktop | `$CLAUDE_CONFIG_DIR/projects` 或 `~/.claude/projects` | `<project>/<session>.jsonl`、`<session>/subagents/agent-*.jsonl` |

详细数据口径、Zstandard 压缩日志处理、Token 语义换算与统计公式请参阅 [数据来源与统计口径说明（METRICS）](docs/METRICS.md)。

---

## 快速开始

### 方式一：下载预编译 Release（Windows amd64）

1. 前往本仓库 [Releases](https://github.com/Hero2633/TokenPulse/releases) 页面下载最新 `TokenPulse-v*-windows-amd64.zip`。
2. 核对同目录附带的 `SHA256SUMS.txt` 校验和后解压。
3. 直接双击运行 `TokenPulse.exe`（需 Windows 10/11 环境及 Microsoft Edge WebView2 Runtime）。
   - 关闭窗口默认最小化至系统托盘，右键托盘图标可快速打开主窗口、暂停/恢复监听或彻底退出。
   - 如重复启动程序，单实例锁会自动拦截新进程并唤醒已有窗口。

### 方式二：从源码开发与构建

**环境要求**：Go `1.25+`、Node.js `20+`、Wails CLI `v2`、Windows WebView2。

```powershell
# 1. 克隆仓库
git clone https://github.com/Hero2633/TokenPulse.git
cd TokenPulse

# 2. 运行后端单元测试与本地数据源冒烟测试
go test -v ./...

# 3. 启动热重载开发模式
wails dev

# 4. 本地构建生产可执行文件与 Release 压缩包（输出至 packaging/bin/ 与 dist/）
.\scripts\build-release.ps1 -Version v0.2.4
```

推送符合语义化版本规范的 Git 标签（例如 `git tag -a v0.2.4 -m "Release v0.2.4" && git push origin v0.2.4`）后，GitHub Actions（[`.github/workflows/release.yml`](.github/workflows/release.yml)）会自动执行测试、编译 Windows 产物、生成 `SHA256SUMS.txt` 并创建 Release。

---

## 相关文档

- [工程架构与目录布局（ARCHITECTURE）](docs/ARCHITECTURE.md)
- [数据来源、子代理归并及统计口径（METRICS）](docs/METRICS.md)
- [版本更新日志（CHANGELOG）](CHANGELOG.md)

## License

基于 [MIT License](LICENSE) 开源发布。
