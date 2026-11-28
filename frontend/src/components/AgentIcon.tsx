import { memo } from 'react';
import antigravityOfficialPng from '../assets/antigravity-official.png';

interface AgentIconProps {
  agent: string;
  size?: number;
  className?: string;
}

/**
 * 各 AI 开发工具官方/专属图标组件。
 * Antigravity 直接使用自官网拉取的原版高清透明 PNG，兼具原版视觉与零 SVG 滤镜渲染开销。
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
