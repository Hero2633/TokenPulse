import { memo, useId, useMemo, useState } from 'react';
import { formatCost, formatTokensCompact } from '../lib/format';
import type { TimeBucket } from '../types/api';

type MetricMode = 'tokens' | 'cost' | 'requests';
export type ScaleMode = 'linear' | 'log';
type TokenSeriesKey = 'cacheRead' | 'input' | 'output';

interface OverviewTrendChartProps {
  buckets: TimeBucket[];
  granularityLabel: string;
}

const modeTabs: Array<{ id: MetricMode; label: string }> = [
  { id: 'tokens', label: 'Token 构成' },
  { id: 'cost', label: '参考费用' },
  { id: 'requests', label: '请求次数' },
];

export interface PointCoord {
  x: number;
  y: number;
}

/**
 * 根据连续坐标点构造平滑三次贝塞尔折线与闭合填充面积路径。
 */
export function buildSmoothPath(
  coords: PointCoord[],
  baseY: number,
): { line: string; area: string } {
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
 * 线性 / 对数坐标比例转换器（兼容小额费用小数与百万级 Token 大跨度场景）。
 */
export function createScaleMapper(maxVal: number, scale: ScaleMode) {
  const safeMax = Math.max(maxVal, 1e-6);
  const unitScale = safeMax < 10 ? 1000 : 1;
  const logDenom = Math.log1p(safeMax * unitScale);

  const toRatio = (v: number): number => {
    if (v <= 0) return 0;
    if (scale === 'log' && logDenom > 0) {
      return Math.min(1, Math.max(0, Math.log1p(v * unitScale) / logDenom));
    }
    return Math.min(1, Math.max(0, v / safeMax));
  };

  const fromRatio = (r: number): number => {
    if (r <= 0) return 0;
    if (scale === 'log' && logDenom > 0) {
      return Math.expm1(r * logDenom) / unitScale;
    }
    return r * safeMax;
  };

  return { toRatio, fromRatio };
}

/**
 * 首页时间序列折线统计图：
 * - 顶部 4 项紧凑走势摘要（窗口峰值 / 活跃均值 / 活跃时段 / 窗口累计），消除空白提升信息密度；
 * - 左侧 4 档 Y 轴刻度 + 均值参考线 + 峰值自动标注点 + 线性/对数比例切换 + 可点击开关图例；
 * - 支持 Token 构成（缓存读取 / 新增输入 / 输出）、参考费用、请求次数三口径切换。
 */
export const OverviewTrendChart = memo(function OverviewTrendChart({
  buckets,
  granularityLabel,
}: OverviewTrendChartProps) {
  const [mode, setMode] = useState<MetricMode>('tokens');
  const [scale, setScale] = useState<ScaleMode>('linear');
  const [visibleSeries, setVisibleSeries] = useState<Record<TokenSeriesKey, boolean>>({
    cacheRead: true,
    input: true,
    output: true,
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradPrimaryId = useId();
  const gradSecondaryId = useId();

  const width = 680;
  const height = 228;
  const padTop = 22;
  const padBottom = 26;
  const padLeft = 48;
  const padRight = 18;
  const baseY = height - padBottom;
  const usableW = width - padLeft - padRight;
  const usableH = baseY - padTop;

  const toggleTokenSeries = (key: TokenSeriesKey) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.cacheRead && !next.input && !next.output) {
        return prev; // 至少保留一条折线可见
      }
      return next;
    });
  };

  const formatMetricVal = (v: number): string => {
    if (mode === 'cost') return formatCost(v);
    if (mode === 'requests') return `${Math.round(v)}`;
    return formatTokensCompact(v);
  };

  // 计算顶部 4 项摘要与折线几何坐标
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
        yTicks: [] as Array<{ y: number; label: string }>,
        avgY: null as number | null,
        avgVal: 0,
        peakIdx: -1,
        peakVal: 0,
        peakLabel: '—',
        activeCount: 0,
        totalSum: 0,
        mainVals: [] as number[],
      };
    }

    const xs = buckets.map((_, i) =>
      n > 1 ? padLeft + (i / (n - 1)) * usableW : padLeft + usableW / 2,
    );

    // 主指标序列（Token 模式按当前可见系列之和作为单桶总量，同时绘分项曲线）
    const bucketMainVals = buckets.map((b) => {
      if (mode === 'cost') return b.costUsd;
      if (mode === 'requests') return b.requests;
      return (
        (visibleSeries.cacheRead ? b.cacheRead : 0) +
        (visibleSeries.input ? b.inputTokens : 0) +
        (visibleSeries.output ? b.outputTokens : 0)
      );
    });

    const activeBuckets = buckets.filter((b) => b.requests > 0);
    const activeCount = activeBuckets.length;
    const totalSum = bucketMainVals.reduce((s, v) => s + v, 0);

    // 确定单曲线或分项曲线的峰值用于 Y 轴上限
    let maxVal = 0;
    let peakIdx = -1;
    let peakVal = 0;
    if (mode === 'tokens') {
      buckets.forEach((b, i) => {
        const cand = Math.max(
          visibleSeries.cacheRead ? b.cacheRead : 0,
          visibleSeries.input ? b.inputTokens : 0,
          visibleSeries.output ? b.outputTokens : 0,
        );
        if (cand > maxVal) {
          maxVal = cand;
          peakIdx = i;
          peakVal = cand;
        }
      });
      if (maxVal <= 0) maxVal = 1;
    } else {
      bucketMainVals.forEach((v, i) => {
        if (v > maxVal) {
          maxVal = v;
          peakIdx = i;
          peakVal = v;
        }
      });
      if (maxVal <= 0) maxVal = mode === 'cost' ? 0.01 : 1;
    }

    // 活跃均值参考线（Token 模式下对当前可见系列中的主系列求活跃均值）
    const refSeries =
      mode === 'tokens'
        ? buckets.map((b) =>
            visibleSeries.cacheRead
              ? b.cacheRead
              : visibleSeries.input
                ? b.inputTokens
                : b.outputTokens,
          )
        : bucketMainVals;
    const nonZeroRef = refSeries.filter((v) => v > 0);
    const avgVal =
      nonZeroRef.length > 0
        ? nonZeroRef.reduce((s, v) => s + v, 0) / nonZeroRef.length
        : 0;

    const { toRatio, fromRatio } = createScaleMapper(maxVal, scale);
    const toY = (v: number) => baseY - toRatio(v) * usableH;

    const yTicks = [0, 1 / 3, 2 / 3, 1].map((r) => ({
      y: baseY - r * usableH,
      label: formatMetricVal(fromRatio(r)),
    }));
    const avgY = avgVal > 0 && nonZeroRef.length > 1 ? toY(avgVal) : null;

    const peakLabel =
      peakIdx >= 0
        ? /^\d{4}-\d{2}-\d{2}$/.test(buckets[peakIdx].key)
          ? buckets[peakIdx].key.slice(5)
          : buckets[peakIdx].label
        : '—';

    if (mode === 'tokens') {
      const cacheCoords = visibleSeries.cacheRead
        ? buckets.map((b, i) => ({ x: xs[i], y: toY(b.cacheRead) }))
        : [];
      const inputCoords = visibleSeries.input
        ? buckets.map((b, i) => ({ x: xs[i], y: toY(b.inputTokens) }))
        : [];
      const outputCoords = visibleSeries.output
        ? buckets.map((b, i) => ({ x: xs[i], y: toY(b.outputTokens) }))
        : [];
      return {
        xs,
        primaryCoords: cacheCoords,
        secondaryCoords: inputCoords,
        tertiaryCoords: outputCoords,
        primaryPath: buildSmoothPath(cacheCoords, baseY),
        secondaryPath: buildSmoothPath(inputCoords, baseY),
        tertiaryPath: buildSmoothPath(outputCoords, baseY),
        yTicks,
        avgY,
        avgVal,
        peakIdx,
        peakVal,
        peakLabel,
        activeCount,
        totalSum,
        mainVals: refSeries,
      };
    }

    const singleCoords = bucketMainVals.map((v, i) => ({ x: xs[i], y: toY(v) }));
    return {
      xs,
      primaryCoords: singleCoords,
      secondaryCoords: [] as PointCoord[],
      tertiaryCoords: [] as PointCoord[],
      primaryPath: buildSmoothPath(singleCoords, baseY),
      secondaryPath: { line: '', area: '' },
      tertiaryPath: { line: '', area: '' },
      yTicks,
      avgY,
      avgVal,
      peakIdx,
      peakVal,
      peakLabel,
      activeCount,
      totalSum,
      mainVals: bucketMainVals,
    };
  }, [buckets, mode, scale, visibleSeries, baseY, usableH, usableW]);

  const hovered = hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;
  const hoverX = hoveredIdx !== null ? computed.xs[hoveredIdx] ?? width / 2 : width / 2;
  const hoverPctX = Math.min(76, Math.max(24, (hoverX / width) * 100));
  const primaryColor = mode === 'cost' ? '#10B981' : '#007AFF';
  const labelStep = buckets.length > 9 ? 2 : 1;

  // 峰值标注点所属坐标（在 Token 模式下自动找主峰所在坐标）
  const peakPoint = useMemo(() => {
    if (computed.peakIdx < 0 || computed.peakVal <= 0) return null;
    const x = computed.xs[computed.peakIdx];
    const { toRatio } = createScaleMapper(computed.peakVal, scale);
    const y = baseY - toRatio(computed.peakVal) * usableH;
    return { x, y };
  }, [computed.peakIdx, computed.peakVal, computed.xs, scale, baseY, usableH]);

  const primarySeriesCoords =
    mode === 'tokens'
      ? visibleSeries.cacheRead
        ? computed.primaryCoords
        : visibleSeries.input
          ? computed.secondaryCoords
          : computed.tertiaryCoords
      : computed.primaryCoords;

  return (
    <div className="flex flex-col h-full justify-between gap-2.5">
      {/* 标题 + 可点击图例 + 比例与口径切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[14.5px] font-semibold text-[var(--tp-text-primary)]">
            消耗趋势
          </h2>
          <span className="text-[11.5px] px-2 py-0.5 rounded-md bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)]">
            {granularityLabel}
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {mode === 'tokens' && (
            <div className="hidden sm:flex items-center gap-1.5 text-[11px]">
              {(
                [
                  { key: 'cacheRead', label: '缓存读取', color: '#007AFF' },
                  { key: 'input', label: '新增输入', color: '#6366F1' },
                  { key: 'output', label: '输出', color: '#10B981' },
                ] as Array<{ key: TokenSeriesKey; label: string; color: string }>
              ).map((item) => {
                const on = visibleSeries[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleTokenSeries(item.key)}
                    title={on ? '点击隐藏该曲线' : '点击显示该曲线'}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md transition-opacity cursor-pointer ${
                      on
                        ? 'text-[var(--tp-text-secondary)] hover:bg-[var(--tp-surface-subtle)]'
                        : 'opacity-40 text-[var(--tp-text-muted)] line-through'
                    }`}
                  >
                    <span
                      className="w-2.5 h-[2.5px] rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* 线性 / 对数切换 */}
          <div
            className="flex items-center bg-[var(--tp-surface-subtle)] p-0.5 rounded-xl"
            title="当峰值与历史跨度悬殊时，可切换对数刻度放大细节波动"
          >
            {(
              [
                { id: 'linear', label: '线性' },
                { id: 'log', label: '对数' },
              ] as Array<{ id: ScaleMode; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setScale(s.id)}
                className={`h-7 px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  scale === s.id
                    ? 'bg-[var(--tp-card-bg)] text-[var(--tp-text-primary)]'
                    : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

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

      {/* 顶部 4 项紧凑走势摘要条 */}
      {buckets.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">峰值</span>
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)] truncate">
              {formatMetricVal(computed.peakVal)}
              <span className="ml-1 text-[10.5px] font-normal text-[var(--tp-text-muted)]">
                · {computed.peakLabel}
              </span>
            </span>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">活跃均值</span>
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)]">
              {computed.avgVal > 0 ? formatMetricVal(computed.avgVal) : '—'}
            </span>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">活跃时段</span>
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)]">
              {computed.activeCount} / {buckets.length}
            </span>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">窗口累计</span>
            <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
              {formatMetricVal(computed.totalSum)}
            </span>
          </div>
        </div>
      )}

      {/* 折线统计图主体 */}
      <div
        className="relative flex-1 min-h-[224px] rounded-2xl bg-[var(--tp-surface-subtle)]/70 px-2.5 py-2 flex flex-col justify-center select-none"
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
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full min-h-[214px] overflow-visible">
            <defs>
              <linearGradient id={gradPrimaryId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primaryColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={primaryColor} stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id={gradSecondaryId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366F1" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#6366F1" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* 左侧 Y 轴 4 档刻度 + 水平网格线 */}
            {computed.yTicks.map((tk, idx) => (
              <g key={idx}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={tk.y}
                  y2={tk.y}
                  stroke="currentColor"
                  className={
                    idx === 0
                      ? 'text-slate-300/80 dark:text-slate-700/80'
                      : 'text-slate-300/55 dark:text-slate-700/60'
                  }
                  strokeWidth="1"
                  strokeDasharray={idx === 0 ? undefined : '3 4'}
                />
                <text
                  x={padLeft - 6}
                  y={tk.y + 3.5}
                  textAnchor="end"
                  className="text-[10px] fill-[var(--tp-text-muted)] tabular-nums"
                >
                  {tk.label}
                </text>
              </g>
            ))}

            {/* 活跃均值参考虚线 */}
            {computed.avgY !== null && (
              <g>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={computed.avgY}
                  y2={computed.avgY}
                  stroke="#F59E0B"
                  strokeOpacity="0.6"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight - 2}
                  y={Math.max(padTop + 9, computed.avgY - 4)}
                  textAnchor="end"
                  className="text-[9.5px] fill-amber-600 dark:fill-amber-400 font-medium tabular-nums"
                >
                  均线 {formatMetricVal(computed.avgVal)}
                </text>
              </g>
            )}

            {/* 悬浮垂直光带 */}
            {hoveredIdx !== null && (
              <rect
                x={Math.max(padLeft, hoverX - 16)}
                y={padTop}
                width={32}
                height={usableH}
                rx={6}
                fill={primaryColor}
                fillOpacity="0.07"
              />
            )}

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
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            )}

            {/* 常规非零节点圆点 */}
            {primarySeriesCoords.map((p, i) => {
              if (buckets[i]?.requests <= 0 || i === hoveredIdx || i === computed.peakIdx) {
                return null;
              }
              return (
                <circle
                  key={`dot-${i}`}
                  cx={p.x}
                  cy={p.y}
                  r="2.6"
                  fill={primaryColor}
                  stroke="var(--tp-card-bg)"
                  strokeWidth="1.2"
                />
              );
            })}

            {/* 自动峰值点高亮标注 */}
            {peakPoint && hoveredIdx !== computed.peakIdx && (
              <g>
                <circle
                  cx={peakPoint.x}
                  cy={peakPoint.y}
                  r="4.2"
                  fill={primaryColor}
                  stroke="#FFFFFF"
                  strokeWidth="1.8"
                />
                <text
                  x={peakPoint.x}
                  y={Math.max(12, peakPoint.y - 8)}
                  textAnchor={
                    peakPoint.x < padLeft + 64
                      ? 'start'
                      : peakPoint.x > width - padRight - 64
                        ? 'end'
                        : 'middle'
                  }
                  className="text-[10px] font-semibold fill-[var(--tp-accent)] tabular-nums"
                >
                  峰值 {formatMetricVal(computed.peakVal)}
                </text>
              </g>
            )}

            {/* 悬浮垂直准星与多线高光节点 */}
            {hoveredIdx !== null && (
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
                {computed.primaryCoords[hoveredIdx] && (
                  <circle
                    cx={computed.primaryCoords[hoveredIdx].x}
                    cy={computed.primaryCoords[hoveredIdx].y}
                    r="4.6"
                    fill={primaryColor}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                )}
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

            {/* 隐形分列热区 */}
            {computed.xs.map((x, i) => {
              const stepW = buckets.length > 1 ? usableW / (buckets.length - 1) : usableW;
              return (
                <rect
                  key={`hit-${i}`}
                  x={Math.max(padLeft - 4, x - stepW / 2)}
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
          <div className="h-[214px] flex items-center justify-center text-[12.5px] text-[var(--tp-text-muted)]">
            暂无趋势数据
          </div>
        )}
      </div>
    </div>
  );
});
