import { memo } from 'react';
import antigravityOfficialPng from '../assets/antigravity-official.png';

interface AgentIconProps {
  agent: string;
  size?: number;
  className?: string;
}

/**
 * 各 AI 开发工具官方/专属图标组件。
 */
export const AgentIcon = memo(function AgentIcon({
  agent,
  size = 20,
  className = '',
}: AgentIconProps) {
  const key = agent.toLowerCase();

  if (key.includes('antigravity')) {
    return (
      <img
        src={antigravityOfficialPng}
        alt="Antigravity"
        width={size}
        height={size}
        draggable={false}
        style={{ width: size, height: size }}
        className={`shrink-0 object-contain select-none ${className}`}
      />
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
        <rect width="28" height="28" rx="8" fill="#D97757" fillOpacity="0.18" />
        {/* Anthropic / Claude 放射星芒造型 */}
        <path
          d="M14 4.8L15.6 10.6L20.5 7.5L17.4 12.4L23.2 14L17.4 15.6L20.5 20.5L15.6 17.4L14 23.2L12.4 17.4L7.5 20.5L10.6 15.6L4.8 14L10.6 12.4L7.5 7.5L12.4 10.6L14 4.8Z"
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
        aria-label="Codex"
      >
        <rect width="28" height="28" rx="8" fill="#10A37F" fillOpacity="0.16" />
        <rect
          x="5.5"
          y="6.5"
          width="17"
          height="15"
          rx="4"
          stroke="#10A37F"
          strokeWidth="2"
        />
        <path
          d="M9.5 11.5L12.5 14L9.5 16.5"
          stroke="#10A37F"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="14.5"
          y1="16.5"
          x2="18.5"
          y2="16.5"
          stroke="#10A37F"
          strokeWidth="2"
          strokeLinecap="round"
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
