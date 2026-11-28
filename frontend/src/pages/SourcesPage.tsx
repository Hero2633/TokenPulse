import {
  CheckCircle2,
  FolderOpen,
  Lock,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { saveConfig, selectBrainDirectory } from '../lib/bridge';
import { formatDateTime } from '../lib/format';
import type { AppConfig, DashboardStats } from '../types/api';

interface SourcesPageProps {
  stats: DashboardStats;
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
  onForceRefresh: () => void;
}

export function SourcesPage({
  stats,
  config,
  onConfigSaved,
  onForceRefresh,
}: SourcesPageProps) {
  const agSource = stats.dataSources.find((d) => d.id === 'antigravity');

  const handleBrowse = async () => {
    if (!config) return;
    const picked = await selectBrainDirectory();
    if (!picked) return;
    const next: AppConfig = { ...config, antigravityBrainDir: picked };
    await saveConfig(next);
    onConfigSaved(next);
  };

  return (
    <div className="h-full overflow-y-auto px-7 pb-8 pt-1 space-y-4">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
          数据源与合规中心
        </h1>
        <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
          仅通过本地只读日志与官方 OpenTelemetry 采集指标，绝不拦截代理、绝不触碰账号凭证
        </p>
      </div>

      {/* Antigravity 主数据源卡片 */}
      <div className="bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 text-white font-bold flex items-center justify-center shadow-sm">
              AG
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--tp-text-primary)]">
                  Antigravity
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  Phase 1 · 已启用
                </span>
              </div>
              <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
                自动监听各会话目录下的 <code className="font-mono">.system_generated/logs/transcript.jsonl</code>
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
          <MiniStat label="已发现会话日志" value={`${agSource?.fileCount ?? 0} 个`} />
          <MiniStat label="已解析请求数" value={`${agSource?.recordCount ?? 0} 条`} />
          <MiniStat
            label="最近同步"
            value={agSource?.lastSyncUnix ? formatDateTime(agSource.lastSyncUnix) : '—'}
          />
        </div>
      </div>

      {/* Phase 2 扩展数据源规划卡：Codex CLI & Claude Code */}
      <div className="grid grid-cols-12 gap-4">
        <div className="bento-card col-span-12 md:col-span-6 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[var(--tp-surface-subtle)] flex items-center justify-center text-[var(--tp-text-primary)]">
                <Terminal className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[15px] font-semibold text-[var(--tp-text-primary)]">
                  OpenAI Codex CLI
                </div>
                <div className="text-[11.5px] text-[var(--tp-text-muted)]">
                  Phase 2 规划 · 本地 JSONL + 官方 OTel
                </div>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
              待接入
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--tp-text-secondary)]">
            支持只读解析 <code className="font-mono">~/.codex/sessions/*.jsonl</code>，或通过官方 <code className="font-mono">~/.codex/config.toml</code> 的 <code className="font-mono">[otel]</code> 将 <code className="font-mono">codex.turn.token_usage</code> 与 Span 精确耗时推送至本地 OTLP 端口。
          </p>
        </div>

        <div className="bento-card col-span-12 md:col-span-6 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[var(--tp-surface-subtle)] flex items-center justify-center text-[var(--tp-text-primary)]">
                <Terminal className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[15px] font-semibold text-[var(--tp-text-primary)]">
                  Claude Code
                </div>
                <div className="text-[11.5px] text-[var(--tp-text-muted)]">
                  Phase 2 规划 · 官方 OpenTelemetry (OTLP)
                </div>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
              待接入
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--tp-text-secondary)]">
            使用官方内置 <code className="font-mono">CLAUDE_CODE_ENABLE_TELEMETRY=1</code> 导出 <code className="font-mono">claude_code.token.usage</code>（含缓存写入/读取）与 <code className="font-mono">claude_code.cost.usage</code> 到本地接收器。
          </p>
        </div>
      </div>

      {/* 合规与隐私承诺卡片 */}
      <div className="bento-card p-5 space-y-3">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--tp-text-primary)]">
          <ShieldCheck className="w-5 h-5 text-emerald-500" />
          安全与零封号合规边界
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12.5px] text-[var(--tp-text-secondary)]">
          <div className="rounded-2xl p-3.5 bg-[var(--tp-surface-subtle)] space-y-1">
            <div className="font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" /> 零网络代理与劫持
            </div>
            <p className="leading-relaxed">
              不修改系统代理、不解密 HTTPS 流量、不转发或伪造任何 AI 工具的客户端请求。
            </p>
          </div>
          <div className="rounded-2xl p-3.5 bg-[var(--tp-surface-subtle)] space-y-1">
            <div className="font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-emerald-500" /> 零凭证与私有接口探测
            </div>
            <p className="leading-relaxed">
              不读取登录 Token / Cookie，不调用厂商未公开接口，不向任何 AI 工具数据库写入或加锁。
            </p>
          </div>
          <div className="rounded-2xl p-3.5 bg-[var(--tp-surface-subtle)] space-y-1">
            <div className="font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500" /> 本地隐私脱敏
            </div>
            <p className="leading-relaxed">
              解析 JSONL 时直接忽略对话正文与代码参数，仅留存时间、模型、Token 数值与工具名称；全部计算纯本地离线运行。
            </p>
          </div>
        </div>
      </div>
    </div>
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
