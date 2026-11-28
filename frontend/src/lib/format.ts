/**
 * 将 Token 数量格式化为紧凑易读形式（如 176K / 1.42M / 2,081）。
 */
export function formatTokensCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  }
  if (abs >= 10_000) {
    return `${(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  }
  if (abs >= 1_000) {
    return `${(n / 1_000).toFixed(1)}K`;
  }
  return Math.round(n).toLocaleString('en-US');
}

export function formatTokensExact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Math.round(n).toLocaleString('en-US');
}

export function formatCost(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || Number.isNaN(usd)) return '$0.000';
  if (usd === 0) return '$0.000';
  if (usd < 0.001) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

export function formatPercent(p: number | null | undefined): string {
  if (p === null || p === undefined || Number.isNaN(p)) return '0.00%';
  return `${p.toFixed(2)}%`;
}

export function formatTimeShort(tsMs: number): string {
  if (!tsMs) return '—';
  const d = new Date(tsMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatDateTime(tsMs: number): string {
  if (!tsMs) return '—';
  const d = new Date(tsMs);
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${mo}-${da} ${formatTimeShort(tsMs)}`;
}

export function formatDuration(sec: number | null | undefined, approx = true): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '—';
  const prefix = approx ? '≈' : '';
  if (sec < 10) {
    return `${prefix}${sec.toFixed(1)} 秒`;
  }
  return `${prefix}${Math.round(sec)} 秒`;
}

export function getDurationTone(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return 'text-[var(--tp-text-muted)]';
  if (sec < 10) return 'text-emerald-600 dark:text-emerald-400';
  if (sec < 30) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

export function formatSpeed(tokPerSec: number | null | undefined): string {
  if (tokPerSec === null || tokPerSec === undefined || Number.isNaN(tokPerSec) || tokPerSec <= 0) {
    return '—';
  }
  return `${Math.round(tokPerSec)} token/秒`;
}

export function formatUptime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function shortSessionId(id: string): string {
  if (!id) return '—';
  return id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}
