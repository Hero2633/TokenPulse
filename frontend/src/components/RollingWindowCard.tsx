import { useState } from 'react';
import { Flame } from 'lucide-react';
import { formatCost, formatTokensCompact } from '../lib/format';
import type { RollingWindowStats } from '../types/api';

/** 距今时间的紧凑英文表示 */
function formatAgo(unixMs: number): string {
  if (!unixMs) return '—';
  const sec = Math.max(0, Math.round((Date.now() - unixMs) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.floor(min / 60)}h ${min % 60}m ago`;
}

/**
 * 近 N 小时滚动窗口卡片：15 分钟活动脉冲图 + Token 构成条 + 核心 KPI。
 * 悬停某根柱子：柱子上浮高亮，并在图表面板右上角显示该时段信息（无浮层，不遮挡图表）。
 */
export function RollingWindowCard({ stats }: { stats: RollingWindowStats }) {
  const [hover, setHover] = useState<number | null>(null);
  const buckets = stats.buckets ?? [];
  const hoverSlot = hover !== null ? buckets[hover] : null;
  const peak = stats.peakSlotTokens || 0;
  const active = stats.requests > 0;

  const splitTotal = stats.inputTokens + stats.outputTokens + stats.cacheRead + stats.cacheWrite;
  const pct = (v: number) => (splitTotal > 0 ? (v / splitTotal) * 100 : 0);
  const avgPerHour = stats.windowHours > 0 ? stats.requests / stats.windowHours : 0;

  return (
    <div
      className="bento-card p-4 flex-1 flex flex-col justify-between gap-3"
    >
      {/* 标题区 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap">
            <Flame className="w-4 h-4 text-amber-500" />
            近 {stats.windowHours || 5} 小时滚动窗口
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)] whitespace-nowrap">
            <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            {active ? `${stats.activeSessions} 会话活跃` : '暂无活动'}
          </span>
        </div>
        <div className="text-right tabular-nums leading-tight shrink-0">
          <div className="text-[13px] font-semibold text-emerald-600 dark:text-emerald-400">
            {formatCost(stats.costUsd)}
          </div>
          {stats.savedCostUsd > 0 && (
            <div className="text-[10px] text-[var(--tp-text-muted)]">
              saved {formatCost(stats.savedCostUsd)}
            </div>
          )}
        </div>
      </div>

      {/* 15m 活动脉冲图 */}
      <div className="rounded-xl bg-[var(--tp-surface-subtle)]/80 px-3 py-2.5">
        <div className="flex items-center justify-between text-[10.5px] text-[var(--tp-text-muted)] tabular-nums h-4">
          {hoverSlot ? (
            <>
              <span className="font-medium text-[var(--tp-text-primary)]">
                {hoverSlot.label}–{hoverSlot.endLabel}
              </span>
              <span>
                {hoverSlot.requests} req · {formatTokensCompact(hoverSlot.totalTokens)} ·{' '}
                {formatCost(hoverSlot.costUsd)}
              </span>
            </>
          ) : (
            <>
              <span>15m activity pulse</span>
              <span>
                hit {stats.cacheHitRate.toFixed(1)}% · {formatAgo(stats.lastRequestUnix)}
              </span>
            </>
          )}
        </div>
        <div className="mt-1.5 flex items-end gap-[3px] h-[52px]" onMouseLeave={() => setHover(null)}>
          {buckets.map((b, i) => {
            const has = b.totalTokens > 0 && peak > 0;
            const ratio = has ? Math.sqrt(b.totalTokens / peak) : 0;
            const isPeak = has && b.totalTokens === peak;
            return (
              <div
                key={i}
                onMouseEnter={() => setHover(i)}
                className="flex-1 h-full flex items-end"
              >
                {has ? (
                  <div
                    className={`w-full rounded-[3px] bg-gradient-to-t origin-bottom transition-all duration-150 ease-out hover:brightness-125 hover:-translate-y-[3px] hover:shadow-md ${
                      isPeak ? 'from-amber-500 to-orange-400' : 'from-blue-500 to-sky-400'
                    }`}
                    style={{ height: `${18 + ratio * 82}%` }}
                  />
                ) : (
                  <div className="w-full h-[3px] rounded-full bg-slate-300/60 dark:bg-slate-600/50" />
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-[var(--tp-text-muted)] tabular-nums">
          <span>{buckets[0]?.label ?? ''}</span>
          <span>{buckets[Math.floor(buckets.length / 2)]?.label ?? ''}</span>
          <span>now</span>
        </div>
      </div>

      {/* Token 构成条 + 摘要 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex h-[5px] w-full overflow-hidden rounded-full bg-[var(--tp-surface-subtle)]">
          <div style={{ width: `${pct(stats.cacheRead)}%`, background: '#2563EB' }} />
          <div style={{ width: `${pct(stats.inputTokens + stats.cacheWrite)}%`, background: '#8B5CF6' }} />
          <div style={{ width: `${pct(stats.outputTokens)}%`, background: '#10B981' }} />
        </div>
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--tp-text-muted)] tabular-nums">
          <span className="whitespace-nowrap shrink-0">
            in {formatTokensCompact(stats.inputTokens)} · out {formatTokensCompact(stats.outputTokens)} · cache{' '}
            {formatTokensCompact(stats.cacheRead)}
          </span>
          {stats.topModel && (
            <span className="truncate font-mono">
              {stats.topModel}
            </span>
          )}
        </div>
      </div>

      {/* 核心 KPI */}
      <div className="grid grid-cols-3 gap-2 tabular-nums">
        <div className="rounded-xl px-2 py-2 min-w-0 bg-[var(--tp-surface-subtle)]">
          <div className="text-[10.5px] text-[var(--tp-text-muted)]">窗口吞吐</div>
          <div className="mt-0.5 text-[14px] font-bold text-[var(--tp-text-primary)]">
            {formatTokensCompact(stats.totalTokens)}
          </div>
          <div className="text-[10px] text-[var(--tp-text-muted)]">incl. cache</div>
        </div>
        <div className="rounded-xl px-2 py-2 min-w-0 bg-[var(--tp-surface-subtle)]">
          <div className="text-[10.5px] text-[var(--tp-text-muted)]">请求次数</div>
          <div className="mt-0.5 text-[14px] font-bold text-[var(--tp-text-primary)]">{stats.requests}</div>
          <div className="text-[10px] text-[var(--tp-text-muted)]">{avgPerHour.toFixed(1)}/h</div>
        </div>
        <div className="rounded-xl px-2 py-2 min-w-0 bg-[var(--tp-surface-subtle)]">
          <div className="text-[10.5px] text-[var(--tp-text-muted)]">净耗速率</div>
          <div className="mt-0.5 whitespace-nowrap leading-tight">
            {stats.netTokensPerMin > 0 ? (
              <>
                <span className="text-[14px] font-bold text-[var(--tp-accent)]">
                  {formatTokensCompact(stats.netTokensPerMin)}
                </span>
                <span className="ml-0.5 text-[10px] font-medium text-[var(--tp-accent)]/80">tok/min</span>
              </>
            ) : (
              <span className="text-[14px] font-bold text-[var(--tp-accent)]">—</span>
            )}
          </div>
          <div className="text-[10px] text-[var(--tp-text-muted)]">
            {stats.elapsedMinutes >= 1 ? `${Math.round(stats.elapsedMinutes)} min active` : '—'}
          </div>
        </div>
      </div>
    </div>
  );
}
