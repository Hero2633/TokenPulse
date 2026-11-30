import { Activity, AppWindow, FolderOpen, Power, RefreshCw, ShieldCheck } from 'lucide-react';
import { memo, useCallback, useEffect, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import {
  getOtelStatus,
  resyncOtelAgentConfigs,
  saveConfig,
  selectDirectory,
  setAutoStart,
  setCloseToTray,
  setOtelConfig,
} from '../lib/bridge';
import { formatDateTime } from '../lib/format';
import type {
  AppConfig,
  DashboardStats,
  DataSourceStatus,
  OtelStatus,
} from '../types/api';

interface SourcesPageProps {
  stats: DashboardStats;
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
  onForceRefresh: () => void;
}

interface ProviderMeta {
  id: string;
  kind: 'antigravity' | 'codex' | 'claude';
  title: string;
  subtitle: string;
  sharedNote: string;
  configPath: (cfg: AppConfig | null, ds?: DataSourceStatus) => string;
  applyPath: (cfg: AppConfig, picked: string) => AppConfig;
}

const providerMetas: ProviderMeta[] = [
  {
    id: 'antigravity',
    kind: 'antigravity',
    title: 'Antigravity',
    subtitle: 'IDE & App 会话日志 (.system_generated/logs/transcript.jsonl)',
    sharedNote: '自动识别主会话标题并归并派生的子 Agent 会话',
    configPath: (cfg, ds) => cfg?.antigravityBrainDir || ds?.path || '未配置',
    applyPath: (cfg, picked) => ({ ...cfg, antigravityBrainDir: picked }),
  },
  {
    id: 'codex',
    kind: 'codex',
    title: 'Codex',
    subtitle: 'sessions/**/rollout-*.jsonl(.zst) & archived_sessions',
    sharedNote: '遵循 CODEX_HOME 规范（默认 ~/.codex），CLI / Desktop / IDE 共享',
    configPath: (cfg, ds) => cfg?.codexHomeDir || ds?.path || '未配置',
    applyPath: (cfg, picked) => ({ ...cfg, codexHomeDir: picked }),
  },
  {
    id: 'claude-code',
    kind: 'claude',
    title: 'Claude Code',
    subtitle: 'projects/<project>/*.jsonl（支持 CLAUDE_CONFIG_DIR，默认 ~/.claude/projects）',
    sharedNote: '遵循官方 projects 目录规范，CLI / VS Code / Desktop 共享',
    configPath: (cfg, ds) => cfg?.claudeProjectsDir || ds?.path || '未配置',
    applyPath: (cfg, picked) => ({ ...cfg, claudeProjectsDir: picked }),
  },
];

export const SourcesPage = memo(function SourcesPage({
  stats,
  config,
  onConfigSaved,
  onForceRefresh,
}: SourcesPageProps) {
  const [busyKey, setBusyKey] = useState<string>('');
  const [otelStatus, setOtelStatus] = useState<OtelStatus | null>(null);
  const [portInput, setPortInput] = useState<string>(String(config?.otelPort ?? 43180));

  const loadOtelStatus = useCallback(async () => {
    const st = await getOtelStatus();
    if (st) {
      setOtelStatus(st);
      setPortInput(String(st.port));
    }
  }, []);

  useEffect(() => {
    void loadOtelStatus();
  }, [loadOtelStatus, stats.lastUpdatedUnix]);

  useEffect(() => {
    if (config?.otelPort) {
      setPortInput(String(config.otelPort));
    }
  }, [config?.otelPort]);

  const handleBrowse = async (meta: ProviderMeta) => {
    if (!config) return;
    const picked = await selectDirectory(meta.kind);
    if (!picked) return;
    const next = meta.applyPath(config, picked);
    await saveConfig(next);
    onConfigSaved(next);
    void loadOtelStatus();
  };

  const handleToggleOtel = async () => {
    if (!config) return;
    setBusyKey('otel');
    try {
      const nextEnabled = !(otelStatus?.enabled ?? config.otelEnabled ?? true);
      const port = parsePort(portInput, otelStatus?.port ?? config.otelPort ?? 43180);
      const st = await setOtelConfig(nextEnabled, port);
      if (st) {
        setOtelStatus(st);
        setPortInput(String(st.port));
        onConfigSaved({ ...config, otelEnabled: st.enabled, otelPort: st.port });
      }
    } finally {
      setBusyKey('');
    }
  };

  const handleApplyOtelPort = async () => {
    if (!config) return;
    setBusyKey('otel-port');
    try {
      const enabled = otelStatus?.enabled ?? config.otelEnabled ?? true;
      const port = parsePort(portInput, otelStatus?.port ?? config.otelPort ?? 43180);
      const st = await setOtelConfig(enabled, port);
      if (st) {
        setOtelStatus(st);
        setPortInput(String(st.port));
        onConfigSaved({ ...config, otelEnabled: st.enabled, otelPort: st.port });
      }
    } finally {
      setBusyKey('');
    }
  };

  const handleResyncOtel = async () => {
    setBusyKey('otel-resync');
    try {
      const st = await resyncOtelAgentConfigs();
      if (st) setOtelStatus(st);
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleCloseToTray = async () => {
    if (!config) return;
    setBusyKey('tray');
    try {
      const actual = await setCloseToTray(!config.closeToTray);
      onConfigSaved({ ...config, closeToTray: actual });
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleAutoStart = async () => {
    if (!config) return;
    setBusyKey('auto');
    try {
      const actual = await setAutoStart(!config.autoStart);
      onConfigSaved({ ...config, autoStart: actual });
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-7 pb-8 pt-1 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            数据源与系统设置
          </h1>
          <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
            统一管理 Antigravity、Codex、Claude Code 本地日志目录与系统运行选项
          </p>
        </div>

        <button
          type="button"
          onClick={onForceRefresh}
          className="h-9 px-3.5 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)] flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> 重新扫描全部
        </button>
      </div>

      {/* 常规设置：托盘驻留 & 开机自启（默认关闭） */}
      <div className="bento-card p-5 space-y-3">
        <div className="text-[14px] font-semibold text-[var(--tp-text-primary)]">
          常规设置
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-2xl p-4 bg-[var(--tp-surface-subtle)] flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] flex items-center justify-center text-[var(--tp-accent)] shrink-0">
                <AppWindow className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[13.5px] font-semibold text-[var(--tp-text-primary)]">
                  关闭窗口时最小化到托盘
                </div>
                <p className="mt-0.5 text-[11.5px] text-[var(--tp-text-muted)] leading-relaxed">
                  点击右上角关闭按钮后隐藏至系统托盘后台运行，右键托盘图标可彻底退出
                </p>
              </div>
            </div>
            <SwitchControl
              checked={Boolean(config?.closeToTray ?? true)}
              disabled={busyKey === 'tray'}
              onChange={() => void handleToggleCloseToTray()}
            />
          </div>

          <div className="rounded-2xl p-4 bg-[var(--tp-surface-subtle)] flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] flex items-center justify-center text-emerald-500 shrink-0">
                <Power className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[13.5px] font-semibold text-[var(--tp-text-primary)]">
                  开机自动启动
                </div>
                <p className="mt-0.5 text-[11.5px] text-[var(--tp-text-muted)] leading-relaxed">
                  默认关闭；开启后随当前 Windows 用户登录自动启动 TokenPulse
                </p>
              </div>
            </div>
            <SwitchControl
              checked={Boolean(config?.autoStart ?? false)}
              disabled={busyKey === 'auto'}
              onChange={() => void handleToggleAutoStart()}
            />
          </div>
        </div>
      </div>

      {/* OTel 精确性能采集（默认开启，仅监听 127.0.0.1 并自动同步至 Codex / Claude） */}
      <div className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[var(--tp-surface-subtle)] border border-[var(--tp-divider)] flex items-center justify-center text-[var(--tp-accent)] shrink-0">
              <Activity className="w-5 h-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15.5px] font-semibold text-[var(--tp-text-primary)]">
                  OTel 精确性能采集（首字耗时 · 精确耗时 · 速度）
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                    otelStatus?.running
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : otelStatus?.lastError
                        ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                        : 'bg-slate-500/12 text-[var(--tp-text-muted)]'
                  }`}
                >
                  {otelStatus?.running
                    ? '本机回环监听中'
                    : otelStatus?.lastError
                      ? '端口监听异常'
                      : '已停用'}
                </span>
              </div>
              <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5 leading-relaxed">
                仅监听 <code className="font-mono">{otelStatus?.endpoint || 'http://127.0.0.1:43180'}</code>，开启即自动配置至 Codex 与 Claude Code（默认脱敏正文、绝不覆盖第三方自定义 Collector，关闭时自动清理）；历史记录由本地日志自动估算兜底。
              </p>
            </div>
          </div>
          <SwitchControl
            checked={Boolean(otelStatus?.enabled ?? config?.otelEnabled ?? true)}
            disabled={busyKey === 'otel'}
            onChange={() => void handleToggleOtel()}
          />
        </div>

        {otelStatus?.lastError && (
          <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[12px]">
            {otelStatus.lastError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 bg-[var(--tp-surface-subtle)]">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" /> 仅本机 127.0.0.1
            </span>
            <span className="text-[var(--tp-text-muted)]">·</span>
            <span className="text-[var(--tp-text-secondary)] tabular-nums">
              已采集侧车样本：{otelStatus?.totalSamples ?? 0} 条
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[12px] text-[var(--tp-text-secondary)]">本地端口</label>
            <input
              type="number"
              min={1024}
              max={65535}
              value={portInput}
              onChange={(e) => setPortInput(e.target.value)}
              className="h-8 w-24 px-2.5 rounded-lg border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[12.5px] font-mono text-[var(--tp-text-primary)] tabular-nums outline-none focus:border-[var(--tp-accent)]"
            />
            <button
              type="button"
              disabled={busyKey === 'otel-port'}
              onClick={() => void handleApplyOtelPort()}
              className="h-8 px-3 rounded-lg border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[12px] font-medium text-[var(--tp-text-primary)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
            >
              应用端口
            </button>
            <button
              type="button"
              disabled={busyKey === 'otel-resync'}
              onClick={() => void handleResyncOtel()}
              className="h-8 px-3 rounded-lg border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[12px] font-medium text-[var(--tp-text-primary)] hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${busyKey === 'otel-resync' ? 'animate-spin' : ''}`} />
              重新同步
            </button>
          </div>
        </div>

        {otelStatus && otelStatus.agents.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {otelStatus.agents.map((ag) => {
              const badge = getOtelSyncBadge(ag.status);
              return (
                <div
                  key={ag.agent}
                  className="rounded-2xl p-3.5 border border-[var(--tp-divider)] bg-[var(--tp-surface-subtle)]/55 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--tp-text-primary)]">
                      <AgentIcon agent={ag.agent} size={18} />
                      {ag.agent}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[var(--tp-text-secondary)]">
                    {ag.message}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--tp-text-muted)] tabular-nums">
                    <span className="font-mono truncate" title={ag.configPath}>
                      {ag.configPath || '—'}
                    </span>
                    <span className="shrink-0">
                      已收 {ag.eventCount} 条{ag.lastEventAt ? ` · ${formatDateTime(ag.lastEventAt)}` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 三大 AI 工具数据源卡片 */}
      <div className="space-y-4">
        {providerMetas.map((meta) => {
          const ds = stats.dataSources.find((d) => d.id === meta.id);
          const status = ds?.status ?? 'not_found';
          const statusInfo =
            status === 'active'
              ? { label: '已连接', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' }
              : status === 'paused'
                ? { label: '已暂停', cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' }
                : { label: '目录未发现', cls: 'bg-slate-500/12 text-[var(--tp-text-muted)]' };

          return (
            <div key={meta.id} className="bento-card p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[var(--tp-surface-subtle)] flex items-center justify-center shrink-0">
                    <AgentIcon agent={meta.title} size={26} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-[16px] font-semibold text-[var(--tp-text-primary)]">
                        {meta.title}
                      </h2>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${statusInfo.cls}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
                      {meta.sharedNote} · <code className="font-mono">{meta.subtitle}</code>
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[260px] px-3.5 py-2.5 rounded-xl bg-[var(--tp-surface-subtle)] font-mono text-[12px] text-[var(--tp-text-primary)] truncate select-text">
                  {meta.configPath(config, ds)}
                </div>
                <button
                  type="button"
                  onClick={() => void handleBrowse(meta)}
                  style={{ backgroundColor: 'var(--tp-accent)' }}
                  className="h-10 px-4 rounded-xl text-white text-[13px] font-medium hover:brightness-105 flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" /> 选择目录
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <MiniStat label="会话日志文件" value={`${ds?.fileCount ?? 0} 个`} />
                <MiniStat label="已解析请求" value={`${ds?.recordCount ?? 0} 条`} />
                <MiniStat
                  label="最近同步"
                  value={ds?.lastSyncUnix ? formatDateTime(ds.lastSyncUnix) : '—'}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

function SwitchControl({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      style={{
        backgroundColor: checked ? 'var(--tp-accent)' : 'rgba(148, 163, 184, 0.35)',
      }}
      className="relative w-11 h-6 rounded-full transition-colors duration-150 cursor-pointer shrink-0 disabled:opacity-50"
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl p-3 bg-[var(--tp-surface-subtle)]">
      <div className="text-[11px] text-[var(--tp-text-muted)]">{label}</div>
      <div className="mt-0.5 text-[14px] font-semibold text-[var(--tp-text-primary)] tabular-nums">
        {value}
      </div>
    </div>
  );
}

function parsePort(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (Number.isFinite(n) && n >= 1024 && n <= 65535) {
    return n;
  }
  return fallback;
}

function getOtelSyncBadge(status: string): { label: string; cls: string } {
  switch (status) {
    case 'configured':
      return {
        label: '已自动配置',
        cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
      };
    case 'skipped_custom':
      return {
        label: '保留自定义配置',
        cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
      };
    case 'error':
      return {
        label: '配置异常',
        cls: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
      };
    case 'not_installed':
      return {
        label: '未检测到目录',
        cls: 'bg-slate-500/12 text-[var(--tp-text-muted)]',
      };
    default:
      return {
        label: '已停用',
        cls: 'bg-slate-500/12 text-[var(--tp-text-muted)]',
      };
  }
}
