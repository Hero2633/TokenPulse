import { useId } from 'react';
import type { SparkPoint } from '../types/api';

interface SparklineProps {
  points: SparkPoint[];
  strokeColor?: string;
  height?: number;
}

/**
 * 柔和蓝色面积折线微图（贴合 FlClash 仪表盘右上角速率卡曲线质感）。
 */
export function Sparkline({
  points,
  strokeColor = '#007AFF',
  height = 52,
}: SparklineProps) {
  const gradId = useId();
  const width = 260;
  const padTop = 6;
  const padBottom = 4;

  const safePoints =
    points.length >= 2
      ? points
      : [
          { label: '', value: 0 },
          { label: '', value: points[0]?.value ?? 0 },
        ];

  const maxVal = Math.max(...safePoints.map((p) => p.value), 1);
  const coords = safePoints.map((p, idx) => {
    const x = (idx / (safePoints.length - 1)) * width;
    const ratio = p.value / maxVal;
    const y = height - padBottom - ratio * (height - padTop - padBottom);
    return { x, y };
  });

  // 使用 Catmull-Rom 风格的柔和贝塞尔平滑连线
  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    linePath += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full overflow-visible"
      style={{ height }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
