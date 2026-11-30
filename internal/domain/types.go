package domain

import "time"

// RequestRecord 表示一次标准化后的模型调用元数据记录。
// 遵循最小元数据原则：不保存任何对话正文、思考正文或工具调用参数。
type RequestRecord struct {
	ID                string   `json:"id"`                // 唯一键：{provider}:{origSessionId}:{stepIndex}
	Timestamp         int64    `json:"timestamp"`         // 请求开始 Unix 毫秒时间戳
	TimeISO           string   `json:"timeIso"`           // RFC3339 原始时间字符串
	Agent             string   `json:"agent"`             // 客户端名称，如 "Antigravity" / "Claude Code" / "Codex"
	SourceLabel       string   `json:"sourceLabel"`       // 数据采集方式，如 "本地会话" / "OTel 遥测"
	RequestModel      string   `json:"requestModel"`      // 请求模型（预留扩展）
	SentModel         string   `json:"sentModel"`         // 发送的基础模型名（去掉推理强度后缀）
	ActualModel       string   `json:"actualModel"`       // 实际记录的完整模型 ID
	ReasoningEffort   string   `json:"reasoningEffort"`   // 推理强度（high / medium / low 等）
	InputTokens       int64    `json:"inputTokens"`       // 非缓存新增输入 Token
	OutputTokens      int64    `json:"outputTokens"`      // 输出 Token
	CacheWrite        int64    `json:"cacheWrite"`        // 缓存写入 Token
	CacheRead         int64    `json:"cacheRead"`         // 缓存读取命中 Token
	CacheHitRate      float64  `json:"cacheHitRate"`      // 缓存命中率 (0~100)
	CostUSD           float64  `json:"costUsd"`           // 按定价表折算的参考费用 (USD)
	SavedCostUSD      float64  `json:"savedCostUsd"`      // 缓存命中带来的参考节省费用 (USD)
	TTFTSeconds       *float64 `json:"ttftSeconds"`       // 首字耗时（秒）；无原生字段时为 nil
	TTFTApprox        bool     `json:"ttftApprox"`        // 首字耗时是否为近似值（OTel 原生值为 false）
	DurationSeconds   *float64 `json:"durationSeconds"`   // 耗时（秒）；OTel 精确值或本地近似估算值
	DurationApprox    bool     `json:"durationApprox"`    // 耗时是否为近似估算值
	TokensPerSec      *float64 `json:"tokensPerSec"`      // 输出速度 (tok/s)
	TelemetryMatched  bool     `json:"telemetryMatched"`  // 是否命中 OTel 精确遥测侧车
	RequestID         string   `json:"requestId,omitempty"` // 上游请求 ID（用于 Claude OTel 1:1 关联）
	RawInputTokens    int64    `json:"-"`                 // 原始未去缓存输入总量（仅内存用于 Codex OTel 对齐）
	Status            string   `json:"status"`            // success / running / error / unknown
	RawStatus         string   `json:"rawStatus"`         // 日志原始状态字符串
	SessionID         string   `json:"sessionId"`         // 归属主会话 ID（子代理记录自动归并至根主会话）
	SessionTitle      string   `json:"sessionTitle"`      // 归属主会话可读名称
	SubagentSessionID string   `json:"subagentSessionId"` // 若来源于子代理，保留原子代理会话 ID
	StepIndex         int      `json:"stepIndex"`         // 原会话内步序
	HasThinking       bool     `json:"hasThinking"`       // 是否包含思考过程
	ThinkingChars     int      `json:"thinkingChars"`     // 思考字符数（仅长度）
	ToolNames         []string `json:"toolNames"`         // 本步调用的工具名称列表（不含参数）
}

// PricingRule 定义单个模型（或模型前缀）的每百万 Token 官方参考单价（USD / 1M tokens）。
type PricingRule struct {
	ModelPattern         string  `json:"modelPattern"`         // 匹配规则（最长前缀优先）
	DisplayName          string  `json:"displayName"`          // 展示名称
	Provider             string  `json:"provider"`             // 所属厂商：Gemini / Claude / OpenAI / DeepSeek / Qwen
	InputPerMillion      float64 `json:"inputPerMillion"`      // 新增输入单价 ($/1M)
	OutputPerMillion     float64 `json:"outputPerMillion"`     // 输出单价 ($/1M)
	CacheReadPerMillion  float64 `json:"cacheReadPerMillion"`  // 缓存读取单价 ($/1M)
	CacheWritePerMillion float64 `json:"cacheWritePerMillion"` // 缓存写入单价 ($/1M)
	Note                 string  `json:"note"`                 // 定价口径备注
}

// AppConfig 存储用户本地配置，持久化于 ~/.tokenpulse/config.json。
type AppConfig struct {
	AntigravityBrainDir string        `json:"antigravityBrainDir"`
	CodexHomeDir        string        `json:"codexHomeDir"`
	ClaudeProjectsDir   string        `json:"claudeProjectsDir"`
	WatchEnabled        bool          `json:"watchEnabled"`
	Theme               string        `json:"theme"`
	PricingRules        []PricingRule `json:"pricingRules"`
	PricingVersion      int           `json:"pricingVersion"`
	DailyBudgetUSD      float64       `json:"dailyBudgetUsd"`
	CloseToTray         bool          `json:"closeToTray"`
	AutoStart           bool          `json:"autoStart"`
	OtelEnabled         bool          `json:"otelEnabled"`
	OtelPort            int           `json:"otelPort"`
}

// OtelAgentSyncState 描述单个 AI 客户端的 OTel 自动配置与接收状态。
type OtelAgentSyncState struct {
	Agent       string `json:"agent"`       // "Codex" / "Claude Code"
	ConfigPath  string `json:"configPath"`  // 实际配置文件路径
	Status      string `json:"status"`      // configured / skipped_custom / not_installed / disabled / error
	Message     string `json:"message"`     // 中文状态说明
	EventCount  int    `json:"eventCount"`  // 已接收 OTel 性能样本数
	LastEventAt int64  `json:"lastEventAt"` // 最近接收 Unix 毫秒时间戳
}

// OtelStatus 描述本地 OTLP/HTTP 遥测接收器及各客户端自动配置状态。
type OtelStatus struct {
	Enabled      bool                 `json:"enabled"`
	Running      bool                 `json:"running"`
	Endpoint     string               `json:"endpoint"`
	Port         int                  `json:"port"`
	TotalSamples int                  `json:"totalSamples"`
	LastError    string               `json:"lastError"`
	Agents       []OtelAgentSyncState `json:"agents"`
}

// AppInfo 描述构建与开源版本元信息。
type AppInfo struct {
	Version   string `json:"version"`
	Commit    string `json:"commit"`
	BuildDate string `json:"buildDate"`
	RepoURL   string `json:"repoUrl"`
}

type SparkPoint struct {
	Label string  `json:"label"`
	Value float64 `json:"value"`
}

type ModelBreakdown struct {
	Model               string   `json:"model"`
	Agents              []string `json:"agents"`
	Requests            int      `json:"requests"`
	InputTokens         int64    `json:"inputTokens"`
	OutputTokens        int64    `json:"outputTokens"`
	CacheRead           int64    `json:"cacheRead"`
	CacheWrite          int64    `json:"cacheWrite"`
	TotalTokens         int64    `json:"totalTokens"`
	CacheHitRate        float64  `json:"cacheHitRate"`
	CostUSD             float64  `json:"costUsd"`
	SavedCostUSD        float64  `json:"savedCostUsd"`
	SharePercent        float64  `json:"sharePercent"`
	CostSharePercent    float64  `json:"costSharePercent"`
	RequestSharePercent float64  `json:"requestSharePercent"`
}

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

type AgentBreakdown struct {
	Agent        string  `json:"agent"`
	Requests     int     `json:"requests"`
	Sessions     int     `json:"sessions"`
	TotalTokens  int64   `json:"totalTokens"`
	CostUSD      float64 `json:"costUsd"`
	SharePercent float64 `json:"sharePercent"`
}

type TopSessionItem struct {
	SessionID         string  `json:"sessionId"`
	SessionTitle      string  `json:"sessionTitle"`
	Agent             string  `json:"agent"`
	PrimaryModel      string  `json:"primaryModel"`
	RequestCount      int     `json:"requestCount"`
	SubagentCount     int     `json:"subagentCount"`
	PeakContextTokens int64   `json:"peakContextTokens"`
	AvgCacheHitRate   float64 `json:"avgCacheHitRate"`
	TotalCostUSD      float64 `json:"totalCostUsd"`
}

// RollingSlot 表示滚动窗口内一个 15 分钟分桶。
type RollingSlot struct {
	Label       string  `json:"label"`
	EndLabel    string  `json:"endLabel"`
	Requests    int     `json:"requests"`
	TotalTokens int64   `json:"totalTokens"`
	NetTokens   int64   `json:"netTokens"`
	CostUSD     float64 `json:"costUsd"`
}

type RollingWindowStats struct {
	WindowHours     int           `json:"windowHours"`
	Requests        int           `json:"requests"`
	TotalTokens     int64         `json:"totalTokens"`
	InputTokens     int64         `json:"inputTokens"`
	OutputTokens    int64         `json:"outputTokens"`
	CacheRead       int64         `json:"cacheRead"`
	CacheWrite      int64         `json:"cacheWrite"`
	CacheHitRate    float64       `json:"cacheHitRate"`
	CostUSD         float64       `json:"costUsd"`
	SavedCostUSD    float64       `json:"savedCostUsd"`
	TokensPerMin    float64       `json:"tokensPerMin"`
	NetTokensPerMin float64       `json:"netTokensPerMin"`
	ElapsedMinutes  float64       `json:"elapsedMinutes"`
	ActiveSessions  int           `json:"activeSessions"`
	LastRequestUnix int64         `json:"lastRequestUnix"`
	PeakSlotTokens  int64         `json:"peakSlotTokens"`
	TopModel        string        `json:"topModel"`
	Buckets         []RollingSlot `json:"buckets"`
}

type DataSourceStatus struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Mode          string `json:"mode"`
	Status        string `json:"status"`
	Path          string `json:"path"`
	FileCount     int    `json:"fileCount"`
	RecordCount   int    `json:"recordCount"`
	LastSyncUnix  int64  `json:"lastSyncUnix"`
	ComplianceTag string `json:"complianceTag"`
}

type DashboardStats struct {
	RangeKey            string             `json:"rangeKey"`
	SelectedAgent       string             `json:"selectedAgent"`
	AllRequestsCount    int                `json:"allRequestsCount"`
	WatchActive         bool               `json:"watchActive"`
	UptimeSeconds       int64              `json:"uptimeSeconds"`
	TotalRequests       int                `json:"totalRequests"`
	ActiveSessions      int                `json:"activeSessions"`
	TotalInputTokens    int64              `json:"totalInputTokens"`
	TotalOutputTokens   int64              `json:"totalOutputTokens"`
	TotalCacheWrite     int64              `json:"totalCacheWrite"`
	TotalCacheRead      int64              `json:"totalCacheRead"`
	TotalTokens         int64              `json:"totalTokens"`
	PeakInputTokens     int64              `json:"peakInputTokens"`
	PeakOutputTokens    int64              `json:"peakOutputTokens"`
	PeakContextTokens   int64              `json:"peakContextTokens"`
	AvgCacheHitRate     float64            `json:"avgCacheHitRate"`
	AvgSpeedTokensPerS  float64            `json:"avgSpeedTokensPerS"`
	AvgDurationSeconds  float64            `json:"avgDurationSeconds"`
	P95DurationSeconds  float64            `json:"p95DurationSeconds"`
	TotalCostUSD        float64            `json:"totalCostUsd"`
	TotalSavedCostUSD   float64            `json:"totalSavedCostUsd"`
	DailyBudgetUSD      float64            `json:"dailyBudgetUsd"`
	InputSparkline      []SparkPoint       `json:"inputSparkline"`
	OutputSparkline     []SparkPoint       `json:"outputSparkline"`
	TimeSeries          []TimeBucket       `json:"timeSeries"`
	Rolling5h           RollingWindowStats `json:"rolling5h"`
	AgentDistributions  []AgentBreakdown   `json:"agentDistributions"`
	TopSessions         []TopSessionItem   `json:"topSessions"`
	ModelDistributions  []ModelBreakdown   `json:"modelDistributions"`
	RecentModels        []string           `json:"recentModels"`
	RecentRequests      []RequestRecord    `json:"recentRequests"`
	DataSources         []DataSourceStatus `json:"dataSources"`
	LastUpdatedUnix     int64              `json:"lastUpdatedUnix"`
}

type SessionStepPoint struct {
	RecordID          string  `json:"recordId"`
	StepIndex         int     `json:"stepIndex"`
	Timestamp         int64   `json:"timestamp"`
	Model             string  `json:"model"`
	InputTokens       int64   `json:"inputTokens"`
	CacheRead         int64   `json:"cacheRead"`
	ContextTotal      int64   `json:"contextTotal"`
	OutputTokens      int64   `json:"outputTokens"`
	CacheHitRate      float64 `json:"cacheHitRate"`
	CostUSD           float64 `json:"costUsd"`
	SubagentSessionID string  `json:"subagentSessionId"`
}

type SessionSummary struct {
	SessionID         string             `json:"sessionId"`
	SessionTitle      string             `json:"sessionTitle"`
	Agent             string             `json:"agent"`
	StartTime         int64              `json:"startTime"`
	LastTime          int64              `json:"lastTime"`
	RequestCount      int                `json:"requestCount"`
	SubagentCount     int                `json:"subagentCount"`
	PrimaryModel      string             `json:"primaryModel"`
	TotalInput        int64              `json:"totalInput"`
	TotalOutput       int64              `json:"totalOutput"`
	TotalCacheRead    int64              `json:"totalCacheRead"`
	PeakContextTokens int64              `json:"peakContextTokens"`
	AvgCacheHitRate   float64            `json:"avgCacheHitRate"`
	TotalCostUSD      float64            `json:"totalCostUsd"`
	Steps             []SessionStepPoint `json:"steps"`
}

type RequestQuery struct {
	RangeKey string `json:"rangeKey"`
	Agent    string `json:"agent"`
	Model    string `json:"model"`
	Search   string `json:"search"`
	Limit    int    `json:"limit"`
	Offset   int    `json:"offset"`
}

type RequestListResult struct {
	Items        []RequestRecord `json:"items"`
	Total        int             `json:"total"`
	Agents       []string        `json:"agents"`
	Models       []string        `json:"models"`
	LastSyncUnix int64           `json:"lastSyncUnix"`
}

type FileParseState struct {
	Path      string
	Size      int64
	ModTime   time.Time
	LineCount int
}
