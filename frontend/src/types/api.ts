export interface RequestRecord {
  id: string;
  timestamp: number;
  timeIso: string;
  agent: string;
  sourceLabel: string;
  requestModel: string;
  sentModel: string;
  actualModel: string;
  reasoningEffort: string;
  inputTokens: number;
  outputTokens: number;
  cacheWrite: number;
  cacheRead: number;
  cacheHitRate: number;
  costUsd: number;
  savedCostUsd: number;
  ttftSeconds: number | null;
  ttftApprox?: boolean;
  durationSeconds: number | null;
  durationApprox: boolean;
  tokensPerSec: number | null;
  telemetryMatched?: boolean;
  requestId?: string;
  status: 'success' | 'running' | 'error' | 'unknown' | string;
  rawStatus: string;
  sessionId: string;
  sessionTitle: string;
  subagentSessionId?: string;
  stepIndex: number;
  hasThinking: boolean;
  thinkingChars: number;
  toolNames: string[];
}

export interface PricingRule {
  modelPattern: string;
  displayName: string;
  provider: string;
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion: number;
  cacheWritePerMillion: number;
  note: string;
}

export interface AppConfig {
  antigravityBrainDir: string;
  codexHomeDir: string;
  claudeProjectsDir: string;
  watchEnabled: boolean;
  theme: 'light' | 'dark' | string;
  pricingRules: PricingRule[];
  pricingVersion?: number;
  dailyBudgetUsd: number;
  closeToTray: boolean;
  autoStart: boolean;
  otelEnabled?: boolean;
  otelPort?: number;
}

export interface OtelAgentSyncState {
  agent: string;
  configPath: string;
  status: 'configured' | 'skipped_custom' | 'not_installed' | 'disabled' | 'error' | string;
  message: string;
  eventCount: number;
  lastEventAt: number;
}

export interface OtelStatus {
  enabled: boolean;
  running: boolean;
  endpoint: string;
  port: number;
  totalSamples: number;
  lastError: string;
  agents: OtelAgentSyncState[];
}

export interface AppInfo {
  version: string;
  commit: string;
  buildDate: string;
  repoUrl: string;
}

export interface SparkPoint {
  label: string;
  value: number;
}

export interface ModelBreakdown {
  model: string;
  agents: string[];
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cacheHitRate: number;
  costUsd: number;
  savedCostUsd: number;
  sharePercent: number;
  costSharePercent: number;
  requestSharePercent: number;
}

export interface TimeBucket {
  key: string;
  label: string;
  inputTokens: number;
  outputTokens: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  costUsd: number;
  requests: number;
}

export interface AgentBreakdown {
  agent: string;
  requests: number;
  sessions: number;
  totalTokens: number;
  costUsd: number;
  sharePercent: number;
}

export interface TopSessionItem {
  sessionId: string;
  sessionTitle: string;
  agent: string;
  primaryModel: string;
  requestCount: number;
  subagentCount?: number;
  peakContextTokens: number;
  avgCacheHitRate: number;
  totalCostUsd: number;
}

export interface RollingSlot {
  label: string;
  endLabel: string;
  requests: number;
  totalTokens: number;
  netTokens: number;
  costUsd: number;
}

export interface RollingWindowStats {
  windowHours: number;
  requests: number;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheRead: number;
  cacheWrite: number;
  cacheHitRate: number;
  costUsd: number;
  savedCostUsd: number;
  tokensPerMin: number;
  netTokensPerMin: number;
  elapsedMinutes: number;
  activeSessions: number;
  lastRequestUnix: number;
  peakSlotTokens: number;
  topModel: string;
  buckets: RollingSlot[];
}

export interface DataSourceStatus {
  id: string;
  name: string;
  mode: string;
  status: 'active' | 'paused' | 'standby' | 'not_found' | string;
  path: string;
  fileCount: number;
  recordCount: number;
  lastSyncUnix: number;
  complianceTag: string;
}

export interface DashboardStats {
  rangeKey: RangeKey;
  selectedAgent: string;
  allRequestsCount: number;
  watchActive: boolean;
  uptimeSeconds: number;
  totalRequests: number;
  activeSessions: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheWrite: number;
  totalCacheRead: number;
  totalTokens: number;
  peakInputTokens: number;
  peakOutputTokens: number;
  peakContextTokens: number;
  avgCacheHitRate: number;
  avgSpeedTokensPerS: number;
  avgDurationSeconds: number;
  p95DurationSeconds: number;
  totalCostUsd: number;
  totalSavedCostUsd: number;
  dailyBudgetUsd: number;
  inputSparkline: SparkPoint[];
  outputSparkline: SparkPoint[];
  timeSeries: TimeBucket[];
  rolling5h: RollingWindowStats;
  agentDistributions: AgentBreakdown[];
  topSessions: TopSessionItem[];
  modelDistributions: ModelBreakdown[];
  recentModels: string[];
  recentRequests: RequestRecord[];
  dataSources: DataSourceStatus[];
  lastUpdatedUnix: number;
}

export interface SessionStepPoint {
  recordId: string;
  stepIndex: number;
  timestamp: number;
  model: string;
  inputTokens: number;
  cacheRead: number;
  contextTotal: number;
  outputTokens: number;
  cacheHitRate: number;
  costUsd: number;
  subagentSessionId?: string;
}

export interface SessionSummary {
  sessionId: string;
  sessionTitle: string;
  agent: string;
  startTime: number;
  lastTime: number;
  requestCount: number;
  subagentCount?: number;
  primaryModel: string;
  totalInput: number;
  totalOutput: number;
  totalCacheRead: number;
  peakContextTokens: number;
  avgCacheHitRate: number;
  totalCostUsd: number;
  steps: SessionStepPoint[];
}

export interface RequestQuery {
  rangeKey: RangeKey;
  agent: string;
  model: string;
  search: string;
  limit: number;
  offset: number;
}

export interface RequestListResult {
  items: RequestRecord[];
  total: number;
  agents: string[];
  models: string[];
  lastSyncUnix: number;
}

export type RangeKey = 'today' | '7d' | '30d' | 'all';
export type NavPage = 'dashboard' | 'requests' | 'sessions' | 'models' | 'pricing' | 'sources';
