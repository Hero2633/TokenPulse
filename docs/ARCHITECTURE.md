# 工程架构说明（ARCHITECTURE）

TokenPulse 采用标准 Go + Wails v2 分层架构，清晰解耦领域模型、多工具采集适配器、操作系统集成与前端展示层。

```text
TokenPulse/
├── .github/workflows/release.yml   # GitHub Actions 开源 Release 自动构建流水线
├── packaging/                      # Wails 跨平台打包源配置（appicon.png / windows / darwin，编译产物 packaging/bin/ 已忽略）
├── docs/                           # 架构与数据统计口径文档
├── frontend/                       # React + TypeScript + Vite + Tailwind CSS v4 前端
│   └── src/
│       ├── assets/                 # 应用图标与各 Agent 官方图标
│       ├── components/             # 复用 UI 组件（折线图、构成环、自定义下拉、详情抽屉等）
│       ├── lib/                    # Wails 桥接层与格式化/色阶工具
│       ├── pages/                  # 总览、请求日志、会话分析、模型定价、数据源与设置
│       └── types/                  # TypeScript 领域类型定义
├── internal/
│   ├── app/                        # 应用生命周期编排与 Wails RPC 绑定服务
│   ├── config/                     # 本地持久化配置读写（~/.tokenpulse/config.json）
│   ├── domain/                     # 纯领域模型（无外部依赖）
│   ├── platform/
│   │   ├── autostart/              # Windows 当前用户开机自启动实现
│   │   └── tray/                   # 纯 Go 无 CGO 原生 Windows 系统托盘
│   ├── pricing/                    # 官网模型参考定价目录与成本计算器
│   ├── provider/
│   │   ├── antigravity/            # Antigravity 日志解析、子代理归并、标题解析与单测
│   │   ├── claude/                 # Claude Code (CLI/IDE/Desktop) 流式去重解析与单测
│   │   └── codex/                  # OpenAI Codex (CLI/Desktop/IDE) rollout 解析与单测
│   ├── store/                      # 并发安全多源内存索引与多维统计聚合
│   └── watcher/                    # fsnotify + 兜底轮询实时监听引擎
├── scripts/
│   └── build-release.ps1           # 本地一键 Release 打包与 SHA256 校验脚本
├── CHANGELOG.md
├── LICENSE
├── main.go                         # 极简 Wails 应用入口
├── wails.json
└── go.mod
```
