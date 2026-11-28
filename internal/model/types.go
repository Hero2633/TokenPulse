package model

import "time"

// RequestRecord 表示一次标准化后的模型调用元数据记录。
// 严格遵循隐私脱敏原则：不保存任何对话正文、思考正文或工具调用参数。
type RequestRecord struct {
	ID              string   `json:"id"`              // 唯一键：{source}:{sessionId}:{stepIndex}
	Timestamp       int64    `json:"timestamp"`       // 请求开始 Unix 毫秒时间戳
	TimeISO         string   `json:"timeIso"`         // RFC3339 原始时间字符串
	Agent           string   `json:"agent"`           // 客户端名称，如 "Antigravity" / "Claude Code" / "Codex"
	SourceLabel     string   `json:"sourceLabel"`     // 数据采集方式，如 "本地会话" / "OTel 遥测"
	RequestModel    string   `json:"requestModel"`    // 请求模型（纯日志场景为空，留作代理/OTel扩展）
	SentModel       string   `json:"sentModel"`       // 发送的基础模型名（去掉推理强度后缀）
	ActualModel     string   `json:"actualModel"`     // 实际记录的完整模型 ID
	ReasoningEffort string   `json:"reasoningEffort"` // 推理强度（如 high / medium / low，未知为空）
	InputTokens     int64    `json:"inputTokens"`     // 新增/非缓存输入 Token
	OutputTokens    int64    `json:"outputTokens"`    // 输出 Token
	CacheWrite      int64    `json:"cacheWrite"`      // 缓存写入 Token（Antigravity 暂为 0）
	CacheRead       int64    `json:"cacheRead"`       // 缓存读取命中 Token
	CacheHitRate    float64  `json:"cacheHitRate"`    // 缓存命中率 (0~100)
	CostUSD         float64  `json:"costUsd"`         // 按本地定价表估算的参考费用 (USD)
	SavedCostUSD    float64  `json:"savedCostUsd"`    // 缓存命中带来的估算节省费用 (USD)
	TTFTSeconds     *float64 `json:"ttftSeconds"`     // 首字耗时（秒）；本地只读日志无法精确获取时为 nil
	DurationSeconds *float64 `json:"durationSeconds"` // 估算耗时（秒）；无可靠估算依据时为 nil
	DurationApprox  bool     `json:"durationApprox"`  // 耗时是否为近似估算值
	TokensPerSec    *float64 `json:"tokensPerSec"`    // 输出速度 (tok/s)
	Status          string   `json:"status"`          // 状态：success / running / error / unknown
	RawStatus       string   `json:"rawStatus"`       // 日志原始状态字符串
	SessionID       string   `json:"sessionId"`       // 会话唯一 ID
	SessionTitle    string   `json:"sessionTitle"`    // 会话可读名称（来自 annotations 标题）
	StepIndex       int      `json:"stepIndex"`       // 会话内步序
	HasThinking     bool     `json:"hasThinking"`     // 是否包含思考过程（不存内容）
	ThinkingChars   int      `json:"thinkingChars"`   // 思考字符数（仅统计长度）
	ToolNames       []string `json:"toolNames"`       // 本步调用的工具名称列表（不含参数）
}

// PricingRule 定义单个模型（或模型前缀）的每百万 Token 参考单价（USD / 1M tokens）。
type PricingRule struct {
	ModelPattern       string  `json:"modelPattern"`       // 匹配规则（支持精确或前缀匹配）
	DisplayName        string  `json:"displayName"`        // 展示名称
	Provider           string  `json:"provider"`           // 所属系列：Gemini / Claude / OpenAI
	InputPerMillion    float64 `json:"inputPerMillion"`    // 新增输入单价 ($/1M)
	OutputPerMillion   float64 `json:"outputPerMillion"`   // 输出单价 ($/1M)
	CacheReadPerMillion float64 `json:"cacheReadPerMillion"` // 缓存读取单价 ($/1M)
	CacheWritePerMillion float64 `json:"cacheWritePerMillion"` // 缓存写入单价 ($/1M)
	Note               string  `json:"note"`               // 备注（如“公开参考价”）
}

// AppConfig 存储用户本地配置，持久化于 ~/.tokenpulse/config.json。
type AppConfig struct {
	AntigravityBrainDir string        `json:"antigravityBrainDir"` // Antigravity brain 目录
	WatchEnabled        bool          `json:"watchEnabled"`        // 是否开启实时监听
	Theme               string        `json:"theme"`               // light / dark
	PricingRules        []PricingRule `json:"pricingRules"`        // 用户可编辑的定价表
	PricingVersion      int           `json:"pricingVersion"`      // 内置默认定价表版本号
	DailyBudgetUSD      float64       `json:"dailyBudgetUsd"`      // 每日参考预算上限（用于进度可视化）
	CloseToTray         bool          `json:"closeToTray"`         // 点击关闭按钮时最小化到系统托盘（默认 true）
	AutoStart           bool          `json:"autoStart"`           // 开机自启动（默认 false，由用户主动开启）
}

// SparkPoint 表示仪表盘微折线图上的单个采样点。
type SparkPoint struct {
	Label string  `json:"label"`
	Value float64 `json:"value"`
}

// ModelBreakdown 表示按模型聚合的消耗占比。
type ModelBreakdown struct {
	Model        string  `json:"model"`
	Requests     int     `json:"requests"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	CacheRead    int64   `json:"cacheRead"`
	TotalTokens  int64   `json:"totalTokens"`
	CostUSD      float64 `json:"costUsd"`
	SharePercent float64 `json:"sharePercent"`
}

// TimeBucket 表示按小时（今日）或按天（近7天/30天/全部）聚合的消费趋势桶。
type TimeBucket struct {
	Key          string  `json:"key"`
	Label        string  `json:"label"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	CacheRead    int64   `json:"cacheRead"`
	CacheWrite   int64   `json:"cacheWrite"`
	TotalTokens  int64   `json:"totalTokens"`
	CostUSD      float64 `json:"costUsd"`
	Requests     int     `json:"requests"`
}

// AgentBreakdown 表示按 AI 工具维度聚合的消耗分布。
type AgentBreakdown struct {
	Agent        string  `json:"agent"`
	Requests     int     `json:"requests"`
	Sessions     int     `json:"sessions"`
	TotalTokens  int64   `json:"totalTokens"`
	CostUSD      float64 `json:"costUsd"`
	SharePercent float64 `json:"sharePercent"`
}

// TopSessionItem 表示总览页展示的高消耗 Top 会话摘要。
type TopSessionItem struct {
	SessionID         string  `json:"sessionId"`
	SessionTitle      string  `json:"sessionTitle"`
	Agent             string  `json:"agent"`
	PrimaryModel      string  `json:"primaryModel"`
	RequestCount      int     `json:"requestCount"`
	PeakContextTokens int64   `json:"peakContextTokens"`
	AvgCacheHitRate   float64 `json:"avgCacheHitRate"`
	TotalCostUSD      float64 `json:"totalCostUsd"`
}

// RollingWindowStats 表示近 5 小时滚动配额窗口内的实时消耗速率。
type RollingWindowStats struct {
	WindowHours  int     `json:"windowHours"`
	Requests     int     `json:"requests"`
	TotalTokens  int64   `json:"totalTokens"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	CacheRead    int64   `json:"cacheRead"`
	CostUSD      float64 `json:"costUsd"`
	TokensPerMin float64 `json:"tokensPerMin"`
}

// DataSourceStatus 描述单个 AI 工具数据源的接入与健康状态。
type DataSourceStatus struct {
	ID            string `json:"id"`            // antigravity / codex / claude-code
	Name          string `json:"name"`          // 展示名称
	Mode          string `json:"mode"`          // 本地会话日志 / 官方 OTel（规划中）
	Status        string `json:"status"`        // active / paused / standby / not_found
	Path          string `json:"path"`          // 监听目录或配置说明
	FileCount     int    `json:"fileCount"`     // 发现的会话日志文件数
	RecordCount   int    `json:"recordCount"`   // 已解析请求数
	LastSyncUnix  int64  `json:"lastSyncUnix"`  // 最近同步时间戳（毫秒）
	ComplianceTag string `json:"complianceTag"` // 合规说明标签
}

// DashboardStats 汇总仪表盘 Bento 卡片所需的全部指标。
type DashboardStats struct {
	RangeKey            string             `json:"rangeKey"`            // today / 7d / 30d / all
	WatchActive         bool               `json:"watchActive"`         // 实时监听运行态
	UptimeSeconds       int64              `json:"uptimeSeconds"`       // 软件已运行时长（秒）
	TotalRequests       int                `json:"totalRequests"`       // 范围内请求数
	ActiveSessions      int                `json:"activeSessions"`      // 范围内活跃会话数
	TotalInputTokens    int64              `json:"totalInputTokens"`    // 累计新增输入 Token
	TotalOutputTokens   int64              `json:"totalOutputTokens"`   // 累计输出 Token
	TotalCacheWrite     int64              `json:"totalCacheWrite"`     // 累计缓存写入 Token
	TotalCacheRead      int64              `json:"totalCacheRead"`      // 累计缓存读取 Token
	TotalTokens         int64              `json:"totalTokens"`         // 总吞吐 Token
	PeakInputTokens     int64              `json:"peakInputTokens"`     // 单次最大新增输入
	PeakOutputTokens    int64              `json:"peakOutputTokens"`    // 单次最大输出
	PeakContextTokens   int64              `json:"peakContextTokens"`   // 单次最高上下文窗口 (input + cacheRead)
	AvgCacheHitRate     float64            `json:"avgCacheHitRate"`     // 加权平均缓存命中率 (0~100)
	AvgSpeedTokensPerS  float64            `json:"avgSpeedTokensPerS"`  // 平均估算输出速度
	AvgDurationSeconds  float64            `json:"avgDurationSeconds"`  // 平均估算响应耗时
	P95DurationSeconds  float64            `json:"p95DurationSeconds"`  // P95 估算响应耗时
	TotalCostUSD        float64            `json:"totalCostUsd"`        // 范围内估算总费用
	TotalSavedCostUSD   float64            `json:"totalSavedCostUsd"`   // 缓存节省估算费用
	DailyBudgetUSD      float64            `json:"dailyBudgetUsd"`      // 参考日预算
	InputSparkline      []SparkPoint       `json:"inputSparkline"`      // 新增输入趋势微图
	OutputSparkline     []SparkPoint       `json:"outputSparkline"`     // 输出趋势微图
	TimeSeries          []TimeBucket       `json:"timeSeries"`          // 按小时或按天聚合的消费趋势
	Rolling5h           RollingWindowStats `json:"rolling5h"`           // 近 5 小时滚动窗口消耗
	AgentDistributions  []AgentBreakdown   `json:"agentDistributions"`  // 按 Agent 消耗分布
	TopSessions         []TopSessionItem   `json:"topSessions"`         // 高消耗 Top 会话
	ModelDistributions  []ModelBreakdown   `json:"modelDistributions"`  // 模型分布占比
	RecentModels        []string           `json:"recentModels"`        // 近期调用模型列表
	RecentRequests      []RequestRecord    `json:"recentRequests"`      // 最新 6 条请求动态
	DataSources         []DataSourceStatus `json:"dataSources"`         // 各数据源健康状态
	LastUpdatedUnix     int64              `json:"lastUpdatedUnix"`     // 最后更新时间
}

// SessionStepPoint 用于会话分析页绘制上下文膨胀与缓存命中轨迹。
type SessionStepPoint struct {
	RecordID        string  `json:"recordId"`
	StepIndex       int     `json:"stepIndex"`
	Timestamp       int64   `json:"timestamp"`
	Model           string  `json:"model"`
	InputTokens     int64   `json:"inputTokens"`
	CacheRead       int64   `json:"cacheRead"`
	ContextTotal    int64   `json:"contextTotal"` // input + cacheRead
	OutputTokens    int64   `json:"outputTokens"`
	CacheHitRate    float64 `json:"cacheHitRate"`
	CostUSD         float64 `json:"costUsd"`
}

// SessionSummary 汇总单个会话的消耗全貌。
type SessionSummary struct {
	SessionID         string             `json:"sessionId"`
	SessionTitle      string             `json:"sessionTitle"`
	Agent             string             `json:"agent"`
	StartTime         int64              `json:"startTime"`
	LastTime          int64              `json:"lastTime"`
	RequestCount      int                `json:"requestCount"`
	PrimaryModel      string             `json:"primaryModel"`
	TotalInput        int64              `json:"totalInput"`
	TotalOutput       int64              `json:"totalOutput"`
	TotalCacheRead    int64              `json:"totalCacheRead"`
	PeakContextTokens int64              `json:"peakContextTokens"`
	AvgCacheHitRate   float64            `json:"avgCacheHitRate"`
	TotalCostUSD      float64            `json:"totalCostUsd"`
	Steps             []SessionStepPoint `json:"steps"`
}

// RequestQuery 描述请求日志页面的分页与筛选条件。
type RequestQuery struct {
	RangeKey string `json:"rangeKey"` // today / 7d / 30d / all
	Agent    string `json:"agent"`    // 空表示全部
	Model    string `json:"model"`    // 空表示全部
	Search   string `json:"search"`   // 模糊搜索模型/会话ID/工具名
	Limit    int    `json:"limit"`    // 每页条数，默认 200
	Offset   int    `json:"offset"`   // 偏移量
}

// RequestListResult 返回分页后的请求日志与可选项。
type RequestListResult struct {
	Items         []RequestRecord `json:"items"`
	Total         int             `json:"total"`
	Agents        []string        `json:"agents"`
	Models        []string        `json:"models"`
	LastSyncUnix  int64           `json:"lastSyncUnix"`
}

// FileParseState 记录单个日志文件的增量读取检查点。
type FileParseState struct {
	Path      string
	Size      int64
	ModTime   time.Time
	LineCount int
}
