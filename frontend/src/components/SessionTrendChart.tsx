import { ExternalLink, Layers, X } from 'lucide-react';
import { memo, useId, useMemo, useState } from 'react';
import {
  formatCost,
  formatDateTime,
  formatPercent,
  formatTokensCompact,
  getCacheHitStyle,
} from '../lib/format';
import type { SessionStepPoint } from '../types/api';
import {
  buildSmoothPath,
  createScaleMapper,
  type PointCoord,
  type ScaleMode,
} from './OverviewTrendChart';

type SessionMetricMode = 'context' | 'hitRate' | 'cost';
type ContextSeriesKey = 'contextTotal' | 'cacheRead' | 'inputTokens';

interface SessionTrendChartProps {
  steps: SessionStepPoint[];
  selectedStepIdx: number | null;
  onSelectStep: (step: SessionStepPoint) => void;
  onClearSelection: () => void;
  onOpenStepDetail: (step: SessionStepPoint) => void;
}

const modeTabs: Array<{ id: SessionMetricMode; label: string }> = [
  { id: 'context', label: '上下文增长' },
  { id: 'hitRate', label: '缓存命中率' },
  { id: 'cost', label: '单步费用' },
];

/**
 * 会话分析高密度交互折线图：
 * - 支持 上下文增长 / 缓存命中率 / 单步费用 三口径切换，以及 线性/对数 刻度切换；
 * - 顶部 4 项会话走势速览条 + 左侧 4 档 Y 轴 + 均线/85%优秀参考线 + 自动峰值点；
 * - 悬浮实时显示完整时间与多维 Token 数据浮卡，点击节点与下方明细表双向联动定位。
 */
export const SessionTrendChart = memo(function SessionTrendChart({
  steps,
  selectedStepIdx,
  onSelectStep,
  onClearSelection,
  onOpenStepDetail,
}: SessionTrendChartProps) {
  const [mode, setMode] = useState<SessionMetricMode>('context');
  const [scale, setScale] = useState<ScaleMode>('linear');
  const [visibleSeries, setVisibleSeries] = useState<Record<ContextSeriesKey, boolean>>({
    contextTotal: true,
    cacheRead: true,
    inputTokens: true,
  });
  const [hoveredPos, setHoveredPos] = useState<number | null>(null);
  const gradPrimaryId = useId();
  const gradSecondaryId = useId();

  const width = 680;
  const height = 216;
  const padTop = 22;
  const padBottom = 24;
  const padLeft = 48;
  const padRight = 18;
  const baseY = height - padBottom;
  const usableW = width - padLeft - padRight;
  const usableH = baseY - padTop;

  const toggleSeries = (key: ContextSeriesKey) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.contextTotal && !next.cacheRead && !next.inputTokens) {
        return prev;
      }
      return next;
    });
  };

  const effectiveScale: ScaleMode = mode === 'hitRate' ? 'linear' : scale;

  const formatMetricVal = (v: number): string => {
    if (mode === 'hitRate') return `${v.toFixed(0)}%`;
    if (mode === 'cost') return formatCost(v);
    return formatTokensCompact(v);
  };

  // 顶部 4 项会话走势速览指标
  const summary = useMemo(() => {
    if (steps.length === 0) {
      return {
        peakCtx: 0,
        peakCtxStep: 0,
        avgCtx: 0,
        avgCost: 0,
        highHitCount: 0,
        highHitPct: 0,
        totalOutput: 0,
      };
    }
    let peakCtx = 0;
    let peakCtxStep = steps[0].stepIndex;
    let ctxSum = 0;
    let costSum = 0;
    let highHitCount = 0;
    let totalOutput = 0;
    for (const st of steps) {
      if (st.contextTotal > peakCtx) {
        peakCtx = st.contextTotal;
        peakCtxStep = st.stepIndex;
      }
      ctxSum += st.contextTotal;
      costSum += st.costUsd;
      totalOutput += st.outputTokens;
      if (st.cacheHitRate >= 85) {
        highHitCount++;
      }
    }
    return {
      peakCtx,
      peakCtxStep,
      avgCtx: ctxSum / steps.length,
      avgCost: costSum / steps.length,
      highHitCount,
      highHitPct: (highHitCount / steps.length) * 100,
      totalOutput,
    };
  }, [steps]);

  const selectedPos = useMemo(() => {
    if (selectedStepIdx === null) return -1;
    return steps.findIndex((s) => s.stepIndex === selectedStepIdx);
  }, [steps, selectedStepIdx]);

  const selectedStepObj = selectedPos >= 0 ? steps[selectedPos] : null;

  const computed = useMemo(() => {
    const n = steps.length;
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
        refY: null as number | null,
        refText: '',
        refColor: '#F59E0B',
        peakPos: -1,
        peakVal: 0,
      };
    }

    const xs = steps.map((_, i) =>
      n > 1 ? padLeft + (i / (n - 1)) * usableW : padLeft + usableW / 2,
    );

    let maxVal = 1;
    let peakPos = -1;
    let peakVal = 0;

    if (mode === 'hitRate') {
      maxVal = 100;
      steps.forEach((st, i) => {
        if (st.cacheHitRate > peakVal) {
          peakVal = st.cacheHitRate;
          peakPos = i;
        }
      });
    } else if (mode === 'cost') {
      maxVal = 0;
      steps.forEach((st, i) => {
        if (st.costUsd > maxVal) {
          maxVal = st.costUsd;
          peakPos = i;
          peakVal = st.costUsd;
        }
      });
      if (maxVal <= 0) maxVal = 0.01;
    } else {
      maxVal = 0;
      steps.forEach((st, i) => {
        const cand = Math.max(
          visibleSeries.contextTotal ? st.contextTotal : 0,
          visibleSeries.cacheRead ? st.cacheRead : 0,
          visibleSeries.inputTokens ? st.inputTokens : 0,
        );
        if (cand > maxVal) {
          maxVal = cand;
          peakPos = i;
          peakVal = cand;
        }
      });
      if (maxVal <= 0) maxVal = 1;
    }

    const { toRatio, fromRatio } = createScaleMapper(maxVal, effectiveScale);
    const toY = (v: number) => baseY - toRatio(v) * usableH;

    const yTicks = [0, 1 / 3, 2 / 3, 1].map((r) => ({
      y: baseY - r * usableH,
      label: formatMetricVal(fromRatio(r)),
    }));

    // 参考虚线：hitRate 固定 85% 优秀线；context / cost 显示步均参考线
    let refY: number | null = null;
    let refText = '';
    let refColor = '#F59E0B';
    if (mode === 'hitRate') {
      refY = toY(85);
      refText = '85% 优秀线';
      refColor = '#10B981';
    } else if (n > 1) {
      const avg =
        mode === 'cost'
          ? summary.avgCost
          : visibleSeries.contextTotal
            ? summary.avgCtx
            : visibleSeries.cacheRead
              ? steps.reduce((s, x) => s + x.cacheRead, 0) / n
              : steps.reduce((s, x) => s + x.inputTokens, 0) / n;
      if (avg > 0) {
        refY = toY(avg);
        refText = `均值 ${formatMetricVal(avg)}`;
      }
    }

    if (mode === 'context') {
      const ctxCoords = visibleSeries.contextTotal
        ? steps.map((st, i) => ({ x: xs[i], y: toY(st.contextTotal) }))
        : [];
      const cacheCoords = visibleSeries.cacheRead
        ? steps.map((st, i) => ({ x: xs[i], y: toY(st.cacheRead) }))
        : [];
      const inCoords = visibleSeries.inputTokens
        ? steps.map((st, i) => ({ x: xs[i], y: toY(st.inputTokens) }))
        : [];
      return {
        xs,
        primaryCoords: ctxCoords,
        secondaryCoords: cacheCoords,
        tertiaryCoords: inCoords,
        primaryPath: buildSmoothPath(ctxCoords, baseY),
        secondaryPath: buildSmoothPath(cacheCoords, baseY),
        tertiaryPath: buildSmoothPath(inCoords, baseY),
        yTicks,
        refY,
        refText,
        refColor,
        peakPos,
        peakVal,
      };
    }

    const singleCoords = steps.map((st, i) => ({
      x: xs[i],
      y: toY(mode === 'hitRate' ? st.cacheHitRate : st.costUsd),
    }));
    return {
      xs,
      primaryCoords: singleCoords,
      secondaryCoords: [] as PointCoord[],
      tertiaryCoords: [] as PointCoord[],
      primaryPath: buildSmoothPath(singleCoords, baseY),
      secondaryPath: { line: '', area: '' },
      tertiaryPath: { line: '', area: '' },
      yTicks,
      refY,
      refText,
      refColor,
      peakPos,
      peakVal,
    };
  }, [steps, mode, effectiveScale, visibleSeries, summary, baseY, usableH, usableW]);

  const hovered = hoveredPos !== null ? steps[hoveredPos] ?? null : null;
  const hoveredHit = hovered ? getCacheHitStyle(hovered.cacheHitRate) : null;
  const hoverX = hoveredPos !== null ? computed.xs[hoveredPos] ?? width / 2 : width / 2;
  const hoverPctX = Math.min(76, Math.max(24, (hoverX / width) * 100));

  const primaryColor =
    mode === 'cost' ? '#10B981' : mode === 'hitRate' ? '#0EA5E9' : '#007AFF';

  const activeMainCoords =
    mode === 'context'
      ? visibleSeries.contextTotal
        ? computed.primaryCoords
        : visibleSeries.cacheRead
          ? computed.secondaryCoords
          : computed.tertiaryCoords
      : computed.primaryCoords;

  const peakCoord =
    computed.peakPos >= 0 ? activeMainCoords[computed.peakPos] ?? null : null;

  // X 轴最多约 8 个稀疏刻度（首尾必显）
  const labelStride = steps.length > 8 ? Math.ceil(steps.length / 8) : 1;
  const showAllDots = steps.length <= 40;

  return (
    <div className="space-y-2.5">
      {/* 头部标题、锁定状态胶囊、图例与比例/口径开关 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-[var(--tp-accent)]" />
            上下文增长轨迹
          </span>
          {selectedStepObj && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] text-[11.5px] font-medium tabular-nums">
              <span>已选 #{selectedStepObj.stepIndex}</span>
              <span>·</span>
              <span>上下文 {formatTokensCompact(selectedStepObj.contextTotal)}</span>
              <button
                type="button"
                onClick={() => onOpenStepDetail(selectedStepObj)}
                className="ml-1 inline-flex items-center gap-0.5 underline hover:opacity-80 cursor-pointer"
              >
                详情 <ExternalLink className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onClearSelection}
                title="取消选中"
                className="ml-0.5 hover:opacity-70 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'context' && (
            <div className="hidden sm:flex items-center gap-1.5 text-[11px]">
              {(
                [
                  { key: 'contextTotal', label: '总上下文', color: '#007AFF' },
                  { key: 'cacheRead', label: '缓存读取', color: '#0EA5E9' },
                  { key: 'inputTokens', label: '新增输入', color: '#6366F1' },
                ] as Array<{ key: ContextSeriesKey; label: string; color: string }>
              ).map((item) => {
                const on = visibleSeries[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleSeries(item.key)}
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

          {mode !== 'hitRate' && (
            <div
              className="flex items-center bg-[var(--tp-surface-subtle)] p-0.5 rounded-xl"
              title="切换线性 / 对数坐标比例"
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

      {/* 会话走势 4 项紧凑速览条 */}
      {steps.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">峰值上下文</span>
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)] truncate">
              {formatTokensCompact(summary.peakCtx)}
              <span className="ml-1 text-[10.5px] font-normal text-[var(--tp-text-muted)]">
                · #{summary.peakCtxStep}
              </span>
            </span>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">
              {mode === 'cost' ? '步均费用' : '步均上下文'}
            </span>
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)]">
              {mode === 'cost'
                ? formatCost(summary.avgCost)
                : formatTokensCompact(summary.avgCtx)}
            </span>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">高效缓存步</span>
            <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
              {summary.highHitCount}/{steps.length}
              <span className="ml-1 text-[10.5px] font-normal text-[var(--tp-text-muted)]">
                ({summary.highHitPct.toFixed(0)}%)
              </span>
            </span>
          </div>
          <div className="rounded-xl px-2.5 py-1.5 bg-[var(--tp-surface-subtle)]/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tp-text-muted)]">输出总计</span>
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)]">
              {formatTokensCompact(summary.totalOutput)}
            </span>
          </div>
        </div>
      )}

      {/* 高密度折线图主体 */}
      <div
        className="relative h-[222px] rounded-2xl bg-[var(--tp-surface-subtle)]/80 px-2.5 py-2 flex flex-col justify-center select-none"
        onMouseLeave={() => setHoveredPos(null)}
      >
        {hovered && hoveredHit && (
          <div
            style={{
              left: `${hoverPctX}%`,
              transform: 'translateX(-50%)',
              backgroundColor: 'var(--tp-card-bg)',
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.22)',
            }}
            className="pointer-events-none absolute top-2 z-20 px-3 py-2 rounded-xl border border-[var(--tp-divider)] text-[11.5px] whitespace-nowrap tabular-nums"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-[var(--tp-text-primary)]">
                步序 #{hovered.stepIndex}
                <span className="ml-1.5 font-normal text-[var(--tp-text-muted)]">
                  {formatDateTime(hovered.timestamp)}
                </span>
              </span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10.5px] font-semibold ${hoveredHit.badgeClass}`}>
                命中 {formatPercent(hovered.cacheHitRate)}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3 text-[var(--tp-text-secondary)]">
              <span>
                上下文 <strong className="text-[var(--tp-text-primary)]">{formatTokensCompact(hovered.contextTotal)}</strong>
              </span>
              <span className="text-[#0EA5E9]">缓存 {formatTokensCompact(hovered.cacheRead)}</span>
              <span className="text-[#6366F1]">输入 {formatTokensCompact(hovered.inputTokens)}</span>
              <span>输出 {formatTokensCompact(hovered.outputTokens)}</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {formatCost(hovered.costUsd)}
              </span>
            </div>
          </div>
        )}

        {steps.length > 0 ? (
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
            <defs>
              <linearGradient id={gradPrimaryId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primaryColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={primaryColor} stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id={gradSecondaryId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* 左侧 Y 轴 4 档刻度 + 水平网格 */}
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

            {/* 均线 / 85% 优秀线 */}
            {computed.refY !== null && (
              <g>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={computed.refY}
                  y2={computed.refY}
                  stroke={computed.refColor}
                  strokeOpacity="0.65"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight - 2}
                  y={Math.max(padTop + 9, computed.refY - 4)}
                  textAnchor="end"
                  style={{ fill: computed.refColor }}
                  className="text-[9.5px] font-medium tabular-nums"
                >
                  {computed.refText}
                </text>
              </g>
            )}

            {/* 选中步序常驻定位光带与定位线 */}
            {selectedPos >= 0 && computed.xs[selectedPos] !== undefined && (
              <g>
                <rect
                  x={Math.max(padLeft, computed.xs[selectedPos] - 10)}
                  y={padTop}
                  width={20}
                  height={usableH}
                  rx={5}
                  fill="var(--tp-accent)"
                  fillOpacity="0.1"
                />
                <line
                  x1={computed.xs[selectedPos]}
                  x2={computed.xs[selectedPos]}
                  y1={padTop}
                  y2={baseY}
                  stroke="var(--tp-accent)"
                  strokeWidth="1.4"
                />
              </g>
            )}

            {/* 面积渐变 */}
            {computed.primaryPath.area && (
              <path d={computed.primaryPath.area} fill={`url(#${gradPrimaryId})`} />
            )}
            {mode === 'context' && computed.secondaryPath.area && (
              <path d={computed.secondaryPath.area} fill={`url(#${gradSecondaryId})`} />
            )}

            {/* 折线主体 */}
            {mode === 'context' && computed.tertiaryPath.line && (
              <path
                d={computed.tertiaryPath.line}
                fill="none"
                stroke="#6366F1"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            )}
            {mode === 'context' && computed.secondaryPath.line && (
              <path
                d={computed.secondaryPath.line}
                fill="none"
                stroke="#0EA5E9"
                strokeWidth="2"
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

            {/* 步数 <= 40 时渲染所有节点圆点；步数多时保持曲线清爽高帧率 */}
            {showAllDots &&
              activeMainCoords.map((p, i) => {
                if (i === hoveredPos || i === selectedPos || i === computed.peakPos) {
                  return null;
                }
                return (
                  <circle
                    key={`dot-${i}`}
                    cx={p.x}
                    cy={p.y}
                    r="2.4"
                    fill={primaryColor}
                    stroke="var(--tp-card-bg)"
                    strokeWidth="1.1"
                  />
                );
              })}

            {/* 自动峰值点高亮标注 */}
            {peakCoord && computed.peakVal > 0 && hoveredPos !== computed.peakPos && (
              <g>
                <circle
                  cx={peakCoord.x}
                  cy={peakCoord.y}
                  r="4"
                  fill={primaryColor}
                  stroke="#FFFFFF"
                  strokeWidth="1.7"
                />
                <text
                  x={peakCoord.x}
                  y={Math.max(12, peakCoord.y - 8)}
                  textAnchor={
                    peakCoord.x < padLeft + 64
                      ? 'start'
                      : peakCoord.x > width - padRight - 64
                        ? 'end'
                        : 'middle'
                  }
                  className="text-[10px] font-semibold fill-[var(--tp-accent)] tabular-nums"
                >
                  峰值 {mode === 'hitRate' ? `${computed.peakVal.toFixed(1)}%` : formatMetricVal(computed.peakVal)}
                </text>
              </g>
            )}

            {/* 选中锁定高亮锚点 */}
            {selectedPos >= 0 && activeMainCoords[selectedPos] && (
              <circle
                cx={activeMainCoords[selectedPos].x}
                cy={activeMainCoords[selectedPos].y}
                r="5"
                fill="var(--tp-accent)"
                stroke="#FFFFFF"
                strokeWidth="2.2"
              />
            )}

            {/* 悬浮垂直准星与高光节点 */}
            {hoveredPos !== null && (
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
                {computed.primaryCoords[hoveredPos] && (
                  <circle
                    cx={computed.primaryCoords[hoveredPos].x}
                    cy={computed.primaryCoords[hoveredPos].y}
                    r="4.5"
                    fill={primaryColor}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                )}
                {mode === 'context' && computed.secondaryCoords[hoveredPos] && (
                  <circle
                    cx={computed.secondaryCoords[hoveredPos].x}
                    cy={computed.secondaryCoords[hoveredPos].y}
                    r="3.7"
                    fill="#0EA5E9"
                    stroke="#FFFFFF"
                    strokeWidth="1.8"
                  />
                )}
                {mode === 'context' && computed.tertiaryCoords[hoveredPos] && (
                  <circle
                    cx={computed.tertiaryCoords[hoveredPos].x}
                    cy={computed.tertiaryCoords[hoveredPos].y}
                    r="3.5"
                    fill="#6366F1"
                    stroke="#FFFFFF"
                    strokeWidth="1.8"
                  />
                )}
              </>
            )}

            {/* X 轴步序标签 */}
            {steps.map((st, i) => {
              const showLabel =
                i === 0 || i === steps.length - 1 || i % labelStride === 0;
              if (!showLabel && hoveredPos !== i && selectedPos !== i) return null;
              return (
                <text
                  key={`${st.stepIndex}-${i}`}
                  x={computed.xs[i]}
                  y={height - 5}
                  textAnchor={i === 0 ? 'start' : i === steps.length - 1 ? 'end' : 'middle'}
                  className={`text-[10px] tabular-nums ${
                    selectedPos === i || hoveredPos === i
                      ? 'fill-[var(--tp-accent)] font-semibold'
                      : 'fill-[var(--tp-text-muted)]'
                  }`}
                >
                  #{st.stepIndex}
                </text>
              );
            })}

            {/* 隐形分列热区（悬浮预览 + 点击联动表格） */}
            {computed.xs.map((x, i) => {
              const stepW = steps.length > 1 ? usableW / (steps.length - 1) : usableW;
              return (
                <rect
                  key={`hit-${i}`}
                  x={x - stepW / 2}
                  y={0}
                  width={Math.max(stepW, 2)}
                  height={height}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredPos(i)}
                  onClick={() => onSelectStep(steps[i])}
                />
              );
            })}
          </svg>
        ) : (
          <div className="h-full flex items-center justify-center text-[12.5px] text-[var(--tp-text-muted)]">
            暂无步序记录
          </div>
        )}
      </div>
    </div>
  );
});
