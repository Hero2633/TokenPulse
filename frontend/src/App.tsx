import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import {
  forceRefresh,
  getConfig,
  getDashboardStats,
  onDataUpdated,
  saveConfig,
  toggleWatch,
} from './lib/bridge';
import { DashboardPage } from './pages/DashboardPage';
import { PricingPage } from './pages/PricingPage';
import { RequestsPage } from './pages/RequestsPage';
import { SessionsPage } from './pages/SessionsPage';
import { SourcesPage } from './pages/SourcesPage';
import type { AppConfig, DashboardStats, NavPage, RangeKey } from './types/api';

const emptyStats: DashboardStats = {
  rangeKey: 'all',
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
  avgCacheHitRate: 0,
  avgSpeedTokensPerS: 0,
  totalCostUsd: 0,
  totalSavedCostUsd: 0,
  dailyBudgetUsd: 5,
  inputSparkline: [],
  outputSparkline: [],
  modelDistributions: [],
  recentModels: [],
  dataSources: [],
  lastUpdatedUnix: 0,
};

export function App() {
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [rangeKey, setRangeKey] = useState<RangeKey>('all');
  const [stats, setStats] = useState<DashboardStats>(emptyStats);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadStats = useCallback(
    async (rk: RangeKey) => {
      const s = await getDashboardStats(rk);
      setStats(s);
    },
    [],
  );

  // 初始化加载配置与统计
  useEffect(() => {
    void getConfig().then((cfg) => {
      if (cfg) {
        setConfig(cfg);
        setDarkMode(cfg.theme === 'dark');
      }
    });
  }, []);

  // 应用深色模式 class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // 随周期变化或后端推送刷新统计
  useEffect(() => {
    void loadStats(rangeKey);
  }, [rangeKey, refreshTick, loadStats]);

  // 订阅后端实时文件监听事件 + 1 秒轻量递增运行时长显示
  useEffect(() => {
    const off = onDataUpdated(() => {
      setRefreshTick((t) => t + 1);
    });
    const timer = window.setInterval(() => {
      setStats((prev) => ({
        ...prev,
        uptimeSeconds: prev.uptimeSeconds + 1,
      }));
    }, 1000);
    return () => {
      off();
      window.clearInterval(timer);
    };
  }, []);

  const handleToggleWatch = async (enabled: boolean) => {
    const next = await toggleWatch(enabled);
    setStats((prev) => ({ ...prev, watchActive: next }));
    setRefreshTick((t) => t + 1);
  };

  const handleForceRefresh = async () => {
    setRefreshing(true);
    try {
      await forceRefresh();
      setRefreshTick((t) => t + 1);
    } finally {
      setTimeout(() => setRefreshing(false), 300);
    }
  };

  const handleToggleDarkMode = async () => {
    const nextDark = !darkMode;
    setDarkMode(nextDark);
    if (config) {
      const nextCfg: AppConfig = { ...config, theme: nextDark ? 'dark' : 'light' };
      setConfig(nextCfg);
      await saveConfig(nextCfg);
    }
  };

  const handleConfigSaved = (cfg: AppConfig) => {
    setConfig(cfg);
    setRefreshTick((t) => t + 1);
  };

  return (
    <div
      style={{ backgroundColor: 'var(--tp-canvas-bg)' }}
      className="h-screen w-screen flex overflow-hidden"
    >
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        totalRequests={stats.totalRequests}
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
              onToggleWatch={(v) => void handleToggleWatch(v)}
              onForceRefresh={() => void handleForceRefresh()}
              refreshing={refreshing}
              darkMode={darkMode}
              onToggleDarkMode={() => void handleToggleDarkMode()}
              onNavigate={setActivePage}
            />
          )}
          {activePage === 'requests' && (
            <RequestsPage
              rangeKey={rangeKey}
              onRangeChange={setRangeKey}
              refreshTick={refreshTick}
              onForceRefresh={() => void handleForceRefresh()}
            />
          )}
          {activePage === 'sessions' && (
            <SessionsPage rangeKey={rangeKey} refreshTick={refreshTick} />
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
