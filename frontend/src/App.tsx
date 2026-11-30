import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import {
  forceRefresh,
  getAppInfo,
  getConfig,
  getDashboardStats,
  onDataUpdated,
  saveConfig,
  toggleWatch,
} from './lib/bridge';
import { DashboardPage } from './pages/DashboardPage';
import { ModelsPage } from './pages/ModelsPage';
import { PricingPage } from './pages/PricingPage';
import { RequestsPage } from './pages/RequestsPage';
import { SessionsPage } from './pages/SessionsPage';
import { SourcesPage } from './pages/SourcesPage';
import type { AppConfig, DashboardStats, NavPage, RangeKey } from './types/api';

const emptyStats: DashboardStats = {
  rangeKey: 'all',
  selectedAgent: '',
  allRequestsCount: 0,
  watchActive: true,
  uptimeSeconds: 0,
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
  lastUpdatedUnix: 0,
};

export function App() {
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [focusSessionId, setFocusSessionId] = useState<string>('');
  const [focusModel, setFocusModel] = useState<string>('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [rangeKey, setRangeKey] = useState<RangeKey>('all');
  const [selectedAgent, setSelectedAgent] = useState<string>('');
  const [stats, setStats] = useState<DashboardStats>(emptyStats);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [appVersion, setAppVersion] = useState<string>('v0.2.4');
  const [darkMode, setDarkMode] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    void getAppInfo().then((info) => {
      if (info?.version) setAppVersion(info.version);
    });
    void getConfig().then((cfg) => {
      if (cfg) {
        setConfig(cfg);
        setDarkMode(cfg.theme === 'dark');
      }
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    let alive = true;
    void getDashboardStats(rangeKey, selectedAgent).then((s) => {
      if (alive) setStats(s);
    });
    return () => {
      alive = false;
    };
  }, [rangeKey, selectedAgent, refreshTick]);

  useEffect(() => {
    return onDataUpdated(() => {
      setRefreshTick((t) => t + 1);
    });
  }, []);

  const handleToggleCollapse = useCallback(() => {
    setSidebarCollapsed((c) => !c);
  }, []);

  const handleToggleWatch = useCallback(async (enabled: boolean) => {
    const next = await toggleWatch(enabled);
    setStats((prev) => ({ ...prev, watchActive: next }));
  }, []);

  const handleForceRefresh = useCallback(async () => {
    await forceRefresh();
  }, []);

  const handleToggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const nextDark = !prev;
      setConfig((cur) => {
        if (!cur) return cur;
        const updated: AppConfig = { ...cur, theme: nextDark ? 'dark' : 'light' };
        void saveConfig(updated);
        return updated;
      });
      return nextDark;
    });
  }, []);

  const handleConfigSaved = useCallback((cfg: AppConfig) => {
    setConfig(cfg);
    setRefreshTick((t) => t + 1);
  }, []);

  const handleOpenSession = useCallback((sessionId: string) => {
    setFocusSessionId(sessionId);
    setActivePage('sessions');
  }, []);

  const handleOpenModelRequests = useCallback((model: string) => {
    setFocusModel(model);
    setActivePage('requests');
  }, []);

  const handleSelectNavPage = useCallback((page: NavPage) => {
    if (page === 'requests') {
      setFocusModel('');
    }
    setActivePage(page);
  }, []);

  return (
    <div
      style={{ backgroundColor: 'var(--tp-canvas-bg)' }}
      className="h-screen w-screen flex overflow-hidden"
    >
      <Sidebar
        activePage={activePage}
        onSelectPage={handleSelectNavPage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
        totalRequests={stats.allRequestsCount || stats.totalRequests}
        watchActive={stats.watchActive}
        appVersion={appVersion}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <TitleBar
          alwaysOnTop={alwaysOnTop}
          onAlwaysOnTopChange={setAlwaysOnTop}
        />

        <main className="flex-1 min-h-0 overflow-hidden">
          {activePage === 'dashboard' && (
            <DashboardPage
              stats={stats}
              rangeKey={rangeKey}
              onRangeChange={setRangeKey}
              selectedAgent={selectedAgent}
              onSelectAgent={setSelectedAgent}
              onToggleWatch={(v) => void handleToggleWatch(v)}
              darkMode={darkMode}
              onToggleDarkMode={handleToggleDarkMode}
              onNavigate={setActivePage}
              onOpenSession={handleOpenSession}
            />
          )}
          {activePage === 'requests' && (
            <RequestsPage
              rangeKey={rangeKey}
              onRangeChange={setRangeKey}
              refreshTick={refreshTick}
              watchActive={stats.watchActive}
              initialModel={focusModel}
            />
          )}
          {activePage === 'sessions' && (
            <SessionsPage
              rangeKey={rangeKey}
              refreshTick={refreshTick}
              initialSessionId={focusSessionId}
            />
          )}
          {activePage === 'models' && (
            <ModelsPage
              stats={stats}
              rangeKey={rangeKey}
              onRangeChange={setRangeKey}
              selectedAgent={selectedAgent}
              onSelectAgent={setSelectedAgent}
              onOpenModelRequests={handleOpenModelRequests}
            />
          )}
          {activePage === 'pricing' && (
            <PricingPage config={config} onConfigSaved={handleConfigSaved} />
          )}
          {activePage === 'sources' && (
            <SourcesPage
              stats={stats}
              config={config}
              onConfigSaved={handleConfigSaved}
              onForceRefresh={() => void handleForceRefresh()}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
