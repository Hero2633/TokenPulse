import { memo, useId, useMemo, useState } from 'react';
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

interface PointCoord {
  x: number;
  y: number;
}

function buildSmoothPath(coords: PointCoord[], baseY: number): { line: string; area: string } {
  if (coords.length === 0) return { line: '', area: '' };
  if (coords.length === 1) {
    const p = coords[0];
    return {
      line: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      area: '',
    };
  }
  let line = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    line += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`;
  return { line, area };
}

/**
 * 首页时间序列折线统计图：
 * - 支持 Token 构成（缓存读取 / 新增输入 / 输出）、参考费用、请求次数 三口径切换；
 * - 全部 SVG 路径通过 useMemo 缓存，鼠标悬浮仅移动轻量化指示线与浮卡，保持高帧率流畅交互。
 */
export const OverviewTrendChart = memo(function OverviewTrendChart({
  buckets,
  granularityLabel,
}: OverviewTrendChartProps) {
  const [mode, setMode] = useState<MetricMode>('tokens');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradPrimaryId = useId();
  const gradSecondaryId = useId();

  const width = 620;
  const height = 186;
  const padTop = 18;
  const padBottom = 26;
  const padLeft = 18;
  const padRight = 18;
  const baseY = height - padBottom;
  const usableW = width - padLeft - padRight;
  const usableH = baseY - padTop;

  const computed = useMemo(() => {
    const n = buckets.length;
    if (n === 0) {
      return {
        xs: [] as number[],
        primaryCoords: [] as PointCoord[],
        secondaryCoords: [] as PointCoord[],
        tertiaryCoords: [] as PointCoord[],
        primaryPath: { line: '', area: '' },
        secondaryPath: { line: '', area: '' },
        tertiaryPath: { line: '', area: '' },
        maxVal: 1,
      };
    }

    const xs = buckets.map((_, i) =>
      n > 1 ? padLeft + (i / (n - 1)) * usableW : padLeft + usableW / 2,
    );

    let maxVal = 1;
    if (mode === 'tokens') {
      maxVal = Math.max(
        ...buckets.map((b) => Math.max(b.cacheRead, b.inputTokens, b.outputTokens)),
        1,
      );
    } else if (mode === 'cost') {
      maxVal = Math.max(...buckets.map((b) => b.costUsd), 0.01);
    } else {
      maxVal = Math.max(...buckets.map((b) => b.requests), 1);
    }

    const toY = (v: number) => baseY - (v / maxVal) * usableH;

    if (mode === 'tokens') {
      const cacheCoords = buckets.map((b, i) => ({ x: xs[i], y: toY(b.cacheRead) }));
      const inputCoords = buckets.map((b, i) => ({ x: xs[i], y: toY(b.inputTokens) }));
      const outputCoords = buckets.map((b, i) => ({ x: xs[i], y: toY(b.outputTokens) }));
      return {
        xs,
        primaryCoords: cacheCoords,
        secondaryCoords: inputCoords,
        tertiaryCoords: outputCoords,
        primaryPath: buildSmoothPath(cacheCoords, baseY),
        secondaryPath: buildSmoothPath(inputCoords, baseY),
        tertiaryPath: buildSmoothPath(outputCoords, baseY),
        maxVal,
      };
    }

    const vals = buckets.map((b) => (mode === 'cost' ? b.costUsd : b.requests));
    const singleCoords = vals.map((v, i) => ({ x: xs[i], y: toY(v) }));
    return {
      xs,
      primaryCoords: singleCoords,
      secondaryCoords: [] as PointCoord[],
      tertiaryCoords: [] as PointCoord[],
      primaryPath: buildSmoothPath(singleCoords, baseY),
      secondaryPath: { line: '', area: '' },
      tertiaryPath: { line: '', area: '' },
      maxVal,
    };
  }, [buckets, mode, baseY, usableH, usableW]);

  const hovered = hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;
  const hoverX = hoveredIdx !== null ? computed.xs[hoveredIdx] ?? width / 2 : width / 2;
  const hoverPctX = Math.min(78, Math.max(22, (hoverX / width) * 100));
  const primaryColor = mode === 'cost' ? '#10B981' : '#007AFF';

  // 决定 X 轴显示标签步长，避免标签拥挤重叠
  const labelStep = buckets.length > 9 ? 2 : 1;

  return (
    <div className="flex flex-col h-full justify-between gap-3">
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
                <span className="w-2.5 h-[2.5px] rounded-full bg-[#007AFF]" /> 缓存读取
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-[2.5px] rounded-full bg-[#6366F1]" /> 新增输入
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-[2.5px] rounded-full bg-[#10B981]" /> 输出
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
                      ? 'bg-[var(--tp-card-bg)] text-[var(--tp-text-primary)]'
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

      {/* 折线统计图主体 */}
      <div
        className="relative flex-1 min-h-[202px] rounded-2xl bg-[var(--tp-surface-subtle)]/70 px-3 pt-10 pb-1 flex flex-col justify-end select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {hovered && (
          <div
            style={{
              left: `${hoverPctX}%`,
              transform: 'translateX(-50%)',
              backgroundColor: 'var(--tp-card-bg)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            }}
            className="pointer-events-none absolute top-2 z-20 px-3 py-1.5 rounded-xl border border-[var(--tp-divider)] text-[11.5px] whitespace-nowrap tabular-nums"
          >
            <div className="flex items-center justify-between gap-4 font-semibold text-[var(--tp-text-primary)]">
              <span>
                {/^\d{4}-\d{2}-\d{2}$/.test(hovered.key) ? hovered.key : hovered.label}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {formatCost(hovered.costUsd)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-3 text-[var(--tp-text-secondary)]">
              <span className="text-[#007AFF]">缓存 {formatTokensCompact(hovered.cacheRead)}</span>
              <span className="text-[#6366F1]">输入 {formatTokensCompact(hovered.inputTokens)}</span>
              <span className="text-[#10B981]">输出 {formatTokensCompact(hovered.outputTokens)}</span>
              <span>{hovered.requests} 次</span>
            </div>
          </div>
        )}

        {buckets.length > 0 ? (
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[186px] overflow-visible">
            <defs>
              <linearGradient id={gradPrimaryId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primaryColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={primaryColor} stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id={gradSecondaryId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366F1" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#6366F1" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* 水平网格参考线 */}
            {[0, 0.5, 1].map((t) => {
              const y = padTop + t * usableH;
              return (
                <line
                  key={t}
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-300/60 dark:text-slate-700/70"
                  strokeWidth="1"
                  strokeDasharray={t === 1 ? undefined : '3 4'}
                />
              );
            })}

            {/* 面积渐变 */}
            {computed.primaryPath.area && (
              <path d={computed.primaryPath.area} fill={`url(#${gradPrimaryId})`} />
            )}
            {mode === 'tokens' && computed.secondaryPath.area && (
              <path d={computed.secondaryPath.area} fill={`url(#${gradSecondaryId})`} />
            )}

            {/* 折线主体 */}
            {mode === 'tokens' && computed.tertiaryPath.line && (
              <path
                d={computed.tertiaryPath.line}
                fill="none"
                stroke="#10B981"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
            {mode === 'tokens' && computed.secondaryPath.line && (
              <path
                d={computed.secondaryPath.line}
                fill="none"
                stroke="#6366F1"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            )}
            {computed.primaryPath.line && (
              <path
                d={computed.primaryPath.line}
                fill="none"
                stroke={primaryColor}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            )}

            {/* 悬浮垂直准星与高光节点 */}
            {hoveredIdx !== null && computed.primaryCoords[hoveredIdx] && (
              <>
                <line
                  x1={hoverX}
                  x2={hoverX}
                  y1={padTop}
                  y2={baseY}
                  stroke="#94A3B8"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                />
                <circle
                  cx={computed.primaryCoords[hoveredIdx].x}
                  cy={computed.primaryCoords[hoveredIdx].y}
                  r="4.5"
                  fill={primaryColor}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                {mode === 'tokens' && computed.secondaryCoords[hoveredIdx] && (
                  <circle
                    cx={computed.secondaryCoords[hoveredIdx].x}
                    cy={computed.secondaryCoords[hoveredIdx].y}
                    r="3.8"
                    fill="#6366F1"
                    stroke="#FFFFFF"
                    strokeWidth="1.8"
                  />
                )}
                {mode === 'tokens' && computed.tertiaryCoords[hoveredIdx] && (
                  <circle
                    cx={computed.tertiaryCoords[hoveredIdx].x}
                    cy={computed.tertiaryCoords[hoveredIdx].y}
                    r="3.5"
                    fill="#10B981"
                    stroke="#FFFFFF"
                    strokeWidth="1.8"
                  />
                )}
              </>
            )}

            {/* X 轴刻度标签 */}
            {buckets.map((b, i) => {
              const showLabel =
                i === 0 || i === buckets.length - 1 || i % labelStep === 0;
              if (!showLabel && hoveredIdx !== i) return null;
              return (
                <text
                  key={b.key}
                  x={computed.xs[i]}
                  y={height - 6}
                  textAnchor={i === 0 ? 'start' : i === buckets.length - 1 ? 'end' : 'middle'}
                  className={`text-[10.5px] tabular-nums ${
                    hoveredIdx === i
                      ? 'fill-[var(--tp-accent)] font-semibold'
                      : 'fill-[var(--tp-text-muted)]'
                  }`}
                >
                  {b.label}
                </text>
              );
            })}

            {/* 隐形分列热区（零 mousemove 几何计算，丝滑响应） */}
            {computed.xs.map((x, i) => {
              const stepW = buckets.length > 1 ? usableW / (buckets.length - 1) : usableW;
              return (
                <rect
                  key={`hit-${i}`}
                  x={Math.max(0, x - stepW / 2)}
                  y={0}
                  width={stepW}
                  height={height}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(i)}
                />
              );
            })}
          </svg>
        ) : (
          <div className="h-[186px] flex items-center justify-center text-[12.5px] text-[var(--tp-text-muted)]">
            暂无趋势数据
          </div>
        )}
      </div>
    </div>
  );
});
