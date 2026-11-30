import type {
  AppConfig,
  AppInfo,
  DashboardStats,
  OtelStatus,
  RangeKey,
  RequestListResult,
  RequestQuery,
  RequestRecord,
  SessionSummary,
} from '../types/api';

interface BackendService {
  GetAppInfo(): Promise<AppInfo>;
  GetDashboardStats(rangeKey: string, agent: string): Promise<DashboardStats>;
  QueryRequests(q: RequestQuery): Promise<RequestListResult>;
  GetSessions(rangeKey: string): Promise<SessionSummary[]>;
  GetRequestByID(id: string): Promise<RequestRecord | null>;
  GetConfig(): Promise<AppConfig>;
  SaveConfig(cfg: AppConfig): Promise<void>;
  ResetDefaultPricing(): Promise<AppConfig>;
  SetAutoStart(enabled: boolean): Promise<boolean>;
  SetCloseToTray(enabled: boolean): Promise<boolean>;
  GetOtelStatus(): Promise<OtelStatus>;
  SetOtelConfig(enabled: boolean, port: number): Promise<OtelStatus>;
  ResyncOtelAgentConfigs(): Promise<OtelStatus>;
  ToggleWatch(enabled: boolean): Promise<boolean>;
  ForceRefresh(): Promise<void>;
  SelectBrainDirectory(): Promise<string>;
  SelectDirectory(kind: 'antigravity' | 'codex' | 'claude'): Promise<string>;
  WindowToggleAlwaysOnTop(): Promise<boolean>;
  WindowMinimize(): Promise<void>;
  WindowToggleMaximize(): Promise<void>;
  WindowClose(): Promise<void>;
}

declare global {
  interface Window {
    go?: {
      app?: {
        Service?: BackendService;
      };
      main?: {
        App?: BackendService;
      };
    };
    runtime?: {
      EventsOnMultiple?(
        eventName: string,
        callback: (...data: unknown[]) => void,
        maxCallbacks: number,
      ): () => void;
      EventsOn?(eventName: string, callback: (...data: unknown[]) => void): () => void;
    };
  }
}

function getApp(): BackendService | undefined {
  return window.go?.app?.Service ?? window.go?.main?.App;
}

export const isWailsEnv = () => Boolean(getApp());

export async function getAppInfo(): Promise<AppInfo | null> {
  const app = getApp();
  if (!app) return null;
  return app.GetAppInfo();
}

export async function getDashboardStats(
  rangeKey: RangeKey,
  agent = '',
): Promise<DashboardStats> {
  const app = getApp();
  if (!app) {
    return {
      rangeKey,
      selectedAgent: agent,
      allRequestsCount: 0,
      watchActive: true,
      uptimeSeconds: 120,
      totalRequests: 0,
      activeSessions: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheWrite: 0,
      totalCacheRead: 0,
      totalTokens: 0,
      peakInputTokens: 0,
      peakOutputTokens: 0,
      peakContextTokens: 0,
      avgCacheHitRate: 0,
      avgSpeedTokensPerS: 0,
      avgDurationSeconds: 0,
      p95DurationSeconds: 0,
      totalCostUsd: 0,
      totalSavedCostUsd: 0,
      dailyBudgetUsd: 5,
      inputSparkline: [],
      outputSparkline: [],
      timeSeries: [],
      rolling5h: {
        windowHours: 5,
        requests: 0,
        totalTokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheRead: 0,
        costUsd: 0,
        tokensPerMin: 0,
        netTokensPerMin: 0,
        elapsedMinutes: 0,
        cacheWrite: 0,
        cacheHitRate: 0,
        savedCostUsd: 0,
        activeSessions: 0,
        lastRequestUnix: 0,
        peakSlotTokens: 0,
        topModel: '',
        buckets: [],
      },
      agentDistributions: [],
      topSessions: [],
      modelDistributions: [],
      recentModels: [],
      recentRequests: [],
      dataSources: [],
      lastUpdatedUnix: Date.now(),
    };
  }
  return app.GetDashboardStats(rangeKey, agent);
}

export async function queryRequests(q: RequestQuery): Promise<RequestListResult> {
  const app = getApp();
  if (!app) {
    return { items: [], total: 0, agents: [], models: [], lastSyncUnix: Date.now() };
  }
  return app.QueryRequests(q);
}

export async function getSessions(rangeKey: RangeKey): Promise<SessionSummary[]> {
  const app = getApp();
  if (!app) return [];
  return (await app.GetSessions(rangeKey)) ?? [];
}

export async function getRequestByID(id: string): Promise<RequestRecord | null> {
  const app = getApp();
  if (!app) return null;
  return app.GetRequestByID(id);
}

export async function getConfig(): Promise<AppConfig | null> {
  const app = getApp();
  if (!app) return null;
  return app.GetConfig();
}

export async function saveConfig(cfg: AppConfig): Promise<void> {
  const app = getApp();
  if (!app) return;
  return app.SaveConfig(cfg);
}

export async function resetDefaultPricing(): Promise<AppConfig | null> {
  const app = getApp();
  if (!app) return null;
  return app.ResetDefaultPricing();
}

export async function setAutoStart(enabled: boolean): Promise<boolean> {
  const app = getApp();
  if (!app) return enabled;
  return app.SetAutoStart(enabled);
}

export async function setCloseToTray(enabled: boolean): Promise<boolean> {
  const app = getApp();
  if (!app) return enabled;
  return app.SetCloseToTray(enabled);
}

export async function getOtelStatus(): Promise<OtelStatus | null> {
  const app = getApp();
  if (!app?.GetOtelStatus) return null;
  return app.GetOtelStatus();
}

export async function setOtelConfig(enabled: boolean, port: number): Promise<OtelStatus | null> {
  const app = getApp();
  if (!app?.SetOtelConfig) return null;
  return app.SetOtelConfig(enabled, port);
}

export async function resyncOtelAgentConfigs(): Promise<OtelStatus | null> {
  const app = getApp();
  if (!app?.ResyncOtelAgentConfigs) return null;
  return app.ResyncOtelAgentConfigs();
}

export async function toggleWatch(enabled: boolean): Promise<boolean> {
  const app = getApp();
  if (!app) return enabled;
  return app.ToggleWatch(enabled);
}

export async function forceRefresh(): Promise<void> {
  const app = getApp();
  if (!app) return;
  return app.ForceRefresh();
}

export async function selectBrainDirectory(): Promise<string> {
  const app = getApp();
  if (!app) return '';
  return app.SelectBrainDirectory();
}

export async function selectDirectory(kind: 'antigravity' | 'codex' | 'claude'): Promise<string> {
  const app = getApp();
  if (!app) return '';
  return app.SelectDirectory(kind);
}

export async function windowToggleAlwaysOnTop(): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  return app.WindowToggleAlwaysOnTop();
}

export async function windowMinimize(): Promise<void> {
  await getApp()?.WindowMinimize();
}

export async function windowToggleMaximize(): Promise<void> {
  await getApp()?.WindowToggleMaximize();
}

export async function windowClose(): Promise<void> {
  await getApp()?.WindowClose();
}

export function onDataUpdated(handler: () => void): () => void {
  // Wails v2 运行时原生暴露 window.runtime.EventsOnMultiple(eventName, cb, -1)
  if (window.runtime?.EventsOnMultiple) {
    return window.runtime.EventsOnMultiple('tokenpulse:updated', handler, -1);
  }
  if (window.runtime?.EventsOn) {
    return window.runtime.EventsOn('tokenpulse:updated', handler);
  }
  return () => {};
}
