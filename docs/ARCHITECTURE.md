# 工程架构说明（ARCHITECTURE）

TokenPulse 基于 **Go 1.26 + Wails v2 + React 19 + TypeScript** 构建，采用清晰的分层架构与零 CGO 外部系统调用设计，将本地日志解析、状态索引聚合、Windows 原生桌面集成与高性能可视化展示严格解耦。

---

## 1. 总体分层与数据流

```mermaid
flowchart TD
    subgraph LocalSources["本地只读数据源"]
        AG["Antigravity<br/>~/.gemini/antigravity/brain"]
        CX["OpenAI Codex<br/>$CODEX_HOME / ~/.codex"]
        CC["Claude Code<br/>$CLAUDE_CONFIG_DIR / ~/.claude/projects"]
    end

    subgraph Providers["采集适配器层 (internal/provider)"]
        AGP["antigravity.Parser<br/>step_index 去重 + 子代理递归"]
        CXP["codex.Parser<br/>zstd 流式解压 + total_token_usage 去重"]
        CCP["claude.Parser<br/>message.id:requestId 去重 + subagents"]
    end

    subgraph Core["核心状态与监听引擎"]
        ST["store.Store<br/>并发安全索引 · 多维聚合 · 缓存清理"]
        WT["watcher.Watcher<br/>fsnotify + 1.2s 轮询兜底"]
        PR["pricing.Catalog<br/>最长前缀单价匹配与成本计算"]
    end

    subgraph Platform["应用编排与系统集成"]
        APP["app.Service<br/>Wails RPC 绑定 · 首屏同步与单实例唤醒"]
        TRAY["tray.Manager<br/>纯 Go Shell_NotifyIconW 托盘"]
        AUTO["autostart<br/>HKCU Run 注册表开关"]
    end

    subgraph Frontend["React 19 + Vite + Tailwind v4 UI"]
        DASH["DashboardPage / OverviewTrendChart"]
        SESS["SessionsPage / SessionTrendChart"]
        REQ["RequestsPage / RequestDrawer"]
        CFG["PricingPage / SourcesPage"]
    end

    AG --> AGP
    CX --> CXP
    CC --> CCP
    AGP & CXP & CCP --> ST
    PR --> ST
    WT -->|增量触发扫描| ST
    ST -->|tokenpulse:updated| APP
    APP --> TRAY & AUTO
    APP <-->|Wails IPC| DASH & SESS & REQ & CFG
```

---

## 2. 目录结构

```text
TokenPulse/
├── .github/workflows/
│   └── release.yml               # GitHub Actions 自动测试、编译与 Release 发布流水线
├── docs/
│   ├── assets/
│   │   └── dashboard-preview.png # 主界面实机预览截图
│   ├── ARCHITECTURE.md           # 工程架构与扩展指南（本文档）
│   └── METRICS.md                # 官方存储路径与统计口径规范
├── frontend/
│   ├── src/
│   │   ├── assets/               # 应用图标与各 Agent 官方品牌图形
│   │   ├── components/           # 核心交互组件
│   │   │   ├── AgentIcon.tsx     # Antigravity / OpenAI Blossom / Claude 图标渲染
│   │   │   ├── ColumnPicker.tsx  # 17 列自定义开关面板（默认隐藏 cacheWrite）
│   │   │   ├── ModernSelect.tsx  # 自绘高质感下拉选择器
│   │   │   ├── OverviewTrendChart.tsx # 首页 60fps 双层解耦趋势折线图
│   │   │   ├── RequestDrawer.tsx # 单步请求元数据详情抽屉
│   │   │   ├── SessionTrendChart.tsx  # 会话 60fps 交互折线图（三口径+双向联动）
│   │   │   ├── Sidebar.tsx       # 可折叠侧边导航与版本展示
│   │   │   ├── TitleBar.tsx      # Windows 无边框自定义标题栏（置顶/最小化/最大化/托盘）
│   │   │   └── TokenSplitDonut.tsx # Token 类型占比环形图
│   │   ├── lib/
│   │   │   ├── bridge.ts         # Wails v2 RPC 与 EventsOnMultiple 订阅封装
│   │   │   └── format.ts         # 统一数值、费用、YYYY-MM-DD HH:mm:ss 与英文单位格式化
│   │   ├── pages/                # 5 大业务视图（总览 / 请求日志 / 会话分析 / 模型定价 / 数据源）
│   │   └── types/                # 前后端对齐的 TypeScript 接口声明
│   └── wailsjs/                  # Wails 自动生成的 Go-TS 绑定代码
├── internal/
│   ├── app/                      # Service 生命周期编排、单实例窗口唤醒与 RPC 接口
│   ├── config/                   # 配置持久化（~/.tokenpulse/config.json）与官方环境变量解析
│   ├── domain/                   # 纯领域结构体定义（不含第三方依赖）
│   ├── platform/
│   │   ├── autostart/            # Windows HKCU Run 开机自启注册表管理
│   │   └── tray/                 # 纯 Go 零 CGO Win32 API 系统托盘与右键菜单
│   ├── pricing/                  # 官网公开模型参考单价目录与成本估算
│   ├── provider/
│   │   ├── antigravity/          # Antigravity transcript.jsonl 解析、标题与子代理关系识别
│   │   ├── claude/               # Claude Code 流式去重解析与正式文件过滤
│   │   └── codex/                # OpenAI Codex rollout-*.jsonl(.zst) 流式解压与归并解析
│   ├── store/                    # 读写锁保护的多源内存账本、过期文件清理与多维度统计聚合
│   └── watcher/                  # fsnotify 文件事件防抖（150ms）与 1.2s 轮询兜底
├── packaging/                    # Wails 打包资源（应用图标、Manifest、Windows 版本元数据）
├── scripts/
│   └── build-release.ps1         # 一键停止旧实例、编译、打包 zip 与生成 SHA256SUMS.txt
├── CHANGELOG.md
├── LICENSE
├── main.go                       # Wails 启动入口（配置 SingleInstanceLock 单实例锁）
└── wails.json
```

---

## 3. 核心机制与工程设计

### 3.1 增量解析与过期压缩文件清理
- `store.Store` 维护每个日志文件的 `fileSizes` 与 `fileModTimes` 快照，仅对新增或变更的文件重新流式解析。
- 针对 Codex 客户端后台将冷数据从 `.jsonl` 自动压缩为 `.jsonl.zst` 的特性，`scanCodex` 与 `scanClaude` 在每次扫描开始时对比磁盘 `alive` 集合，自动移除已不存在的旧路径缓存，避免压缩切换期产生双重统计。
- 所有只读文件句柄在单次扫描解析完毕后立即关闭，绝不向外部 AI 工具目录写入文件或持有数据库写锁。

### 3.2 实时监听与首屏同步无竞态
- `watcher.Watcher` 结合操作系统原生的 `fsnotify`（150ms 防抖）与 1.2s 轻量化轮询兜底，捕获深层新建会话目录与索引变更。
- `app.Service.Startup` 在完成首次全量 `ScanAll(false)` 并启动 `watcher` 后，显式派发一次 `runtime.EventsEmit(ctx, "tokenpulse:updated")`，确保前端首屏若在扫描中途发起过查询，也会在全量就绪后自动完成无感同步刷新。

### 3.3 高性能 60fps 双层解耦图表渲染
- 首页折线图（`OverviewTrendChart`）与会话分析折线图（`SessionTrendChart`）均采用**静态底图与交互悬浮层完全隔离**的架构：
  - 坐标网格、Y 轴刻度、均值/优秀参考线、渐变面积、平滑三次贝塞尔折线与峰值标注全部封装在独立的 `React.memo` 静态画布中，**不接收悬浮状态**。
  - 外层容器统一监听 `onPointerMove`，通过 `requestAnimationFrame` 合并高频指针事件，并利用缓存的 `SVGSVGElement.getScreenCTM()` 逆变换参数直接算出最邻近数据节点索引。
  - 鼠标移动时仅重绘极轻量的叠加准星与高光圆点，避免大量 `<rect>` 热区节点与重复光栅化 SVG 渐变带来的顿挫。

### 3.4 Windows 原生单实例与托盘常驻
- **单实例防重复启动**：`main.go` 启用 Wails v2 `options.SingleInstanceLock`（全局唯一标识 `io.github.hero2633.tokenpulse.single-instance`）。当用户重复启动程序时，新进程立即退出并将启动事件转交 `Service.OnSecondInstanceLaunch`，把已隐藏在系统托盘或最小化的主窗口唤醒并置前。
- **纯 Go 原生系统托盘**：`internal/platform/tray` 直接通过 `golang.org/x/sys/windows` 调用 `Shell_NotifyIconW`、`CreatePopupMenu` 等 Win32 API，无需 CGO 与第三方 C 库，支持左键唤起、托盘菜单切换监听及彻底退出。

---

## 4. 扩展新的 Agent Provider

如需接入新的本地 AI 工具日志来源，只需按以下步骤扩展：
1. 在 `internal/provider/<new_agent>/` 下实现目录发现与只读解析器，输出标准化的 `domain.RequestRecord`（必须确保 `InputTokens` 统一为**非缓存新增输入**）。
2. 在 `internal/domain/types.go` 的 `AppConfig` 与 `internal/config/config.go` 中增加默认目录探测逻辑（尊重该工具官方环境变量）。
3. 在 `internal/store/store.go` 注册对应扫描与聚合函数，并在 `internal/watcher/watcher.go` 加入监听根目录。
4. 在 `frontend/src/components/AgentIcon.tsx` 与 `frontend/src/pages/SourcesPage.tsx` 补充图标与数据源配置项，同时编写对应单元测试。
