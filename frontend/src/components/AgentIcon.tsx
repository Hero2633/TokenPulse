import { memo } from 'react';

interface AgentIconProps {
  agent: string;
  size?: number;
  className?: string;
}

/**
 * 各 AI 开发工具专属矢量图标组件。
 * Antigravity 采用标志性四色流线拱形 "A" 视觉造型；预留 Claude Code / Codex 专属图标。
 */
export const AgentIcon = memo(function AgentIcon({
  agent,
  size = 20,
  className = '',
}: AgentIconProps) {
  const key = agent.toLowerCase();

  if (key.includes('antigravity')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label="Antigravity"
      >
        <defs>
          <linearGradient id="ag-left" x1="5" y1="23" x2="15" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#EA4335" />
            <stop offset="52%" stopColor="#FBBC05" />
            <stop offset="100%" stopColor="#34A853" />
          </linearGradient>
          <linearGradient id="ag-right" x1="13" y1="4" x2="23" y2="23" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34A853" />
            <stop offset="48%" stopColor="#4285F4" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <linearGradient id="ag-arc" x1="7" y1="18" x2="21" y2="18" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FBBC05" />
            <stop offset="50%" stopColor="#34A853" />
            <stop offset="100%" stopColor="#4285F4" />
          </linearGradient>
        </defs>
        {/* 左翼流线 */}
        <path
          d="M5.2 22.8C7.6 15.2 10.6 7.4 13.1 4.8C13.6 4.2 14.4 4.2 14.9 4.8L12.6 11.4C10.9 15.8 9.6 19.6 8.6 22.8C7.9 24.1 4.8 24.0 5.2 22.8Z"
          fill="url(#ag-left)"
        />
        {/* 右翼流线 */}
        <path
          d="M14.9 4.8C17.4 7.4 20.4 15.2 22.8 22.8C23.2 24.0 20.1 24.1 19.4 22.8C18.3 19.4 16.8 15.1 14.0 8.5L13.1 4.8C13.6 4.2 14.4 4.2 14.9 4.8Z"
          fill="url(#ag-right)"
        />
        {/* 中部弧形桥接 */}
        <path
          d="M9.4 18.8C11.9 16.5 16.1 16.5 18.6 18.8C19.3 19.4 18.6 20.7 17.6 20.2C15.5 19.1 12.5 19.1 10.4 20.2C9.4 20.7 8.7 19.4 9.4 18.8Z"
          fill="url(#ag-arc)"
        />
      </svg>
    );
  }

  if (key.includes('claude')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label="Claude Code"
      >
        <rect width="28" height="28" rx="8" fill="#D97757" fillOpacity="0.16" />
        <path
          d="M14 5.5L16.1 11.9L22.5 14L16.1 16.1L14 22.5L11.9 16.1L5.5 14L11.9 11.9L14 5.5Z"
          fill="#D97757"
        />
      </svg>
    );
  }

  if (key.includes('codex') || key.includes('openai')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label="Codex CLI"
      >
        <rect width="28" height="28" rx="8" fill="#0F172A" fillOpacity="0.1" />
        <circle cx="14" cy="14" r="7.5" stroke="#0F172A" strokeWidth="2.2" className="dark:stroke-slate-200" />
        <path
          d="M11.5 11.5L16.5 14L11.5 16.5"
          stroke="#0F172A"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="dark:stroke-slate-200"
        />
      </svg>
    );
  }

  return (
    <span
      style={{ width: size, height: size }}
      className={`rounded-md bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${className}`}
    >
      {agent.slice(0, 1).toUpperCase() || 'A'}
    </span>
  );
});
