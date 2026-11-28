import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Cpu,
  Database,
  DollarSign,
  Moon,
  Pause,
  Play,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { Sparkline } from '../components/Sparkline';
import { WavyProgress } from '../components/WavyProgress';
import {
  formatCost,
  formatPercent,
  formatTokensCompact,
  formatUptime,
} from '../lib/format';
import type { DashboardStats, NavPage, RangeKey } from '../types/api';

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

const barColors = ['#007AFF', '#38BDF8', '#6366F1', '#10B981', '#F59E0B'];

export function DashboardPage({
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
  const budgetPct =
    stats.dailyBudgetUsd > 0
      ? Math.min(100, (stats.totalCostUsd / stats.dailyBudgetUsd) * 100)
      : 0;

  return (
    <div className="h-full overflow-y-auto px-7 pb-8 pt-1 space-y-4">
      {/* 顶部页头：左侧大标题 + 右侧柔和圆形状态/刷新按钮（致敬 FlClash 右上绿勾） */}
      <div className="flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            仪表盘
          </h1>
          <span className="text-[12px] text-[var(--tp-text-muted)]">
            Antigravity 本地只读监控 · 实时脉冲
          </span>
        </div>

        <button
          type="button"
          onClick={onForceRefresh}
          title="立即同步本地会话日志"
          className="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 flex items-center justify-center transition-colors cursor-pointer"
        >
          {refreshing ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Check className="w-5 h-5 stroke-[2.4]" />
          )}
        </button>
      </div>

      {/* 第 1 行：主状态大卡 (6) + 新增输入曲线卡 (3) + 输出曲线卡 (3) */}
      <div className="grid grid-cols-12 gap-4">
        {/* 主状态大卡：柔和淡蓝波浪底 + Material You 花瓣圆大蓝启停按钮 */}
        <div className="bento-card bento-card-interactive col-span-12 lg:col-span-6 relative overflow-hidden p-5 flex items-center justify-between min-h-[168px]">
          {/* 有机柔和淡蓝装饰背景 */}
          <svg
            viewBox="0 0 400 200"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-90 dark:opacity-25"
          >
            <path
              d="M205,-10 C245,45 185,95 230,150 C255,180 285,200 320,210 L420,210 L420,-10 Z"
              fill="#E5F0FF"
            />
            <circle cx="330" cy="96" r="78" fill="#D5E8FF" opacity="0.55" />
          </svg>

          <div className="relative z-10 flex flex-col justify-between h-full gap-3.5 max-w-[74%]">
            {/* 顶部状态行 */}
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--tp-text-secondary)]">
                <Radio className="w-4 h-4" />
                状态
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                  stats.watchActive
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    stats.watchActive ? 'bg-emerald-500 animate-pulse-dot' : 'bg-slate-400'
                  }`}
                />
                {stats.watchActive ? '运行中' : '已暂停'}
              </span>
            </div>

            {/* 中间主标识 */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--tp-surface-subtle)] border border-[var(--tp-divider)] flex items-center justify-center text-[13px] font-bold text-[var(--tp-text-primary)] shrink-0">
                AG
              </div>
              <div className="min-w-0">
                <div className="text-[17px] font-bold tracking-tight text-[var(--tp-text-primary)] truncate">
                  Antigravity 本地会话
                </div>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-secondary)]">
                    只读模式
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-secondary)]">
                    零代理合规
                  </span>
                </div>
              </div>
            </div>

            {/* 底部运行时长 & 策略说明 */}
            <div className="flex items-center gap-7 text-[12px]">
              <div>
                <div className="text-[var(--tp-text-muted)]">运行时长</div>
                <div className="mt-0.5 font-semibold text-[var(--tp-text-primary)] tabular-nums">
                  {formatUptime(stats.uptimeSeconds)}
                </div>
              </div>
              <div>
                <div className="text-[var(--tp-text-muted)]">采集协议</div>
                <div className="mt-0.5 font-semibold text-[var(--tp-text-primary)]">
                  transcript.jsonl 增量只读
                </div>
              </div>
            </div>
          </div>

          {/* 标志性 Material You 花瓣波浪蓝色圆形启停按钮 */}
          <button
            type="button"
            onClick={() => onToggleWatch(!stats.watchActive)}
            title={stats.watchActive ? '暂停实时监听' : '恢复实时监听'}
            className="relative z-10 w-[76px] h-[76px] shrink-0 flex items-center justify-center group cursor-pointer active:scale-95 transition-transform"
          >
            <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full drop-shadow-md">
              <path
                d="M50 4 C58 4 63 11 71 13 C79 15 86 13 90 21 C94 29 88 36 90 44 C92 52 97 59 93 67 C89 75 81 74 75 80 C69 86 67 94 59 96 C51 98 46 91 38 91 C30 91 23 95 17 89 C11 83 14 74 10 67 C6 60 2 53 6 45 C10 37 16 35 19 27 C22 19 21 11 29 8 C37 5 42 4 50 4 Z"
                fill={stats.watchActive ? 'var(--tp-accent)' : '#94a3b8'}
                className="transition-colors duration-200 group-hover:brightness-105"
              />
            </svg>
            <span className="relative z-10 text-white">
              {stats.watchActive ? (
                <Pause className="w-6 h-6 fill-white" />
              ) : (
                <Play className="w-6 h-6 fill-white ml-0.5" />
              )}
            </span>
          </button>
        </div>

        {/* 新增输入 Token 微曲线卡 */}
        <div className="bento-card bento-card-interactive col-span-6 lg:col-span-3 p-5 flex flex-col justify-between min-h-[168px]">
          <div className="flex items-center justify-between text-[12px]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--tp-text-secondary)]">
              <ArrowUp className="w-3.5 h-3.5" /> 新增输入
            </span>
            <span className="text-[var(--tp-text-muted)] tabular-nums">
              峰值 {formatTokensCompact(stats.peakInputTokens)}
            </span>
          </div>
          <div className="my-1">
            <div className="text-[28px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
              {formatTokensCompact(stats.totalInputTokens)}
            </div>
            <div className="mt-1.5 text-[12px] text-[var(--tp-text-muted)] tabular-nums">
              含缓存读取共 {formatTokensCompact(stats.totalInputTokens + stats.totalCacheRead)}
            </div>
          </div>
          <Sparkline points={stats.inputSparkline} strokeColor="#3B82F6" height={46} />
        </div>

        {/* 输出 Token 微曲线卡 */}
        <div className="bento-card bento-card-interactive col-span-6 lg:col-span-3 p-5 flex flex-col justify-between min-h-[168px]">
          <div className="flex items-center justify-between text-[12px]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--tp-text-secondary)]">
              <ArrowDown className="w-3.5 h-3.5 text-[var(--tp-accent)]" /> 输出 Token
            </span>
            <span className="text-[var(--tp-text-muted)] tabular-nums">
              峰值 {formatTokensCompact(stats.peakOutputTokens)}
            </span>
          </div>
          <div className="my-1">
            <div className="text-[28px] font-bold tracking-tight text-[var(--tp-text-primary)] leading-none tabular-nums">
              {formatTokensCompact(stats.totalOutputTokens)}
            </div>
            <div className="mt-1.5 text-[12px] text-[var(--tp-text-muted)] tabular-nums">
              均速 {stats.avgSpeedTokensPerS > 0 ? `≈${Math.round(stats.avgSpeedTokensPerS)} tok/s` : '—'}
            </div>
          </div>
          <Sparkline points={stats.outputSparkline} strokeColor="#007AFF" height={46} />
        </div>
      </div>

      {/* 第 2 行：分段胶囊时间选择条 (6) + 实时监听开关 (3) + 外观主题开关 (3) */}
      <div className="grid grid-cols-12 gap-4">
        <div className="bento-card col-span-12 lg:col-span-6 px-4 py-2.5 flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--tp-text-secondary)] shrink-0 pl-1">
            <SlidersHorizontal className="w-4 h-4" />
            <span>周期</span>
          </div>
          <div className="flex-1 grid grid-cols-4 gap-1.5 bg-[var(--tp-surface-subtle)] p-1 rounded-2xl">
            {rangeOptions.map((opt) => {
              const active = rangeKey === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onRangeChange(opt.key)}
                  style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                  className={`h-9 rounded-xl text-[13px] font-medium transition-all cursor-pointer ${
                    active
                      ? 'text-white shadow-sm'
                      : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 实时监听 Toggle 卡片 */}
        <div className="bento-card col-span-6 lg:col-span-3 px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-[var(--tp-surface-subtle)] flex items-center justify-center text-[var(--tp-accent)]">
              <Zap className="w-4 h-4" />
            </span>
            <span className="text-[14px] font-medium text-[var(--tp-text-primary)]">
              实时监听
            </span>
          </div>
          <PillSwitch checked={stats.watchActive} onChange={onToggleWatch} />
        </div>

        {/* 深色模式 Toggle 卡片 */}
        <div className="bento-card col-span-6 lg:col-span-3 px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center ${
                darkMode
                  ? 'bg-[var(--tp-accent)] text-white'
                  : 'bg-[var(--tp-accent-soft)] text-[var(--tp-accent)]'
              }`}
            >
              {darkMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </span>
            <span className="text-[14px] font-medium text-[var(--tp-text-primary)]">
              深色质感
            </span>
          </div>
          <PillSwitch checked={darkMode} onChange={onToggleDarkMode} />
        </div>
      </div>

      {/* 第 3 行：4 张精致小卡（参考费用 / 缓存命中波浪卡 / 数据源健康 / 模型占比） */}
      <div className="grid grid-cols-12 gap-4">
        {/* 卡 1：参考费用 */}
        <div
          onClick={() => onNavigate('pricing')}
          className="bento-card bento-card-interactive col-span-6 lg:col-span-3 p-4 flex flex-col justify-between min-h-[146px] cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <DollarSign className="w-4 h-4" /> 参考费用
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--tp-text-muted)]" />
          </div>

          <div className="text-[24px] font-bold tracking-tight text-[var(--tp-text-primary)] tabular-nums">
            {formatCost(stats.totalCostUsd)}
          </div>

          <div className="rounded-xl px-3 py-2 bg-[var(--tp-surface-subtle)] flex items-center justify-between text-[12px]">
            <span className="text-[var(--tp-text-secondary)]">缓存已省</span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatCost(stats.totalSavedCostUsd)}
            </span>
          </div>
        </div>

        {/* 卡 2：缓存命中率（复刻 FlClash 波浪进度条） */}
        <div className="bento-card bento-card-interactive col-span-6 lg:col-span-3 p-4 flex flex-col justify-between min-h-[146px]">
          <div className="flex items-center justify-between text-[13px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Sparkles className="w-4 h-4" /> 缓存命中率
            </span>
            <span className="text-[11px] text-[var(--tp-text-muted)] tabular-nums">
              预算 {Math.round(budgetPct)}%
            </span>
          </div>

          <div className="flex items-baseline justify-between">
            <span className="text-[20px] font-bold text-[var(--tp-text-primary)] tabular-nums">
              {formatPercent(stats.avgCacheHitRate)}
            </span>
            <span className="text-[11px] text-[var(--tp-text-muted)] tabular-nums">
              读取 {formatTokensCompact(stats.totalCacheRead)}
            </span>
          </div>

          <div className="pt-1">
            <WavyProgress percent={stats.avgCacheHitRate} />
          </div>
        </div>

        {/* 卡 3：数据源状态（复刻 FlClash 服务状态卡） */}
        <div
          onClick={() => onNavigate('sources')}
          className="bento-card bento-card-interactive col-span-6 lg:col-span-3 p-4 flex flex-col justify-between min-h-[146px] cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Database className="w-4 h-4" /> 数据源状态
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--tp-text-muted)]" />
          </div>

          <div className="space-y-1.5 mt-1">
            {(stats.dataSources.slice(0, 2)).map((ds) => {
              const isOk = ds.status === 'active';
              return (
                <div
                  key={ds.id}
                  className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)] flex items-center justify-between text-[12px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isOk
                          ? 'bg-emerald-500'
                          : ds.status === 'standby'
                            ? 'bg-amber-400'
                            : 'bg-slate-400'
                      }`}
                    />
                    <span className="font-medium text-[var(--tp-text-primary)] truncate">
                      {ds.name}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--tp-text-muted)] tabular-nums shrink-0">
                    {isOk ? `${ds.recordCount} 条` : 'Phase 2'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 卡 4：模型分布（复刻 FlClash 内存信息横向分段条） */}
        <div
          onClick={() => onNavigate('pricing')}
          className="bento-card bento-card-interactive col-span-6 lg:col-span-3 p-4 flex flex-col justify-between min-h-[146px] cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Cpu className="w-4 h-4" /> 模型分布
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--tp-text-muted)]" />
          </div>

          <div className="text-[20px] font-bold text-[var(--tp-text-primary)] tabular-nums">
            {formatTokensCompact(stats.totalTokens)}
            <span className="ml-1 text-[12px] font-normal text-[var(--tp-text-muted)]">
              Tokens
            </span>
          </div>

          <div className="space-y-2">
            <div className="h-2.5 rounded-full bg-[var(--tp-surface-subtle)] overflow-hidden flex gap-0.5">
              {stats.modelDistributions.length > 0 ? (
                stats.modelDistributions.slice(0, 4).map((m, idx) => (
                  <div
                    key={m.model}
                    style={{
                      width: `${Math.max(6, m.sharePercent)}%`,
                      backgroundColor: barColors[idx % barColors.length],
                    }}
                    className="h-full first:rounded-l-full last:rounded-r-full"
                    title={`${m.model}: ${m.sharePercent.toFixed(1)}%`}
                  />
                ))
              ) : (
                <div className="w-full h-full bg-slate-200 dark:bg-slate-700" />
              )}
            </div>

            <div className="space-y-0.5 text-[11px] text-[var(--tp-text-secondary)]">
              {stats.modelDistributions.slice(0, 2).map((m, idx) => (
                <div key={m.model} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: barColors[idx % barColors.length] }}
                    />
                    <span className="truncate">{m.model}</span>
                  </span>
                  <span className="tabular-nums shrink-0">{m.sharePercent.toFixed(0)}%</span>
                </div>
              ))}
              {stats.modelDistributions.length === 0 && (
                <span className="text-[var(--tp-text-muted)]">暂无模型调用记录</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 第 4 行：底排两张宽卡（3 组核心计数 + 近期调用模型胶囊） */}
      <div className="grid grid-cols-12 gap-4">
        <div
          onClick={() => onNavigate('requests')}
          className="bento-card bento-card-interactive col-span-12 lg:col-span-6 p-6 grid grid-cols-3 gap-4 items-center text-center cursor-pointer"
        >
          <div>
            <div className="text-[26px] font-bold text-[var(--tp-text-primary)] tabular-nums">
              {stats.activeSessions.toLocaleString()}
            </div>
            <div className="mt-1 text-[12px] text-[var(--tp-text-muted)]">活跃会话</div>
          </div>
          <div>
            <div className="text-[26px] font-bold text-[var(--tp-text-primary)] tabular-nums">
              {stats.totalRequests.toLocaleString()}
            </div>
            <div className="mt-1 text-[12px] text-[var(--tp-text-muted)]">模型请求</div>
          </div>
          <div>
            <div className="text-[26px] font-bold text-[var(--tp-text-primary)] tabular-nums">
              {formatTokensCompact(stats.totalCacheRead)}
            </div>
            <div className="mt-1 text-[12px] text-[var(--tp-text-muted)]">缓存命中 Token</div>
          </div>
        </div>

        <div
          onClick={() => onNavigate('requests')}
          className="bento-card bento-card-interactive col-span-12 lg:col-span-6 p-5 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] text-[var(--tp-text-secondary)]">
            <span className="font-medium">活跃模型清单</span>
            <ChevronRight className="w-4 h-4 text-[var(--tp-text-muted)]" />
          </div>

          <div className="mt-3 flex items-end justify-between gap-4">
            <div className="text-[26px] font-bold text-[var(--tp-text-primary)] tabular-nums leading-none">
              {stats.recentModels.length}
              <span className="ml-1 text-[13px] font-normal text-[var(--tp-text-muted)]">
                个
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {stats.recentModels.slice(0, 3).map((m) => (
                <span
                  key={m}
                  className="px-2.5 py-1 rounded-xl text-[12px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-primary)] font-mono"
                >
                  {m}
                </span>
              ))}
              {stats.recentModels.length > 3 && (
                <span className="px-2.5 py-1 rounded-xl text-[12px] font-medium bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] tabular-nums">
                  +{stats.recentModels.length - 3}
                </span>
              )}
              {stats.recentModels.length === 0 && (
                <span className="text-[12px] text-[var(--tp-text-muted)]">等待新请求…</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PillSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      style={{
        backgroundColor: checked ? 'var(--tp-accent)' : 'rgba(148, 163, 184, 0.35)',
      }}
      className="relative w-12 h-7 rounded-full transition-colors duration-200 cursor-pointer shrink-0"
    >
      <span
        className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}
