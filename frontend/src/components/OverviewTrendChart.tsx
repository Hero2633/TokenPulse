import { memo, useState } from 'react';
import { formatCost, formatTokensCompact } from '../lib/format';
import type { TimeBucket } from '../types/api';

type MetricMode = 'tokens' | 'cost' | 'requests';

interface OverviewTrendChartProps {
  buckets: TimeBucket[];
  granularityLabel: string;
}

const modeTabs: Array<{ id: MetricMode; label: string }> = [
  { id: 'tokens', label: 'Token 构成' },
  { id: 'cost', label: '参考费用' },
  { id: 'requests', label: '请求次数' },
];

/**
 * 首页时间序列趋势图（参考 ccusage-web / Langfuse / Helicone）：
 * 支持按小时/按天堆叠展示 Token 构成、参考费用或请求次数，鼠标悬浮即刻弹出精细浮卡。
 */
export const OverviewTrendChart = memo(function OverviewTrendChart({
  buckets,
  granularityLabel,
}: OverviewTrendChartProps) {
  const [mode, setMode] = useState<MetricMode>('tokens');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxVal = Math.max(
    ...buckets.map((b) =>
      mode === 'tokens'
        ? b.totalTokens
        : mode === 'cost'
          ? b.costUsd
          : b.requests,
    ),
    mode === 'cost' ? 0.01 : 1,
  );

  const hovered = hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;
  const hoverPctX =
    hoveredIdx !== null && buckets.length > 0
      ? ((hoveredIdx + 0.5) / buckets.length) * 100
      : 50;

  return (
    <div className="flex flex-col h-full justify-between gap-3">
      {/* 顶部标题 + 口径切换胶囊 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[14.5px] font-semibold text-[var(--tp-text-primary)]">
            消耗趋势
          </h2>
          <span className="text-[11.5px] px-2 py-0.5 rounded-md bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)]">
            {granularityLabel}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {mode === 'tokens' && (
            <div className="hidden sm:flex items-center gap-2.5 text-[11px] text-[var(--tp-text-secondary)]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#007AFF]" /> 缓存读取
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#6366F1]" /> 新增输入
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#10B981]" /> 输出
              </span>
            </div>
          )}

          <div className="flex items-center bg-[var(--tp-surface-subtle)] p-0.5 rounded-xl">
            {modeTabs.map((t) => {
              const active = mode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMode(t.id)}
                  className={`h-7 px-2.5 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--tp-card-bg)] text-[var(--tp-text-primary)] shadow-xs'
                      : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 图表区域 + 自动跟随悬浮提示卡 */}
      <div
        className="relative flex-1 min-h-[192px] rounded-2xl bg-[var(--tp-surface-subtle)]/70 px-4 pt-12 pb-3 flex flex-col justify-end"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* 现代悬浮数据浮卡 */}
        {hovered && (
          <div
            style={{
              left: `${Math.min(76, Math.max(24, hoverPctX))}%`,
              transform: 'translateX(-50%)',
              backgroundColor: 'var(--tp-card-bg)',
              boxShadow: '0 10px 28px rgba(0,0,0,0.18)',
            }}
            className="pointer-events-none absolute top-2 z-20 px-3 py-2 rounded-xl border border-[var(--tp-divider)] text-[11.5px] whitespace-nowrap tabular-nums"
          >
            <div className="flex items-center justify-between gap-4 font-semibold text-[var(--tp-text-primary)]">
              <span>{hovered.label}</span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {formatCost(hovered.costUsd)}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3 text-[var(--tp-text-secondary)]">
              <span>缓存 {formatTokensCompact(hovered.cacheRead)}</span>
              <span>输入 {formatTokensCompact(hovered.inputTokens)}</span>
              <span>输出 {formatTokensCompact(hovered.outputTokens)}</span>
              <span>{hovered.requests} 次</span>
            </div>
          </div>
        )}

        {/* 堆叠柱状主体 */}
        <div className="relative h-[138px] flex items-end gap-2">
          {/* 极淡背景参考线 */}
          <div className="pointer-events-none absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between">
            <div className="border-t border-dashed border-[var(--tp-divider)]" />
            <div className="border-t border-dashed border-[var(--tp-divider)]" />
            <div className="border-t border-[var(--tp-divider)]" />
          </div>

          {buckets.map((b, idx) => {
            const val =
              mode === 'tokens'
                ? b.totalTokens
                : mode === 'cost'
                  ? b.costUsd
                  : b.requests;
            const heightPct = val > 0 ? Math.max(6, (val / maxVal) * 100) : 0;
            const isHover = hoveredIdx === idx;

            const cachePct = b.totalTokens > 0 ? (b.cacheRead / b.totalTokens) * 100 : 0;
            const inputPct = b.totalTokens > 0 ? (b.inputTokens / b.totalTokens) * 100 : 0;
            const outputPct = Math.max(0, 100 - cachePct - inputPct);

            return (
              <div
                key={b.key}
                onMouseEnter={() => setHoveredIdx(idx)}
                className="relative z-10 flex-1 h-full flex flex-col justify-end items-center gap-1.5 cursor-pointer group"
              >
                <div className="w-full max-w-[34px] flex-1 flex items-end">
                  {val > 0 ? (
                    mode === 'tokens' ? (
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-t-lg overflow-hidden flex flex-col justify-end transition-opacity duration-150 ${
                          hoveredIdx !== null && !isHover ? 'opacity-45' : 'opacity-100'
                        }`}
                      >
                        <div className="w-full bg-[#10B981]" style={{ height: `${outputPct}%` }} />
                        <div className="w-full bg-[#6366F1]" style={{ height: `${inputPct}%` }} />
                        <div className="w-full bg-[#007AFF]" style={{ height: `${cachePct}%` }} />
                      </div>
                    ) : (
                      <div
                        style={{
                          height: `${heightPct}%`,
                          backgroundColor: mode === 'cost' ? '#10B981' : '#007AFF',
                        }}
                        className={`w-full rounded-t-lg transition-opacity duration-150 ${
                          hoveredIdx !== null && !isHover ? 'opacity-45' : 'opacity-100'
                        }`}
                      />
                    )
                  ) : (
                    <div className="w-full h-[3px] rounded-full bg-[var(--tp-divider)]" />
                  )}
                </div>

                <span
                  className={`text-[10.5px] tabular-nums transition-colors ${
                    isHover
                      ? 'text-[var(--tp-accent)] font-semibold'
                      : 'text-[var(--tp-text-muted)]'
                  }`}
                >
                  {b.label}
                </span>
              </div>
            );
          })}

          {buckets.length === 0 && (
            <div className="w-full h-full flex items-center justify-center text-[12.5px] text-[var(--tp-text-muted)]">
              暂无趋势数据
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
