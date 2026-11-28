import { memo } from 'react';
import { formatTokensCompact } from '../lib/format';

interface TokenSplitDonutProps {
  cacheRead: number;
  inputTokens: number;
  outputTokens: number;
  cacheWrite: number;
  hitRate: number;
  hitLabel: string;
  hitColor: string;
}

/**
 * Token 构成环形图（对标 ccusage-web / Langfuse Token Split Donut）。
 */
export const TokenSplitDonut = memo(function TokenSplitDonut({
  cacheRead,
  inputTokens,
  outputTokens,
  cacheWrite,
  hitRate,
  hitLabel,
  hitColor,
}: TokenSplitDonutProps) {
  const total = cacheRead + inputTokens + outputTokens + cacheWrite;
  const size = 112;
  const stroke = 11;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  const segments = [
    { key: 'cacheRead', label: '缓存读取', value: cacheRead, color: '#007AFF' },
    { key: 'input', label: '新增输入', value: inputTokens, color: '#6366F1' },
    { key: 'output', label: '模型输出', value: outputTokens, color: '#10B981' },
    ...(cacheWrite > 0
      ? [{ key: 'cacheWrite', label: '缓存写入', value: cacheWrite, color: '#F59E0B' }]
      : []),
  ];

  let offset = 0;

  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="currentColor"
            className="text-slate-200/80 dark:text-slate-800"
            strokeWidth={stroke}
          />
          {total > 0 &&
            segments.map((seg) => {
              if (seg.value <= 0) return null;
              const len = (seg.value / total) * c;
              const dashOffset = -offset;
              offset += len;
              return (
                <circle
                  key={seg.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${Math.max(1, len - 1.5)} ${c}`}
                  strokeDashoffset={dashOffset}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[18px] font-bold text-[var(--tp-text-primary)] tabular-nums leading-none">
            {hitRate.toFixed(1)}%
          </span>
          <span style={{ color: hitColor }} className="mt-1 text-[10.5px] font-semibold">
            缓存{hitLabel}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 space-y-1.5 text-[12px]">
        {segments.map((seg) => {
          const pct = total > 0 ? (seg.value / total) * 100 : 0;
          return (
            <div key={seg.key} className="flex items-center justify-between gap-2 tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-[var(--tp-text-secondary)] truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                {seg.label}
              </span>
              <span className="font-medium text-[var(--tp-text-primary)] shrink-0">
                {formatTokensCompact(seg.value)}
                <span className="ml-1 text-[11px] text-[var(--tp-text-muted)]">
                  {pct.toFixed(0)}%
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
});
