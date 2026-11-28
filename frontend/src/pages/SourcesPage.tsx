import { AppWindow, FolderOpen, Power, RefreshCw } from 'lucide-react';
import { memo, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import {
  saveConfig,
  selectBrainDirectory,
  setAutoStart,
  setCloseToTray,
} from '../lib/bridge';
import { formatDateTime } from '../lib/format';
import type { AppConfig, DashboardStats } from '../types/api';

interface SourcesPageProps {
  stats: DashboardStats;
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
  onForceRefresh: () => void;
}

export const SourcesPage = memo(function SourcesPage({
  stats,
  config,
  onConfigSaved,
  onForceRefresh,
}: SourcesPageProps) {
  const agSource = stats.dataSources.find((d) => d.id === 'antigravity');
  const [busyKey, setBusyKey] = useState<string>('');

  const handleBrowse = async () => {
    if (!config) return;
    const picked = await selectBrainDirectory();
    if (!picked) return;
    const next: AppConfig = { ...config, antigravityBrainDir: picked };
    await saveConfig(next);
    onConfigSaved(next);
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
      <div>
        <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
          数据源与系统设置
        </h1>
        <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
          管理 AI 开发工具日志源、系统托盘驻留与开机自启动选项
        </p>
      </div>

      {/* 系统运行设置：托盘驻留 & 开机自启（默认关闭） */}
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

      {/* Antigravity 主数据源卡片 */}
      <div className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[var(--tp-surface-subtle)] flex items-center justify-center">
              <AgentIcon agent="Antigravity" size={26} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--tp-text-primary)]">
                  Antigravity
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                  已连接
                </span>
              </div>
              <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
                会话日志目录：<code className="font-mono">.system_generated/logs/transcript.jsonl</code>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onForceRefresh}
            className="h-9 px-3.5 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-surface-subtle)] text-[13px] font-medium text-[var(--tp-text-primary)] hover:brightness-95 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 重新扫描
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[260px] px-3.5 py-2.5 rounded-xl bg-[var(--tp-surface-subtle)] font-mono text-[12px] text-[var(--tp-text-primary)] truncate select-text">
            {config?.antigravityBrainDir || agSource?.path || '未配置'}
          </div>
          <button
            type="button"
            onClick={() => void handleBrowse()}
            style={{ backgroundColor: 'var(--tp-accent)' }}
            className="h-10 px-4 rounded-xl text-white text-[13px] font-medium hover:brightness-105 flex items-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" /> 选择目录
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 pt-1">
          <MiniStat label="会话日志文件" value={`${agSource?.fileCount ?? 0} 个`} />
          <MiniStat label="已解析请求" value={`${agSource?.recordCount ?? 0} 条`} />
          <MiniStat
            label="最近同步"
            value={agSource?.lastSyncUnix ? formatDateTime(agSource.lastSyncUnix) : '—'}
          />
        </div>
      </div>

      {/* 扩展数据源卡片：Codex CLI & Claude Code */}
      <div className="grid grid-cols-12 gap-4">
        <div className="bento-card col-span-12 md:col-span-6 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AgentIcon agent="Codex" size={32} />
              <div>
                <div className="text-[15px] font-semibold text-[var(--tp-text-primary)]">
                  OpenAI Codex CLI
                </div>
                <div className="text-[11.5px] text-[var(--tp-text-muted)]">
                  本地会话日志 & OpenTelemetry
                </div>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-secondary)]">
              即将支持
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--tp-text-secondary)]">
            支持解析 <code className="font-mono">~/.codex/sessions/*.jsonl</code>，以及通过 <code className="font-mono">~/.codex/config.toml</code> 的 <code className="font-mono">[otel]</code> 接收标准 OTLP 指标与耗时 Span。
          </p>
        </div>

        <div className="bento-card col-span-12 md:col-span-6 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AgentIcon agent="Claude Code" size={32} />
              <div>
                <div className="text-[15px] font-semibold text-[var(--tp-text-primary)]">
                  Claude Code
                </div>
                <div className="text-[11.5px] text-[var(--tp-text-muted)]">
                  OpenTelemetry (OTLP)
                </div>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-secondary)]">
              即将支持
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--tp-text-secondary)]">
            通过内置 <code className="font-mono">CLAUDE_CODE_ENABLE_TELEMETRY=1</code> 导出 <code className="font-mono">claude_code.token.usage</code>（含缓存写入与读取）及费用指标。
          </p>
        </div>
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
