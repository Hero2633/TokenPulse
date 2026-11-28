import { memo, useId, useMemo, useState } from 'react';
import { formatTokensCompact } from '../lib/format';
import type { SparkPoint } from '../types/api';

interface PulseChartProps {
  inputPoints: SparkPoint[];
  outputPoints: SparkPoint[];
}

/**
 * TokenPulse 主视觉双曲线脉动图（支持轻量悬浮查看具体点位，无 SVG 滤镜，保证高帧率流畅度）。
 */
export const PulseChart = memo(function PulseChart({
  inputPoints,
  outputPoints,
}: PulseChartProps) {
  const inGradId = useId();
  const outGradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const height = 148;
  const padTop = 14;
  const padBottom = 22;
  const padX = 10;

  const { inCoords, outCoords, inLine, inArea, outLine, outArea, labels } = useMemo(() => {
    const count = Math.max(inputPoints.length, outputPoints.length);
    const safeIn =
      count >= 2
        ? inputPoints
        : [
            { label: '', value: 0 },
            { label: inputPoints[0]?.label ?? '', value: inputPoints[0]?.value ?? 0 },
          ];
    const safeOut =
      count >= 2
        ? outputPoints
        : [
            { label: '', value: 0 },
            { label: outputPoints[0]?.label ?? '', value: outputPoints[0]?.value ?? 0 },
          ];

    const n = Math.max(safeIn.length, safeOut.length);
    const maxVal = Math.max(
      ...safeIn.map((p) => p.value),
      ...safeOut.map((p) => p.value),
      1,
    );
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;

    const toCoords = (pts: SparkPoint[]) =>
      pts.map((p, idx) => ({
        x: padX + (n > 1 ? (idx / (n - 1)) * usableW : usableW / 2),
        y: padTop + usableH - (p.value / maxVal) * usableH,
        value: p.value,
        label: p.label,
      }));

    const buildSmooth = (cs: Array<{ x: number; y: number }>) => {
      if (cs.length === 0) return { line: '', area: '' };
      let d = `M ${cs[0].x.toFixed(1)} ${cs[0].y.toFixed(1)}`;
      for (let i = 0; i < cs.length - 1; i++) {
        const p0 = cs[i];
        const p1 = cs[i + 1];
        const midX = ((p0.x + p1.x) / 2).toFixed(1);
        d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }
      const baseY = (height - padBottom).toFixed(1);
      const area = `${d} L ${cs[cs.length - 1].x.toFixed(1)} ${baseY} L ${cs[0].x.toFixed(1)} ${baseY} Z`;
      return { line: d, area };
    };

    const ic = toCoords(safeIn);
    const oc = toCoords(safeOut);
    const iPath = buildSmooth(ic);
    const oPath = buildSmooth(oc);

    return {
      inCoords: ic,
      outCoords: oc,
      inLine: iPath.line,
      inArea: iPath.area,
      outLine: oPath.line,
      outArea: oPath.area,
      labels: safeIn.map((p) => p.label),
    };
  }, [inputPoints, outputPoints]);

  const activePt =
    hoverIdx !== null && hoverIdx < inCoords.length
      ? {
          x: inCoords[hoverIdx].x,
          inY: inCoords[hoverIdx].y,
          outY: outCoords[hoverIdx]?.y ?? height - padBottom,
          inVal: inCoords[hoverIdx].value,
          outVal: outCoords[hoverIdx]?.value ?? 0,
          label: labels[hoverIdx] || '',
        }
      : null;

  return (
    <div className="relative w-full select-none">
      {activePt && (
        <div
          style={{
            left: `${Math.min(76, Math.max(4, (activePt.x / width) * 100 - 10))}%`,
          }}
          className="pointer-events-none absolute -top-1 z-10 px-2.5 py-1 rounded-xl bg-slate-900/90 dark:bg-slate-800 text-white text-[11px] flex items-center gap-2.5 shadow-sm tabular-nums"
        >
          <span className="text-slate-300">{activePt.label || '采样点'}</span>
          <span className="text-sky-300">输入 {formatTokensCompact(activePt.inVal)}</span>
          <span className="text-indigo-300">输出 {formatTokensCompact(activePt.outVal)}</span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[148px] overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={inGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#007AFF" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#007AFF" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id={outGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366F1" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#6366F1" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* 三条极淡水平参考线 */}
        {[0, 0.5, 1].map((t) => {
          const y = padTop + t * (height - padTop - padBottom);
          return (
            <line
              key={t}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="currentColor"
              className="text-slate-200/80 dark:text-slate-800"
              strokeWidth="1"
              strokeDasharray={t === 1 ? undefined : '3 4'}
            />
          );
        })}

        <path d={inArea} fill={`url(#${inGradId})`} />
        <path d={outArea} fill={`url(#${outGradId})`} />
        <path
          d={inLine}
          fill="none"
          stroke="#007AFF"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d={outLine}
          fill="none"
          stroke="#6366F1"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* 悬浮指示竖线与圆点 */}
        {activePt && (
          <>
            <line
              x1={activePt.x}
              x2={activePt.x}
              y1={padTop}
              y2={height - padBottom}
              stroke="#94A3B8"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <circle cx={activePt.x} cy={activePt.inY} r="4" fill="#007AFF" stroke="#fff" strokeWidth="1.8" />
            <circle cx={activePt.x} cy={activePt.outY} r="3.5" fill="#6366F1" stroke="#fff" strokeWidth="1.6" />
          </>
        )}

        {/* 隐形分列热区，避免 mousemove 频繁做坐标反算 */}
        {inCoords.map((pt, i) => {
          const colW = (width - padX * 2) / Math.max(1, inCoords.length);
          return (
            <rect
              key={i}
              x={Math.max(0, pt.x - colW / 2)}
              y={0}
              width={colW}
              height={height - padBottom}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          );
        })}

        {/* 底部稀疏时间刻度 */}
        {inCoords.length >= 2 &&
          [0, Math.floor(inCoords.length / 2), inCoords.length - 1].map((idx, k) => {
            const pt = inCoords[idx];
            if (!pt?.label) return null;
            return (
              <text
                key={`${idx}-${k}`}
                x={pt.x}
                y={height - 4}
                textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}
                className="fill-[var(--tp-text-muted)] text-[10px] tabular-nums"
              >
                {pt.label}
              </text>
            );
          })}
      </svg>
    </div>
  );
});
