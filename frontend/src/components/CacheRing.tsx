import { memo } from 'react';

interface CacheRingProps {
  percent: number;
  strokeColor: string;
  tierLabel: string;
}

/**
 * 精致环形缓存命中率仪表，根据命中率自动呈现优秀(绿)/正常(蓝)/偏低(橙)语义色。
 */
export const CacheRing = memo(function CacheRing({
  percent,
  strokeColor,
  tierLabel,
}: CacheRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const size = 122;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-slate-200/80 dark:text-slate-800"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.35s ease, stroke 0.25s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[22px] font-bold tracking-tight text-[var(--tp-text-primary)] tabular-nums leading-none">
          {clamped.toFixed(1)}%
        </span>
        <span
          style={{ color: strokeColor }}
          className="mt-1 text-[11px] font-semibold"
        >
          {tierLabel}
        </span>
      </div>
    </div>
  );
});
