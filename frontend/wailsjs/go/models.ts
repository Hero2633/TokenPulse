export namespace domain {
	
	export class AgentBreakdown {
	    agent: string;
	    requests: number;
	    sessions: number;
	    totalTokens: number;
	    costUsd: number;
	    sharePercent: number;
	
	    static createFrom(source: any = {}) {
	        return new AgentBreakdown(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.requests = source["requests"];
	        this.sessions = source["sessions"];
	        this.totalTokens = source["totalTokens"];
	        this.costUsd = source["costUsd"];
	        this.sharePercent = source["sharePercent"];
	    }
	}
	export class PricingRule {
	    modelPattern: string;
	    displayName: string;
	    provider: string;
	    inputPerMillion: number;
	    outputPerMillion: number;
	    cacheReadPerMillion: number;
	    cacheWritePerMillion: number;
	    note: string;
	
	    static createFrom(source: any = {}) {
	        return new PricingRule(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.modelPattern = source["modelPattern"];
	        this.displayName = source["displayName"];
	        this.provider = source["provider"];
	        this.inputPerMillion = source["inputPerMillion"];
	        this.outputPerMillion = source["outputPerMillion"];
	        this.cacheReadPerMillion = source["cacheReadPerMillion"];
	        this.cacheWritePerMillion = source["cacheWritePerMillion"];
	        this.note = source["note"];
	    }
	}
	export class AppConfig {
	    antigravityBrainDir: string;
	    codexHomeDir: string;
	    claudeProjectsDir: string;
	    watchEnabled: boolean;
	    theme: string;
	    pricingRules: PricingRule[];
	    pricingVersion: number;
	    dailyBudgetUsd: number;
	    closeToTray: boolean;
	    autoStart: boolean;
	    otelEnabled: boolean;
	    otelPort: number;
	
	    static createFrom(source: any = {}) {
	        return new AppConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.antigravityBrainDir = source["antigravityBrainDir"];
	        this.codexHomeDir = source["codexHomeDir"];
	        this.claudeProjectsDir = source["claudeProjectsDir"];
	        this.watchEnabled = source["watchEnabled"];
	        this.theme = source["theme"];
	        this.pricingRules = this.convertValues(source["pricingRules"], PricingRule);
	        this.pricingVersion = source["pricingVersion"];
	        this.dailyBudgetUsd = source["dailyBudgetUsd"];
	        this.closeToTray = source["closeToTray"];
	        this.autoStart = source["autoStart"];
	        this.otelEnabled = source["otelEnabled"];
	        this.otelPort = source["otelPort"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AppInfo {
	    version: string;
	    commit: string;
	    buildDate: string;
	    repoUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new AppInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.commit = source["commit"];
	        this.buildDate = source["buildDate"];
	        this.repoUrl = source["repoUrl"];
	    }
	}
	export class DataSourceStatus {
	    id: string;
	    name: string;
	    mode: string;
	    status: string;
	    path: string;
	    fileCount: number;
	    recordCount: number;
	    lastSyncUnix: number;
	    complianceTag: string;
	
	    static createFrom(source: any = {}) {
	        return new DataSourceStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.mode = source["mode"];
	        this.status = source["status"];
	        this.path = source["path"];
	        this.fileCount = source["fileCount"];
	        this.recordCount = source["recordCount"];
	        this.lastSyncUnix = source["lastSyncUnix"];
	        this.complianceTag = source["complianceTag"];
	    }
	}
	export class RequestRecord {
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
	    ttftSeconds?: number;
	    ttftApprox: boolean;
	    durationSeconds?: number;
	    durationApprox: boolean;
	    tokensPerSec?: number;
	    telemetryMatched: boolean;
	    requestId?: string;
	    status: string;
	    rawStatus: string;
	    sessionId: string;
	    sessionTitle: string;
	    subagentSessionId: string;
	    stepIndex: number;
	    hasThinking: boolean;
	    thinkingChars: number;
	    toolNames: string[];
	
	    static createFrom(source: any = {}) {
	        return new RequestRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.timestamp = source["timestamp"];
	        this.timeIso = source["timeIso"];
	        this.agent = source["agent"];
	        this.sourceLabel = source["sourceLabel"];
	        this.requestModel = source["requestModel"];
	        this.sentModel = source["sentModel"];
	        this.actualModel = source["actualModel"];
	        this.reasoningEffort = source["reasoningEffort"];
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cacheWrite = source["cacheWrite"];
	        this.cacheRead = source["cacheRead"];
	        this.cacheHitRate = source["cacheHitRate"];
	        this.costUsd = source["costUsd"];
	        this.savedCostUsd = source["savedCostUsd"];
	        this.ttftSeconds = source["ttftSeconds"];
	        this.ttftApprox = source["ttftApprox"];
	        this.durationSeconds = source["durationSeconds"];
	        this.durationApprox = source["durationApprox"];
	        this.tokensPerSec = source["tokensPerSec"];
	        this.telemetryMatched = source["telemetryMatched"];
	        this.requestId = source["requestId"];
	        this.status = source["status"];
	        this.rawStatus = source["rawStatus"];
	        this.sessionId = source["sessionId"];
	        this.sessionTitle = source["sessionTitle"];
	        this.subagentSessionId = source["subagentSessionId"];
	        this.stepIndex = source["stepIndex"];
	        this.hasThinking = source["hasThinking"];
	        this.thinkingChars = source["thinkingChars"];
	        this.toolNames = source["toolNames"];
	    }
	}
	export class ModelBreakdown {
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
	
	    static createFrom(source: any = {}) {
	        return new ModelBreakdown(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.model = source["model"];
	        this.agents = source["agents"];
	        this.requests = source["requests"];
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cacheRead = source["cacheRead"];
	        this.cacheWrite = source["cacheWrite"];
	        this.totalTokens = source["totalTokens"];
	        this.cacheHitRate = source["cacheHitRate"];
	        this.costUsd = source["costUsd"];
	        this.savedCostUsd = source["savedCostUsd"];
	        this.sharePercent = source["sharePercent"];
	        this.costSharePercent = source["costSharePercent"];
	        this.requestSharePercent = source["requestSharePercent"];
	    }
	}
	export class TopSessionItem {
	    sessionId: string;
	    sessionTitle: string;
	    agent: string;
	    primaryModel: string;
	    requestCount: number;
	    subagentCount: number;
	    peakContextTokens: number;
	    avgCacheHitRate: number;
	    totalCostUsd: number;
	
	    static createFrom(source: any = {}) {
	        return new TopSessionItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.sessionTitle = source["sessionTitle"];
	        this.agent = source["agent"];
	        this.primaryModel = source["primaryModel"];
	        this.requestCount = source["requestCount"];
	        this.subagentCount = source["subagentCount"];
	        this.peakContextTokens = source["peakContextTokens"];
	        this.avgCacheHitRate = source["avgCacheHitRate"];
	        this.totalCostUsd = source["totalCostUsd"];
	    }
	}
	export class RollingSlot {
	    label: string;
	    endLabel: string;
	    requests: number;
	    totalTokens: number;
	    netTokens: number;
	    costUsd: number;
	
	    static createFrom(source: any = {}) {
	        return new RollingSlot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.endLabel = source["endLabel"];
	        this.requests = source["requests"];
	        this.totalTokens = source["totalTokens"];
	        this.netTokens = source["netTokens"];
	        this.costUsd = source["costUsd"];
	    }
	}
	export class RollingWindowStats {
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
	
	    static createFrom(source: any = {}) {
	        return new RollingWindowStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.windowHours = source["windowHours"];
	        this.requests = source["requests"];
	        this.totalTokens = source["totalTokens"];
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cacheRead = source["cacheRead"];
	        this.cacheWrite = source["cacheWrite"];
	        this.cacheHitRate = source["cacheHitRate"];
	        this.costUsd = source["costUsd"];
	        this.savedCostUsd = source["savedCostUsd"];
	        this.tokensPerMin = source["tokensPerMin"];
	        this.netTokensPerMin = source["netTokensPerMin"];
	        this.elapsedMinutes = source["elapsedMinutes"];
	        this.activeSessions = source["activeSessions"];
	        this.lastRequestUnix = source["lastRequestUnix"];
	        this.peakSlotTokens = source["peakSlotTokens"];
	        this.topModel = source["topModel"];
	        this.buckets = this.convertValues(source["buckets"], RollingSlot);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TimeBucket {
	    key: string;
	    label: string;
	    inputTokens: number;
	    outputTokens: number;
	    cacheRead: number;
	    cacheWrite: number;
	    totalTokens: number;
	    costUsd: number;
	    requests: number;
	
	    static createFrom(source: any = {}) {
	        return new TimeBucket(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.label = source["label"];
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cacheRead = source["cacheRead"];
	        this.cacheWrite = source["cacheWrite"];
	        this.totalTokens = source["totalTokens"];
	        this.costUsd = source["costUsd"];
	        this.requests = source["requests"];
	    }
	}
	export class SparkPoint {
	    label: string;
	    value: number;
	
	    static createFrom(source: any = {}) {
	        return new SparkPoint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.value = source["value"];
	    }
	}
	export class DashboardStats {
	    rangeKey: string;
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
	
	    static createFrom(source: any = {}) {
	        return new DashboardStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rangeKey = source["rangeKey"];
	        this.selectedAgent = source["selectedAgent"];
	        this.allRequestsCount = source["allRequestsCount"];
	        this.watchActive = source["watchActive"];
	        this.uptimeSeconds = source["uptimeSeconds"];
	        this.totalRequests = source["totalRequests"];
	        this.activeSessions = source["activeSessions"];
	        this.totalInputTokens = source["totalInputTokens"];
	        this.totalOutputTokens = source["totalOutputTokens"];
	        this.totalCacheWrite = source["totalCacheWrite"];
	        this.totalCacheRead = source["totalCacheRead"];
	        this.totalTokens = source["totalTokens"];
	        this.peakInputTokens = source["peakInputTokens"];
	        this.peakOutputTokens = source["peakOutputTokens"];
	        this.peakContextTokens = source["peakContextTokens"];
	        this.avgCacheHitRate = source["avgCacheHitRate"];
	        this.avgSpeedTokensPerS = source["avgSpeedTokensPerS"];
	        this.avgDurationSeconds = source["avgDurationSeconds"];
	        this.p95DurationSeconds = source["p95DurationSeconds"];
	        this.totalCostUsd = source["totalCostUsd"];
	        this.totalSavedCostUsd = source["totalSavedCostUsd"];
	        this.dailyBudgetUsd = source["dailyBudgetUsd"];
	        this.inputSparkline = this.convertValues(source["inputSparkline"], SparkPoint);
	        this.outputSparkline = this.convertValues(source["outputSparkline"], SparkPoint);
	        this.timeSeries = this.convertValues(source["timeSeries"], TimeBucket);
	        this.rolling5h = this.convertValues(source["rolling5h"], RollingWindowStats);
	        this.agentDistributions = this.convertValues(source["agentDistributions"], AgentBreakdown);
	        this.topSessions = this.convertValues(source["topSessions"], TopSessionItem);
	        this.modelDistributions = this.convertValues(source["modelDistributions"], ModelBreakdown);
	        this.recentModels = source["recentModels"];
	        this.recentRequests = this.convertValues(source["recentRequests"], RequestRecord);
	        this.dataSources = this.convertValues(source["dataSources"], DataSourceStatus);
	        this.lastUpdatedUnix = source["lastUpdatedUnix"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class OtelAgentSyncState {
	    agent: string;
	    configPath: string;
	    status: string;
	    message: string;
	    eventCount: number;
	    lastEventAt: number;
	
	    static createFrom(source: any = {}) {
	        return new OtelAgentSyncState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.configPath = source["configPath"];
	        this.status = source["status"];
	        this.message = source["message"];
	        this.eventCount = source["eventCount"];
	        this.lastEventAt = source["lastEventAt"];
	    }
	}
	export class OtelStatus {
	    enabled: boolean;
	    running: boolean;
	    endpoint: string;
	    port: number;
	    totalSamples: number;
	    lastError: string;
	    agents: OtelAgentSyncState[];
	
	    static createFrom(source: any = {}) {
	        return new OtelStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.running = source["running"];
	        this.endpoint = source["endpoint"];
	        this.port = source["port"];
	        this.totalSamples = source["totalSamples"];
	        this.lastError = source["lastError"];
	        this.agents = this.convertValues(source["agents"], OtelAgentSyncState);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class RequestListResult {
	    items: RequestRecord[];
	    total: number;
	    agents: string[];
	    models: string[];
	    lastSyncUnix: number;
	
	    static createFrom(source: any = {}) {
	        return new RequestListResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.items = this.convertValues(source["items"], RequestRecord);
	        this.total = source["total"];
	        this.agents = source["agents"];
	        this.models = source["models"];
	        this.lastSyncUnix = source["lastSyncUnix"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RequestQuery {
	    rangeKey: string;
	    agent: string;
	    model: string;
	    search: string;
	    limit: number;
	    offset: number;
	
	    static createFrom(source: any = {}) {
	        return new RequestQuery(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rangeKey = source["rangeKey"];
	        this.agent = source["agent"];
	        this.model = source["model"];
	        this.search = source["search"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	
	
	
	export class SessionStepPoint {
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
	    subagentSessionId: string;
	
	    static createFrom(source: any = {}) {
	        return new SessionStepPoint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.recordId = source["recordId"];
	        this.stepIndex = source["stepIndex"];
	        this.timestamp = source["timestamp"];
	        this.model = source["model"];
	        this.inputTokens = source["inputTokens"];
	        this.cacheRead = source["cacheRead"];
	        this.contextTotal = source["contextTotal"];
	        this.outputTokens = source["outputTokens"];
	        this.cacheHitRate = source["cacheHitRate"];
	        this.costUsd = source["costUsd"];
	        this.subagentSessionId = source["subagentSessionId"];
	    }
	}
	export class SessionSummary {
	    sessionId: string;
	    sessionTitle: string;
	    agent: string;
	    startTime: number;
	    lastTime: number;
	    requestCount: number;
	    subagentCount: number;
	    primaryModel: string;
	    totalInput: number;
	    totalOutput: number;
	    totalCacheRead: number;
	    peakContextTokens: number;
	    avgCacheHitRate: number;
	    totalCostUsd: number;
	    steps: SessionStepPoint[];
	
	    static createFrom(source: any = {}) {
	        return new SessionSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.sessionTitle = source["sessionTitle"];
	        this.agent = source["agent"];
	        this.startTime = source["startTime"];
	        this.lastTime = source["lastTime"];
	        this.requestCount = source["requestCount"];
	        this.subagentCount = source["subagentCount"];
	        this.primaryModel = source["primaryModel"];
	        this.totalInput = source["totalInput"];
	        this.totalOutput = source["totalOutput"];
	        this.totalCacheRead = source["totalCacheRead"];
	        this.peakContextTokens = source["peakContextTokens"];
	        this.avgCacheHitRate = source["avgCacheHitRate"];
	        this.totalCostUsd = source["totalCostUsd"];
	        this.steps = this.convertValues(source["steps"], SessionStepPoint);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	

}

export namespace options {
	
	export class SecondInstanceData {
	    Args: string[];
	    WorkingDirectory: string;
	
	    static createFrom(source: any = {}) {
	        return new SecondInstanceData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Args = source["Args"];
	        this.WorkingDirectory = source["WorkingDirectory"];
	    }
	}

}

