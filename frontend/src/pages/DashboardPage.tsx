import {
  Activity,
  ChevronRight,
  Clock,
  Coins,
  Flame,
  Layers,
  Moon,
  Pause,
  Play,
  Sparkles,
  Sun,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import { OverviewTrendChart } from '../components/OverviewTrendChart';
import { TokenSplitDonut } from '../components/TokenSplitDonut';
import {
  formatCost,
  formatDuration,
  formatPercent,
  formatTokensCompact,
  getCacheHitStyle,
  shortSessionId,
} from '../lib/format';
import type { DashboardStats, NavPage, RangeKey } from '../types/api';

interface DashboardPageProps {
  stats: DashboardStats;
  rangeKey: RangeKey;
  onRangeChange: (r: RangeKey) => void;
  selectedAgent: string;
  onSelectAgent: (agent: string) => void;
  onToggleWatch: (enabled: boolean) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onNavigate: (page: NavPage) => void;
  onOpenSession: (sessionId: string) => void;
}

const rangeOptions: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近7天' },
  { key: '30d', label: '近30天' },
  { key: 'all', label: '全部' },
];

const modelColors = ['#007AFF', '#6366F1', '#10B981', '#0EA5E9', '#F59E0B'];
const knownAgentOrder = ['Antigravity', 'Codex', 'Claude Code'];
type HomeModelSort = 'cost' | 'tokens' | 'requests';

/**
 * 首页总览（支持按全部或单个 Agent 独立切换观测）：
 * 1. 顶部控制带 & Agent 维度切换胶囊栏
 * 2. 核心 4 KPI 总览条（参考费用 & 节省 / 总 Token 吞吐 / 缓存命中率分级 / 请求量与平均·P95耗时）
 * 3. 主可视化 8/4 区：左「按小时/按天消耗趋势（Token/费用/请求三口径）」+ 右「Token 构成环图 & 近5小时滚动窗口」
 * 4. 多维排行 7/5 区：左「高消耗 Top 会话（点击直达）」+ 右「模型消耗排行 & Agent 工具分布（点击切换视角）」
 */
export const DashboardPage = memo(function DashboardPage({
  stats,
  rangeKey,
  onRangeChange,
  selectedAgent,
  onSelectAgent,
  onToggleWatch,
  darkMode,
  onToggleDarkMode,
  onNavigate,
  onOpenSession,
}: DashboardPageProps) {
  const [modelSort, setModelSort] = useState<HomeModelSort>('cost');
  const hitStyle = getCacheHitStyle(stats.avgCacheHitRate);

  const rankedModels = useMemo(() => {
    const list = [...stats.modelDistributions];
    list.sort((a, b) => {
      if (modelSort === 'tokens') return b.totalTokens - a.totalTokens;
      if (modelSort === 'requests') return b.requests - a.requests;
      return b.costUsd - a.costUsd;
    });
    return list.slice(0, 5);
  }, [stats.modelDistributions, modelSort]);
  const budgetPct =
    stats.dailyBudgetUsd > 0
      ? Math.min(100, (stats.totalCostUsd / stats.dailyBudgetUsd) * 100)
      : 0;
  const granularityLabel = rangeKey === 'today' ? '按小时' : '按日';

  // 合并当前时间范围分布与活跃数据源，保持 Antigravity / Codex / Claude Code 稳定排序
  const agentTabs = useMemo(() => {
    const map = new Map<string, { name: string; sessions: number; requests: number }>();
    for (const ab of stats.agentDistributions) {
      map.set(ab.agent, {
        name: ab.agent,
        sessions: ab.sessions,
        requests: ab.requests,
      });
    }
    for (const ds of stats.dataSources) {
      if ((ds.status === 'active' || ds.recordCount > 0) && !map.has(ds.name)) {
        map.set(ds.name, { name: ds.name, sessions: 0, requests: 0 });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const ia = knownAgentOrder.indexOf(a.name);
      const ib = knownAgentOrder.indexOf(b.name);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [stats.agentDistributions, stats.dataSources]);

  const totalRangeRequests = useMemo(
    () => stats.agentDistributions.reduce((sum, a) => sum + a.requests, 0),
    [stats.agentDistributions],
  );

  return (
    <div className="h-full overflow-y-auto px-7 pb-8 pt-1 space-y-4">
      {/* 顶部控制带 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)] inline-flex items-center gap-2.5">
            {selectedAgent ? (
              <>
                <AgentIcon agent={selectedAgent} size={22} />
                <span>{selectedAgent} 总览</span>
              </>
            ) : (
              '总览'
            )}
          </h1>

          <button
            type="button"
            onClick={() => onToggleWatch(!stats.watchActive)}
            title={stats.watchActive ? '点击暂停实时监听' : '点击恢复实时监听'}
            className="h-8 pl-2 pr-3 rounded-full bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] flex items-center gap-2 text-[12.5px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-accent)]/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-1">
              {(stats.dataSources.some((d) => d.status === 'active')
                ? stats.dataSources.filter((d) => d.status === 'active')
                : [{ id: 'antigravity', name: 'Antigravity' }]
              ).map((ds) => (
                <AgentIcon key={ds.id} agent={ds.name} size={16} />
              ))}
            </div>
            <span>
              {stats.dataSources.filter((d) => d.status === 'active').length > 1
                ? `${stats.dataSources.filter((d) => d.status === 'active').length} 个工具`
                : 'Antigravity'}
            </span>
            <span className="h-3.5 w-[1px] bg-[var(--tp-divider)]" />
            <span className="inline-flex items-center gap-1 text-[11.5px]">
              {stats.watchActive ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse-dot" />
                  <span className="text-emerald-600 dark:text-emerald-400">实时同步</span>
                  <Pause className="w-3 h-3 text-[var(--tp-text-muted)] ml-0.5" />
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span className="text-[var(--tp-text-muted)]">已暂停</span>
                  <Play className="w-3 h-3 text-[var(--tp-accent)] ml-0.5" />
                </>
              )}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] p-0.5 rounded-xl">
            {rangeOptions.map((opt) => {
              const active = rangeKey === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onRangeChange(opt.key)}
                  style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                  className={`h-8 px-3 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            title={darkMode ? '切换浅色外观' : '切换深色外观'}
            className="w-9 h-9 rounded-xl bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Agent 切换分段胶囊栏 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap items-center gap-1 bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => onSelectAgent('')}
            style={selectedAgent === '' ? { backgroundColor: 'var(--tp-accent)' } : undefined}
            className={`h-8 px-3.5 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              selectedAgent === ''
                ? 'text-white'
                : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)]'
            }`}
          >
            <span>全部 Agent</span>
            <span
              className={`text-[11px] tabular-nums px-1.5 py-0.2 rounded-full ${
                selectedAgent === ''
                  ? 'bg-white/20 text-white'
                  : 'bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)]'
              }`}
            >
              {totalRangeRequests}
            </span>
          </button>

          {agentTabs.map((ag) => {
            const active = selectedAgent.toLowerCase() === ag.name.toLowerCase();
            return (
              <button
                key={ag.name}
                type="button"
                onClick={() => onSelectAgent(ag.name)}
                style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                className={`h-8 px-3 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-white'
                    : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)]'
                }`}
              >
                <AgentIcon agent={ag.name} size={16} />
                <span>{ag.name}</span>
                <span
                  className={`text-[11px] tabular-nums px-1.5 py-0.2 rounded-full ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)]'
                  }`}
                >
                  {ag.sessions > 0 ? `${ag.sessions} 会话 · ${ag.requests}` : `${ag.requests}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 第 1 层：4 项核心宏观 KPI 总览卡 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. 参考总费用 + 缓存节省 */}
        <div
          onClick={() => onNavigate('pricing')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2.5 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-emerald-500" /> 参考总费用
            </span>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
              已省 {formatCost(stats.totalSavedCostUsd)}
            </span>
          </div>
          <div className="text-[26px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
            {formatCost(stats.totalCostUsd)}
          </div>
          <div className="space-y-1">
            <div className="h-1.5 rounded-full bg-[var(--tp-surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${Math.max(3, budgetPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--tp-text-muted)] tabular-nums">
              <span>预算参考 {formatCost(stats.dailyBudgetUsd)}</span>
              <span>{Math.round(budgetPct)}%</span>
            </div>
          </div>
        </div>

        {/* 2. 总 Token 吞吐 */}
        <div
          onClick={() => onNavigate('requests')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2.5 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#007AFF]" /> 总 Token 吞吐
            </span>
            <span className="text-[11px] text-[var(--tp-text-muted)] tabular-nums">
              峰值 {formatTokensCompact(stats.peakContextTokens)}
            </span>
          </div>
          <div className="text-[26px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
            {formatTokensCompact(stats.totalTokens)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--tp-text-muted)] tabular-nums">
            <span>入 {formatTokensCompact(stats.totalInputTokens)}</span>
            <span>出 {formatTokensCompact(stats.totalOutputTokens)}</span>
            <span>缓 {formatTokensCompact(stats.totalCacheRead)}</span>
          </div>
        </div>

        {/* 3. 缓存命中率（优秀/正常/偏低分级着色） */}
        <div className="bento-card p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-sky-500" /> 缓存命中率
            </span>
            <span className={`px-2 py-0.2 rounded-full text-[11px] font-semibold ${hitStyle.badgeClass}`}>
              {hitStyle.label}
            </span>
          </div>
          <div className={`text-[26px] font-bold tracking-tight leading-none tabular-nums ${hitStyle.textClass}`}>
            {formatPercent(stats.avgCacheHitRate)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--tp-text-muted)] tabular-nums">
            <span>缓存读取 {formatTokensCompact(stats.totalCacheRead)}</span>
            <span>均速 {stats.avgSpeedTokensPerS > 0 ? `≈${Math.round(stats.avgSpeedTokensPerS)} tok/s` : '—'}</span>
          </div>
        </div>

        {/* 4. 请求量与响应耗时（Mean / P95） */}
        <div
          onClick={() => onNavigate('requests')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2.5 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#6366F1]" /> 请求与耗时
            </span>
            <span className="text-[11px] text-[var(--tp-text-muted)] tabular-nums">
              {stats.activeSessions} 个会话
            </span>
          </div>
          <div className="text-[26px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
            {stats.totalRequests.toLocaleString()}
            <span className="ml-1 text-[13px] font-normal text-[var(--tp-text-muted)]">次</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--tp-text-muted)] tabular-nums">
            <span>
              均耗 {stats.avgDurationSeconds > 0 ? formatDuration(stats.avgDurationSeconds, true) : '—'}
            </span>
            <span>
              P95 {stats.p95DurationSeconds > 0 ? formatDuration(stats.p95DurationSeconds, true) : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* 第 2 层：8 / 4 主可视化区（时间序列趋势 + Token 构成环 & 近5h滚动窗口） */}
      <div className="grid grid-cols-12 gap-4">
        <div className="bento-card col-span-12 lg:col-span-8 p-5">
          <OverviewTrendChart
            buckets={stats.timeSeries}
            granularityLabel={granularityLabel}
          />
        </div>

        <div className="col-span-12 lg:col-span-4 flex flex-col gap-4">
          {/* Token 类型构成环图 */}
          <div className="bento-card p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--tp-text-primary)]">
                Token 构成占比
              </h2>
              <span className="text-[11.5px] text-[var(--tp-text-muted)] tabular-nums">
                总计 {formatTokensCompact(stats.totalTokens)}
              </span>
            </div>
            <TokenSplitDonut
              cacheRead={stats.totalCacheRead}
              inputTokens={stats.totalInputTokens}
              outputTokens={stats.totalOutputTokens}
              cacheWrite={stats.totalCacheWrite}
              hitRate={stats.avgCacheHitRate}
              hitLabel={hitStyle.label}
              hitColor={hitStyle.strokeColor}
            />
          </div>

          {/* 近 5 小时滚动配额窗口消耗（展示净消耗速率与透明口径说明） */}
          <div
            className="bento-card p-4 flex-1 flex flex-col justify-between gap-2.5"
            title={
              stats.rolling5h.elapsedMinutes >= 1
                ? `净耗速率 = (新增输入 + 输出) ÷ 活跃时长 ${Math.round(stats.rolling5h.elapsedMinutes)} min；含缓存读取总吞吐速率为 ${formatTokensCompact(stats.rolling5h.tokensPerMin)} tok/min`
                : '统计最近 5 小时滚动窗口内的累计消耗与净耗速率'
            }
          >
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] inline-flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500" />
                近 {stats.rolling5h.windowHours || 5} 小时滚动窗口
              </span>
              <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatCost(stats.rolling5h.costUsd)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 tabular-nums">
              <div className="rounded-xl px-2.5 py-2 bg-[var(--tp-surface-subtle)]">
                <div className="text-[10.5px] text-[var(--tp-text-muted)]">窗口吞吐</div>
                <div className="mt-0.5 text-[14px] font-bold text-[var(--tp-text-primary)]">
                  {formatTokensCompact(stats.rolling5h.totalTokens)}
                </div>
              </div>
              <div className="rounded-xl px-2.5 py-2 bg-[var(--tp-surface-subtle)]">
                <div className="text-[10.5px] text-[var(--tp-text-muted)]">请求次数</div>
                <div className="mt-0.5 text-[14px] font-bold text-[var(--tp-text-primary)]">
                  {stats.rolling5h.requests}
                </div>
              </div>
              <div className="rounded-xl px-2.5 py-2 bg-[var(--tp-surface-subtle)]">
                <div className="text-[10.5px] text-[var(--tp-text-muted)]">净耗速率</div>
                <div className="mt-0.5 text-[13.5px] font-bold text-[var(--tp-accent)]">
                  {stats.rolling5h.netTokensPerMin > 0
                    ? `${formatTokensCompact(stats.rolling5h.netTokensPerMin)} tok/min`
                    : '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 第 3 层：7 / 5 多维度排行区（高消耗 Top 会话 + 模型/Agent 分布） */}
      <div className="grid grid-cols-12 gap-4">
        {/* 左 7 列：高消耗 Top 会话 */}
        <div className="bento-card col-span-12 lg:col-span-7 p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[var(--tp-text-primary)]">
              高消耗 Top 会话
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('sessions')}
              className="text-[12px] font-medium text-[var(--tp-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              全部会话 <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-[var(--tp-divider)]">
            {stats.topSessions.map((s) => {
              const sHit = getCacheHitStyle(s.avgCacheHitRate);
              const title = s.sessionTitle?.trim() || `未命名会话 · ${shortSessionId(s.sessionId)}`;
              return (
                <div
                  key={s.sessionId}
                  onClick={() => onOpenSession(s.sessionId)}
                  className="py-2.5 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-3 hover:bg-[var(--tp-surface-subtle)]/65 -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AgentIcon agent={s.agent} size={18} />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--tp-text-primary)] truncate">
                        {title}
                      </div>
                      <div className="text-[11px] text-[var(--tp-text-muted)] tabular-nums truncate">
                        {s.primaryModel} · {s.requestCount} 步 · 峰值上下文{' '}
                        {formatTokensCompact(s.peakContextTokens)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 tabular-nums text-[12px]">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${sHit.badgeClass}`}>
                      {formatPercent(s.avgCacheHitRate)}
                    </span>
                    <span className="w-16 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCost(s.totalCostUsd)}
                    </span>
                  </div>
                </div>
              );
            })}

            {stats.topSessions.length === 0 && (
              <div className="py-10 text-center text-[13px] text-[var(--tp-text-muted)]">
                暂无会话数据
              </div>
            )}
          </div>
        </div>

        {/* 右 5 列：模型消耗排行 & Agent 工具分布 */}
        <div className="bento-card col-span-12 lg:col-span-5 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[var(--tp-text-primary)]">
                模型消耗排行
              </h2>
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center bg-[var(--tp-surface-subtle)] p-0.5 rounded-lg text-[11px]">
                  {(
                    [
                      { id: 'cost', label: '费用' },
                      { id: 'tokens', label: 'Token' },
                      { id: 'requests', label: '次数' },
                    ] as Array<{ id: HomeModelSort; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setModelSort(opt.id)}
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                        modelSort === opt.id
                          ? 'bg-[var(--tp-card-bg)] text-[var(--tp-text-primary)]'
                          : 'text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('models')}
                  className="text-[12px] font-medium text-[var(--tp-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  完整排行 <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {rankedModels.map((m, idx) => {
                const pct =
                  modelSort === 'tokens'
                    ? m.sharePercent
                    : modelSort === 'requests'
                      ? m.requestSharePercent
                      : m.costSharePercent;
                return (
                  <div key={m.model} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-mono font-medium text-[var(--tp-text-primary)] truncate pr-2">
                        {m.model}
                      </span>
                      <span className="text-[12px] text-[var(--tp-text-secondary)] tabular-nums shrink-0">
                        {modelSort === 'tokens'
                          ? `${formatTokensCompact(m.totalTokens)} · ${m.requests}次`
                          : modelSort === 'requests'
                            ? `${m.requests}次 · ${formatCost(m.costUsd)}`
                            : `${formatCost(m.costUsd)} · ${m.requests}次`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--tp-surface-subtle)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-200"
                        style={{
                          width: `${Math.max(4, pct)}%`,
                          backgroundColor: modelColors[idx % modelColors.length],
                        }}
                      />
                    </div>
                  </div>
                );
              })}

              {rankedModels.length === 0 && (
                <div className="py-6 text-center text-[12.5px] text-[var(--tp-text-muted)]">
                  暂无模型统计
                </div>
              )}
            </div>
          </div>

          {/* Agent 维度分布汇总 */}
          <div className="pt-3 border-t border-[var(--tp-divider)] space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[var(--tp-text-secondary)] inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" /> 按 Agent 工具分布
              </span>
              <button
                type="button"
                onClick={() => onNavigate('sources')}
                className="text-[11.5px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)] cursor-pointer"
              >
                管理数据源
              </button>
            </div>
            <div className="space-y-1.5">
              {stats.agentDistributions.map((ag) => {
                const isSelected =
                  selectedAgent.toLowerCase() === ag.agent.toLowerCase();
                return (
                  <button
                    key={ag.agent}
                    type="button"
                    onClick={() =>
                      onSelectAgent(isSelected ? '' : ag.agent)
                    }
                    className={`w-full rounded-xl px-3 py-2 flex items-center justify-between text-[12px] tabular-nums border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--tp-accent-soft)] border-[var(--tp-accent)]/40'
                        : 'bg-[var(--tp-surface-subtle)] border-transparent hover:border-[var(--tp-divider)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-[var(--tp-text-primary)]">
                      <AgentIcon agent={ag.agent} size={16} />
                      <span>{ag.agent}</span>
                      <span className="text-[11px] text-[var(--tp-text-muted)] font-normal">
                        {ag.sessions} 会话 · {ag.requests} 次
                      </span>
                      {isSelected && (
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] font-medium bg-[var(--tp-accent)] text-white">
                          当前视角
                        </span>
                      )}
                    </span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCost(ag.costUsd)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
