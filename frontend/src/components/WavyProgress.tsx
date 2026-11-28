interface WavyProgressProps {
  /** 百分比 0~100 */
  percent: number;
  color?: string;
}

/**
 * Material 3 风格波浪进度条（复刻 FlClash 卡片内最具辨识度的波浪已用线）。
 */
export function WavyProgress({ percent, color = '#007AFF' }: WavyProgressProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const totalWidth = 220;
  const activeWidth = (clamped / 100) * totalWidth;
  const centerY = 8;
  const amp = 3.1;
  const waveLen = 14;

  // 构造平滑正弦波路径覆盖 [0, activeWidth]
  let waveD = '';
  if (activeWidth > 2) {
    const steps = Math.max(12, Math.ceil(activeWidth / 2));
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * activeWidth;
      const y = centerY + Math.sin((x / waveLen) * Math.PI * 2) * amp;
      waveD += `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)} `;
    }
  }

  return (
    <svg viewBox={`0 0 ${totalWidth} 16`} className="w-full h-4 overflow-visible">
      {/* 剩余轨道线 */}
      <line
        x1={Math.min(totalWidth, activeWidth + (activeWidth > 0 ? 5 : 0))}
        y1={centerY}
        x2={totalWidth - 4}
        y2={centerY}
        stroke="currentColor"
        className="text-slate-200 dark:text-slate-700"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* 末端微点 */}
      <circle cx={totalWidth - 2} cy={centerY} r="2" fill={color} opacity="0.7" />
      {/* 蓝色波浪活跃段 */}
      {waveD && (
        <path
          d={waveD}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
