import { ExternalLink, Layers, X } from 'lucide-react';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
  selectedRecordId: string | null;
  onSelectStep: (step: SessionStepPoint) => void;
  onClearSelection: () => void;
  onOpenStepDetail: (step: SessionStepPoint) => void;
}

const modeTabs: Array<{ id: SessionMetricMode; label: string }> = [
  { id: 'context', label: '上下文增长' },
  { id: 'hitRate', label: '缓存命中率' },
  { id: 'cost', label: '单步费用' },
];

interface SessionStaticCanvasProps {
  width: number;
  height: number;
  padTop: number;
  padLeft: number;
  padRight: number;
  baseY: number;
  usableH: number;
  steps: SessionStepPoint[];
  xs: number[];
  activeMainCoords: PointCoord[];
  primaryPath: { line: string; area: string };
  secondaryPath: { line: string; area: string };
  tertiaryPath: { line: string; area: string };
  yTicks: Array<{ y: number; label: string }>;
  refY: number | null;
  refText: string;
  refColor: string;
  peakCoord: PointCoord | null;
  peakPos: number;
  peakText: string;
  selectedPos: number;
  primaryColor: string;
  mode: SessionMetricMode;
  labelStride: number;
  showAllDots: boolean;
  svgRef: React.RefObject<SVGSVGElement | null>;
}

/**
 * 纯静态会话折线底图组件：不接收 hoveredPos，仅在会话切换/口径变化/点击锁定步骤时更新。
 */
const SessionStaticCanvas = memo(function SessionStaticCanvas({
  width,
  height,
  padTop,
  padLeft,
  padRight,
  baseY,
  usableH,
  steps,
  xs,
  activeMainCoords,
  primaryPath,
  secondaryPath,
  tertiaryPath,
  yTicks,
  refY,
  refText,
  refColor,
  peakCoord,
  peakPos,
  peakText,
  selectedPos,
  primaryColor,
  mode,
  labelStride,
  showAllDots,
  svgRef,
}: SessionStaticCanvasProps) {
  const gradPrimaryId = useId();
  const gradSecondaryId = useId();

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-full overflow-visible"
    >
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
      {yTicks.map((tk, idx) => (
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
      {refY !== null && (
        <g>
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={refY}
            y2={refY}
            stroke={refColor}
            strokeOpacity="0.65"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <text
            x={width - padRight - 2}
            y={Math.max(padTop + 9, refY - 4)}
            textAnchor="end"
            style={{ fill: refColor }}
            className="text-[9.5px] font-medium tabular-nums"
          >
            {refText}
          </text>
        </g>
      )}

      {/* 选中步序常驻定位光带与定位线 */}
      {selectedPos >= 0 && xs[selectedPos] !== undefined && (
        <g>
          <rect
            x={Math.max(padLeft, xs[selectedPos] - 10)}
            y={padTop}
            width={20}
            height={usableH}
            rx={5}
            fill="var(--tp-accent)"
            fillOpacity="0.1"
          />
          <line
            x1={xs[selectedPos]}
            x2={xs[selectedPos]}
            y1={padTop}
            y2={baseY}
            stroke="var(--tp-accent)"
            strokeWidth="1.4"
          />
        </g>
      )}

      {/* 面积渐变 */}
      {primaryPath.area && (
        <path d={primaryPath.area} fill={`url(#${gradPrimaryId})`} />
      )}
      {mode === 'context' && secondaryPath.area && (
        <path d={secondaryPath.area} fill={`url(#${gradSecondaryId})`} />
      )}

      {/* 折线主体 */}
      {mode === 'context' && tertiaryPath.line && (
        <path
          d={tertiaryPath.line}
          fill="none"
          stroke="#6366F1"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      )}
      {mode === 'context' && secondaryPath.line && (
        <path
          d={secondaryPath.line}
          fill="none"
          stroke="#0EA5E9"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
      {primaryPath.line && (
        <path
          d={primaryPath.line}
          fill="none"
          stroke={primaryColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      )}

      {/* 步数 <= 40 时渲染所有节点圆点 */}
      {showAllDots &&
        activeMainCoords.map((p, i) => {
          if (i === selectedPos || i === peakPos) return null;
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
      {peakCoord && (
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
            {peakText}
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

      {/* X 轴步序标签 */}
      {steps.map((st, i) => {
        const showLabel =
          i === 0 || i === steps.length - 1 || i % labelStride === 0;
        if (!showLabel && selectedPos !== i) return null;
        return (
          <text
            key={st.recordId || `${st.stepIndex}-${i}`}
            x={xs[i]}
            y={height - 5}
            textAnchor={i === 0 ? 'start' : i === steps.length - 1 ? 'end' : 'middle'}
            className={`text-[10px] tabular-nums ${
              selectedPos === i
                ? 'fill-[var(--tp-accent)] font-semibold'
                : 'fill-[var(--tp-text-muted)]'
            }`}
          >
            #{st.stepIndex}
          </text>
        );
      })}
    </svg>
  );
});

/**
 * 会话分析高密度交互折线图：
 * - 默认过滤子 Agent 独立小上下文步骤（避免折线图产生扎针深槽，总费用与下方明细表仍完整计入），支持一键切换对比；
 * - 静态底图通过 React.memo 隔离，采用容器级 rAF 指针追踪，保持 60fps 丝滑交互。
 */
export const SessionTrendChart = memo(function SessionTrendChart({
  steps,
  selectedRecordId,
  onSelectStep,
  onClearSelection,
  onOpenStepDetail,
}: SessionTrendChartProps) {
  const [mode, setMode] = useState<SessionMetricMode>('context');
  const [scale, setScale] = useState<ScaleMode>('linear');
  const [includeSubagents, setIncludeSubagents] = useState(false);
  const [visibleSeries, setVisibleSeries] = useState<Record<ContextSeriesKey, boolean>>({
    contextTotal: true,
    cacheRead: true,
    inputTokens: true,
  });
  const [hoveredPos, setHoveredPos] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const ctmCacheRef = useRef<{ a: number; e: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const width = 680;
  const height = 216;
  const padTop = 22;
  const padBottom = 24;
  const padLeft = 48;
  const padRight = 18;
  const baseY = height - padBottom;
  const usableW = width - padLeft - padRight;
  const usableH = baseY - padTop;

  const subagentStepCount = useMemo(
    () => steps.filter((s) => Boolean(s.subagentSessionId)).length,
    [steps],
  );

  // 排除子 Agent 独立上下文扎针，保留真实主会话压缩断崖；若无主步骤则全量展示
  const chartSteps = useMemo(() => {
    if (subagentStepCount === 0 || includeSubagents) {
      return steps;
    }
    const mainOnly = steps.filter((s) => !s.subagentSessionId);
    return mainOnly.length > 0 ? mainOnly : steps;
  }, [steps, subagentStepCount, includeSubagents]);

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

  const formatMetricVal = useCallback(
    (v: number): string => {
      if (mode === 'hitRate') return `${v.toFixed(0)}%`;
      if (mode === 'cost') return formatCost(v);
      return formatTokensCompact(v);
    },
    [mode],
  );

  // 顶部 4 项速览：前 3 项对应当前轨迹（主会话/含子任务），输出总计保持全量总账
  const summary = useMemo(() => {
    const totalOutput = steps.reduce((sum, st) => sum + st.outputTokens, 0);
    if (chartSteps.length === 0) {
      return {
        peakCtx: 0,
        peakCtxStep: 0,
        avgCtx: 0,
        avgCost: 0,
        highHitCount: 0,
        highHitPct: 0,
        totalOutput,
      };
    }
    let peakCtx = 0;
    let peakCtxStep = chartSteps[0].stepIndex;
    let ctxSum = 0;
    let costSum = 0;
    let highHitCount = 0;
    for (const st of chartSteps) {
      if (st.contextTotal > peakCtx) {
        peakCtx = st.contextTotal;
        peakCtxStep = st.stepIndex;
      }
      ctxSum += st.contextTotal;
      costSum += st.costUsd;
      if (st.cacheHitRate >= 85) {
        highHitCount++;
      }
    }
    return {
      peakCtx,
      peakCtxStep,
      avgCtx: ctxSum / chartSteps.length,
      avgCost: costSum / chartSteps.length,
      highHitCount,
      highHitPct: (highHitCount / chartSteps.length) * 100,
      totalOutput,
    };
  }, [steps, chartSteps]);

  const selectedPos = useMemo(() => {
    if (!selectedRecordId) return -1;
    return chartSteps.findIndex((s) => s.recordId === selectedRecordId);
  }, [chartSteps, selectedRecordId]);

  const selectedStepObj = useMemo(() => {
    if (!selectedRecordId) return null;
    return steps.find((s) => s.recordId === selectedRecordId) ?? null;
  }, [steps, selectedRecordId]);

  const computed = useMemo(() => {
    const n = chartSteps.length;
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

    const xs = chartSteps.map((_, i) =>
      n > 1 ? padLeft + (i / (n - 1)) * usableW : padLeft + usableW / 2,
    );

    let maxVal = 1;
    let peakPos = -1;
    let peakVal = 0;

    if (mode === 'hitRate') {
      maxVal = 100;
      chartSteps.forEach((st, i) => {
        if (st.cacheHitRate > peakVal) {
          peakVal = st.cacheHitRate;
          peakPos = i;
        }
      });
    } else if (mode === 'cost') {
      maxVal = 0;
      chartSteps.forEach((st, i) => {
        if (st.costUsd > maxVal) {
          maxVal = st.costUsd;
          peakPos = i;
          peakVal = st.costUsd;
        }
      });
      if (maxVal <= 0) maxVal = 0.01;
    } else {
      maxVal = 0;
      chartSteps.forEach((st, i) => {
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
              ? chartSteps.reduce((s, x) => s + x.cacheRead, 0) / n
              : chartSteps.reduce((s, x) => s + x.inputTokens, 0) / n;
      if (avg > 0) {
        refY = toY(avg);
        refText = `均值 ${formatMetricVal(avg)}`;
      }
    }

    if (mode === 'context') {
      const ctxCoords = visibleSeries.contextTotal
        ? chartSteps.map((st, i) => ({ x: xs[i], y: toY(st.contextTotal) }))
        : [];
      const cacheCoords = visibleSeries.cacheRead
        ? chartSteps.map((st, i) => ({ x: xs[i], y: toY(st.cacheRead) }))
        : [];
      const inCoords = visibleSeries.inputTokens
        ? chartSteps.map((st, i) => ({ x: xs[i], y: toY(st.inputTokens) }))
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

    const singleCoords = chartSteps.map((st, i) => ({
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
  }, [chartSteps, mode, effectiveScale, visibleSeries, summary, baseY, usableH, usableW, formatMetricVal]);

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
    computed.peakPos >= 0 && computed.peakVal > 0
      ? activeMainCoords[computed.peakPos] ?? null
      : null;

  const peakText =
    computed.peakVal > 0
      ? `峰值 ${mode === 'hitRate' ? `${computed.peakVal.toFixed(1)}%` : formatMetricVal(computed.peakVal)}`
      : '';

  const labelStride = chartSteps.length > 8 ? Math.ceil(chartSteps.length / 8) : 1;
  const showAllDots = chartSteps.length <= 40;

  const refreshCtmCache = useCallback(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ctm = svg.getScreenCTM();
    if (ctm && ctm.a > 0) {
      ctmCacheRef.current = { a: ctm.a, e: ctm.e };
    }
  }, []);

  useEffect(() => {
    ctmCacheRef.current = null;
    setHoveredPos(null);
    const onResize = () => {
      ctmCacheRef.current = null;
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [chartSteps]);

  const resolvePosFromClientX = useCallback(
    (clientX: number): number | null => {
      const n = chartSteps.length;
      if (n === 0) return null;
      if (!ctmCacheRef.current) {
        refreshCtmCache();
      }
      const ctm = ctmCacheRef.current;
      if (!ctm) return null;
      const svgX = (clientX - ctm.e) / ctm.a;
      if (n === 1) return 0;
      const clamped = Math.min(padLeft + usableW, Math.max(padLeft, svgX));
      const ratio = (clamped - padLeft) / usableW;
      return Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))));
    },
    [chartSteps.length, padLeft, usableW, refreshCtmCache],
  );

  const handlePointerEnter = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      refreshCtmCache();
      const pos = resolvePosFromClientX(e.clientX);
      if (pos !== null) setHoveredPos(pos);
    },
    [refreshCtmCache, resolvePosFromClientX],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const clientX = e.clientX;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const pos = resolvePosFromClientX(clientX);
        if (pos !== null) {
          setHoveredPos((prev) => (prev === pos ? prev : pos));
        }
      });
    },
    [resolvePosFromClientX],
  );

  const handlePointerLeave = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHoveredPos(null);
  }, []);

  const handlePlotClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const pos = hoveredPos ?? resolvePosFromClientX(e.clientX);
      if (pos !== null && chartSteps[pos]) {
        onSelectStep(chartSteps[pos]);
      }
    },
    [hoveredPos, resolvePosFromClientX, chartSteps, onSelectStep],
  );

  const hovered = hoveredPos !== null ? chartSteps[hoveredPos] ?? null : null;
  const hoveredHit = hovered ? getCacheHitStyle(hovered.cacheHitRate) : null;
  const hoverX = hoveredPos !== null ? computed.xs[hoveredPos] ?? width / 2 : width / 2;
  const hoverPctX = Math.min(76, Math.max(24, (hoverX / width) * 100));

  return (
    <div className="space-y-2.5">
      {/* 头部标题、锁定状态胶囊、子任务过滤开关、图例与比例/口径开关 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-[var(--tp-accent)]" />
            上下文增长轨迹
          </span>
          {selectedStepObj && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] text-[11.5px] font-medium tabular-nums">
              <span>
                已选{selectedStepObj.subagentSessionId ? ' 子任务' : ''} #{selectedStepObj.stepIndex}
              </span>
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
            <div className="hidden xl:flex items-center gap-1.5 text-[11px]">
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

          {subagentStepCount > 0 && (
            <button
              type="button"
              onClick={() => setIncludeSubagents((v) => !v)}
              title={
                includeSubagents
                  ? '点击恢复仅绘制主会话轨迹（排除子任务独立小上下文扎针）'
                  : `已自动排除 ${subagentStepCount} 步子任务独立上下文，避免折线扎针；总费用与下方明细表仍完整计入`
              }
              className={`h-8 px-2.5 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer ${
                includeSubagents
                  ? 'bg-[var(--tp-accent-soft)] border-[var(--tp-accent)]/35 text-[var(--tp-accent)]'
                  : 'bg-[var(--tp-surface-subtle)] border-transparent text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
              }`}
            >
              {includeSubagents ? `含子任务 (${subagentStepCount})` : '仅主会话'}
            </button>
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
      {chartSteps.length > 0 && (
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
              {summary.highHitCount}/{chartSteps.length}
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

      {/* 高密度折线图主体：单事件监听 + rAF 节流 + 双层解耦 */}
      <div
        className="relative h-[222px] rounded-2xl bg-[var(--tp-surface-subtle)]/80 px-2.5 py-2 flex flex-col justify-center select-none cursor-pointer"
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={handlePlotClick}
      >
        {hovered && hoveredHit && (
          <div
            style={{
              left: `${hoverPctX}%`,
              transform: 'translate3d(-50%, 0, 0)',
              backgroundColor: 'var(--tp-card-bg)',
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.22)',
            }}
            className="pointer-events-none absolute top-2 z-20 px-3 py-2 rounded-xl border border-[var(--tp-divider)] text-[11.5px] whitespace-nowrap tabular-nums transition-[left] duration-75 ease-out will-change-[left]"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-[var(--tp-text-primary)]">
                {hovered.subagentSessionId ? '子任务 ' : ''}步序 #{hovered.stepIndex}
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

        {chartSteps.length > 0 ? (
          <div className="relative w-full h-full">
            <SessionStaticCanvas
              width={width}
              height={height}
              padTop={padTop}
              padLeft={padLeft}
              padRight={padRight}
              baseY={baseY}
              usableH={usableH}
              steps={chartSteps}
              xs={computed.xs}
              activeMainCoords={activeMainCoords}
              primaryPath={computed.primaryPath}
              secondaryPath={computed.secondaryPath}
              tertiaryPath={computed.tertiaryPath}
              yTicks={computed.yTicks}
              refY={computed.refY}
              refText={computed.refText}
              refColor={computed.refColor}
              peakCoord={peakCoord}
              peakPos={computed.peakPos}
              peakText={peakText}
              selectedPos={selectedPos}
              primaryColor={primaryColor}
              mode={mode}
              labelStride={labelStride}
              showAllDots={showAllDots}
              svgRef={svgRef}
            />

            {/* 轻量悬浮叠加层 */}
            {hoveredPos !== null && (
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
              >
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
              </svg>
            )}
          </div>
        ) : (
          <div className="h-full flex items-center justify-center text-[12.5px] text-[var(--tp-text-muted)]">
            暂无步序记录
          </div>
        )}
      </div>
    </div>
  );
});
