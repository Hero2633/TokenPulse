import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Layers,
  MessageSquare,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { memo, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import { CacheRing } from '../components/CacheRing';
import { PulseChart } from '../components/PulseChart';
import { RequestDrawer } from '../components/RequestDrawer';
import {
  formatCost,
  formatDuration,
  formatPercent,
  formatTimeShort,
  formatTokensCompact,
  getCacheHitStyle,
  getDurationTone,
} from '../lib/format';
import type { DashboardStats, NavPage, RangeKey, RequestRecord } from '../types/api';

interface DashboardPageProps {
  stats: DashboardStats;
  rangeKey: RangeKey;
  onRangeChange: (r: RangeKey) => void;
  onToggleWatch: (enabled: boolean) => void;
  onForceRefresh: () => void;
  refreshing: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onNavigate: (page: NavPage) => void;
}

const rangeOptions: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近7天' },
  { key: '30d', label: '近30天' },
  { key: 'all', label: '全部' },
];

const modelColors = ['#007AFF', '#6366F1', '#10B981', '#0EA5E9', '#F59E0B'];

/**
 * TokenPulse 独立原创概览布局：
 * - 顶栏：标题 + 可交互 Agent 脉冲胶囊 + 周期分段控制 + 主题/刷新工具钮
 * - 首屏黄金 8/4：左「Token 吞吐脉搏双曲线图」+ 右「缓存效能环与费用节省」
 * - 中排 4 枚精炼指标胶囊：新增输入 / 输出 / 请求与会话 / 上下文峰值
 * - 底排 7/5：左「最近实时请求流（点击即看详情）」+ 右「模型消耗分布与数据源在线状态」
 */
export const DashboardPage = memo(function DashboardPage({
  stats,
  rangeKey,
  onRangeChange,
  onToggleWatch,
  onForceRefresh,
  refreshing,
  darkMode,
  onToggleDarkMode,
  onNavigate,
}: DashboardPageProps) {
  const [selectedReq, setSelectedReq] = useState<RequestRecord | null>(null);
  const hitStyle = getCacheHitStyle(stats.avgCacheHitRate);
  const avgPerReq =
    stats.totalRequests > 0 ? Math.round(stats.totalTokens / stats.totalRequests) : 0;

  return (
    <div className="h-full overflow-y-auto px-7 pb-8 pt-1 space-y-4">
      {/* 顶部一体控制带 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            概览
          </h1>

          {/* Agent 实时脉冲启停胶囊 */}
          <button
            type="button"
            onClick={() => onToggleWatch(!stats.watchActive)}
            title={stats.watchActive ? '点击暂停实时监听' : '点击恢复实时监听'}
            className="h-8 pl-2 pr-3 rounded-full bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] flex items-center gap-2 text-[12.5px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-accent)]/40 transition-colors cursor-pointer"
          >
            <AgentIcon agent="Antigravity" size={16} />
            <span>Antigravity</span>
            <span className="h-3.5 w-[1px] bg-[var(--tp-divider)]" />
            <span className="inline-flex items-center gap-1 text-[11.5px]">
              {stats.watchActive ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse-dot" />
                  <span className="text-emerald-600 dark:text-emerald-400">监听中</span>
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

        {/* 右侧：周期切换 + 深浅模式 + 刷新 */}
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

          <button
            type="button"
            onClick={onForceRefresh}
            title="立即刷新"
            className="w-9 h-9 rounded-xl bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[var(--tp-accent)]' : ''}`} />
          </button>
        </div>
      </div>

      {/* 第 1 层：8 / 4 主视觉核心区 */}
      <div className="grid grid-cols-12 gap-4">
        {/* 左 8 列：Token 吞吐脉搏主卡 */}
        <div className="bento-card col-span-12 lg:col-span-8 p-5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[12.5px] font-medium text-[var(--tp-text-secondary)]">
                总 Token 吞吐量
              </div>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="text-[32px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
                  {formatTokensCompact(stats.totalTokens)}
                </span>
                <span className="text-[12px] text-[var(--tp-text-muted)] tabular-nums">
                  缓存读取 {formatTokensCompact(stats.totalCacheRead)}
                </span>
              </div>
            </div>

            {/* 图例胶囊 */}
            <div className="flex items-center gap-3 text-[12px] text-[var(--tp-text-secondary)] pt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#007AFF]" />
                新增输入
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#6366F1]" />
                输出
              </span>
            </div>
          </div>

          <PulseChart
            inputPoints={stats.inputSparkline}
            outputPoints={stats.outputSparkline}
          />
        </div>

        {/* 右 4 列：缓存效能环与费用卡片 */}
        <div className="bento-card col-span-12 lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--tp-text-primary)]">
              缓存效能与费用
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${hitStyle.badgeClass}`}>
              {hitStyle.label}
            </span>
          </div>

          <div className="flex items-center justify-between gap-4">
            <CacheRing
              percent={stats.avgCacheHitRate}
              strokeColor={hitStyle.strokeColor}
              tierLabel={hitStyle.label}
            />

            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="rounded-xl p-2.5 bg-[var(--tp-surface-subtle)]">
                <div className="text-[11px] text-[var(--tp-text-muted)]">参考费用</div>
                <div className="mt-0.5 text-[18px] font-bold text-[var(--tp-text-primary)] tabular-nums leading-tight">
                  {formatCost(stats.totalCostUsd)}
                </div>
              </div>
              <div className="rounded-xl p-2.5 bg-emerald-500/10">
                <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                  缓存已省
                </div>
                <div className="mt-0.5 text-[16px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums leading-tight">
                  {formatCost(stats.totalSavedCostUsd)}
                </div>
              </div>
            </div>
          </div>

          {/* 命中率分级图例条 */}
          <div className="pt-2 border-t border-[var(--tp-divider)] flex items-center justify-between text-[11px] text-[var(--tp-text-muted)]">
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> ≥85% 优秀
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-500" /> 55-85% 正常
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> &lt;55% 偏低
            </span>
          </div>
        </div>
      </div>

      {/* 第 2 层：4 枚轻量等宽指标胶囊 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiTile
          icon={<ArrowUpRight className="w-4 h-4 text-[#007AFF]" />}
          label="新增输入"
          value={formatTokensCompact(stats.totalInputTokens)}
          sub={`单次峰值 ${formatTokensCompact(stats.peakInputTokens)}`}
        />
        <KpiTile
          icon={<ArrowDownRight className="w-4 h-4 text-[#6366F1]" />}
          label="输出 Token"
          value={formatTokensCompact(stats.totalOutputTokens)}
          sub={
            stats.avgSpeedTokensPerS > 0
              ? `均速 ≈${Math.round(stats.avgSpeedTokensPerS)} tok/s`
              : `峰值 ${formatTokensCompact(stats.peakOutputTokens)}`
          }
        />
        <KpiTile
          icon={<MessageSquare className="w-4 h-4 text-emerald-500" />}
          label="请求与会话"
          value={`${stats.totalRequests.toLocaleString()} 次`}
          sub={`${stats.activeSessions} 个活跃会话`}
          onClick={() => onNavigate('sessions')}
        />
        <KpiTile
          icon={<Layers className="w-4 h-4 text-amber-500" />}
          label="上下文峰值"
          value={formatTokensCompact(stats.peakContextTokens)}
          sub={`单步均值 ${formatTokensCompact(avgPerReq)}`}
        />
      </div>

      {/* 第 3 层：7 / 5 最近请求动态流 + 模型消耗排行 */}
      <div className="grid grid-cols-12 gap-4">
        {/* 左 7 列：最近实时请求动态 */}
        <div className="bento-card col-span-12 lg:col-span-7 p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[var(--tp-text-primary)]">
              最近请求动态
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-[12px] font-medium text-[var(--tp-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              全部日志 <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-[var(--tp-divider)]">
            {stats.recentRequests.map((r) => {
              const rHit = getCacheHitStyle(r.cacheHitRate);
              return (
                <div
                  key={r.id}
                  onClick={() => setSelectedReq(r)}
                  className="py-2.5 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-3 hover:bg-[var(--tp-surface-subtle)]/65 -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AgentIcon agent={r.agent} size={18} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[12.5px] font-semibold text-[var(--tp-text-primary)] truncate">
                          {r.sentModel || r.actualModel}
                        </span>
                        {r.reasoningEffort && (
                          <span className="px-1.5 py-0.2 rounded-md text-[10.5px] font-semibold bg-[var(--tp-accent-soft)] text-[var(--tp-accent)]">
                            {r.reasoningEffort}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--tp-text-muted)] tabular-nums">
                        {formatTimeShort(r.timestamp)} · 输入 {formatTokensCompact(r.inputTokens)} / 输出{' '}
                        {formatTokensCompact(r.outputTokens)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 tabular-nums text-[12px]">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${rHit.badgeClass}`}>
                      {formatPercent(r.cacheHitRate)}
                    </span>
                    <span className={`w-14 text-right font-medium ${getDurationTone(r.durationSeconds)}`}>
                      {formatDuration(r.durationSeconds, r.durationApprox)}
                    </span>
                    <span className="w-14 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCost(r.costUsd)}
                    </span>
                  </div>
                </div>
              );
            })}

            {stats.recentRequests.length === 0 && (
              <div className="py-10 text-center text-[13px] text-[var(--tp-text-muted)]">
                暂无请求记录
              </div>
            )}
          </div>
        </div>

        {/* 右 5 列：模型消耗排行 & 数据源在线指示 */}
        <div className="bento-card col-span-12 lg:col-span-5 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--tp-text-primary)]">
                模型消耗分布
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('pricing')}
                className="text-[12px] font-medium text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] inline-flex items-center gap-0.5 cursor-pointer"
              >
                定价表 <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              {stats.modelDistributions.slice(0, 4).map((m, idx) => (
                <div key={m.model} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="font-mono font-medium text-[var(--tp-text-primary)] truncate pr-2">
                      {m.model}
                    </span>
                    <span className="text-[12px] text-[var(--tp-text-secondary)] tabular-nums shrink-0">
                      {formatCost(m.costUsd)} · {m.sharePercent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--tp-surface-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(4, m.sharePercent)}%`,
                        backgroundColor: modelColors[idx % modelColors.length],
                      }}
                    />
                  </div>
                </div>
              ))}

              {stats.modelDistributions.length === 0 && (
                <div className="py-6 text-center text-[12.5px] text-[var(--tp-text-muted)]">
                  暂无模型统计
                </div>
              )}
            </div>
          </div>

          {/* 底部紧凑数据源栏 */}
          <div
            onClick={() => onNavigate('sources')}
            className="pt-3 border-t border-[var(--tp-divider)] flex items-center justify-between cursor-pointer group"
          >
            <div className="flex items-center gap-2">
              {stats.dataSources.map((ds) => (
                <span
                  key={ds.id}
                  title={`${ds.name} (${ds.status === 'active' ? '活跃' : '待接入'})`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--tp-surface-subtle)] text-[11.5px] text-[var(--tp-text-secondary)]"
                >
                  <AgentIcon agent={ds.name} size={14} />
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      ds.status === 'active' ? 'bg-emerald-500' : 'bg-slate-400/70'
                    }`}
                  />
                </span>
              ))}
            </div>
            <span className="text-[12px] text-[var(--tp-text-muted)] group-hover:text-[var(--tp-text-primary)] inline-flex items-center gap-0.5 transition-colors">
              数据源 <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>

      <RequestDrawer record={selectedReq} onClose={() => setSelectedReq(null)} />
    </div>
  );
});

function KpiTile({
  icon,
  label,
  value,
  sub,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`bento-card px-4 py-3.5 flex flex-col justify-between gap-2 ${
        onClick ? 'bento-card-interactive cursor-pointer' : ''
      }`}
    >
      <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
        <span className="font-medium">{label}</span>
        {icon}
      </div>
      <div className="text-[22px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
        {value}
      </div>
      <div className="text-[11.5px] text-[var(--tp-text-muted)] tabular-nums truncate">
        {sub}
      </div>
    </div>
  );
}
