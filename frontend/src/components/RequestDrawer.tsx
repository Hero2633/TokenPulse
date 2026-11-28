import {
  Brain,
  CheckCircle2,
  Clock,
  Cpu,
  Layers,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { RequestRecord } from '../types/api';
import {
  formatCost,
  formatDateTime,
  formatDuration,
  formatPercent,
  formatSpeed,
  formatTokensExact,
  getDurationTone,
} from '../lib/format';

interface RequestDrawerProps {
  record: RequestRecord | null;
  onClose: () => void;
}

export function RequestDrawer({ record, onClose }: RequestDrawerProps) {
  if (!record) return null;

  const totalInput = record.inputTokens + record.cacheRead;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="flex-1 bg-black/20 dark:bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        style={{ backgroundColor: 'var(--tp-card-bg)' }}
        className="w-[420px] max-w-[92vw] h-full border-l border-[var(--tp-divider)] shadow-2xl flex flex-col"
      >
        <div className="px-5 py-4 border-b border-[var(--tp-divider)] flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-semibold text-[var(--tp-text-primary)]">
              请求元数据详情
            </h3>
            <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5 tabular-nums">
              {formatDateTime(record.timestamp)} · 步序 #{record.stepIndex}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--tp-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 模型与身份 */}
          <div className="rounded-2xl p-4 bg-[var(--tp-surface-subtle)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--tp-text-secondary)] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" /> 实际模型
              </span>
              <span className="text-[13px] font-semibold font-mono text-[var(--tp-text-primary)]">
                {record.actualModel || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--tp-text-secondary)]">基础模型 / 推理强度</span>
              <span className="text-[12px] font-medium text-[var(--tp-text-primary)]">
                {record.sentModel || '—'}
                {record.reasoningEffort && (
                  <span className="ml-1.5 px-2 py-0.5 rounded-full text-[11px] bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] font-semibold">
                    {record.reasoningEffort}
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--tp-text-secondary)]">AGENT / 来源</span>
              <span className="text-[12px] font-medium text-[var(--tp-text-primary)]">
                {record.agent} · {record.sourceLabel}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--tp-text-secondary)]">状态</span>
              <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {record.status === 'success' ? '成功' : record.rawStatus}
              </span>
            </div>
          </div>

          {/* Token 细分 */}
          <div className="rounded-2xl p-4 border border-[var(--tp-divider)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[var(--tp-accent)]" /> Token 精确构成
              </span>
              <span className="text-[12px] font-semibold text-[var(--tp-accent)] tabular-nums">
                命中率 {formatPercent(record.cacheHitRate)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <MetricBox label="新增输入" value={formatTokensExact(record.inputTokens)} />
              <MetricBox label="输出 Token" value={formatTokensExact(record.outputTokens)} />
              <MetricBox label="缓存读取" value={formatTokensExact(record.cacheRead)} accent />
              <MetricBox label="缓存写入" value={formatTokensExact(record.cacheWrite)} />
              <MetricBox label="上下文总量" value={formatTokensExact(totalInput)} />
              <MetricBox label="参考费用" value={formatCost(record.costUsd)} green />
            </div>

            {record.savedCostUsd > 0 && (
              <div className="rounded-xl px-3 py-2 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[12px] flex items-center justify-between tabular-nums">
                <span>本次缓存命中估算节省</span>
                <span className="font-semibold">{formatCost(record.savedCostUsd)}</span>
              </div>
            )}
          </div>

          {/* 耗时与速度估算口径 */}
          <div className="rounded-2xl p-4 border border-[var(--tp-divider)] space-y-2.5">
            <div className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[var(--tp-accent)]" /> 性能估算（本地日志口径）
            </div>
            <div className="flex items-center justify-between text-[13px] tabular-nums">
              <span className="text-[var(--tp-text-secondary)]">首字耗时 (TTFT)</span>
              <span className="text-[var(--tp-text-muted)]">
                {record.ttftSeconds !== null ? formatDuration(record.ttftSeconds, true) : '—（日志无原生字段）'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[13px] tabular-nums">
              <span className="text-[var(--tp-text-secondary)]">估算总耗时</span>
              <span className={`font-medium ${getDurationTone(record.durationSeconds)}`}>
                {formatDuration(record.durationSeconds, record.durationApprox)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[13px] tabular-nums">
              <span className="text-[var(--tp-text-secondary)]">估算输出速度</span>
              <span className="font-medium text-[var(--tp-text-primary)]">
                {formatSpeed(record.tokensPerSec)}
              </span>
            </div>
          </div>

          {/* 工具与思考元信息（不含正文） */}
          <div className="rounded-2xl p-4 border border-[var(--tp-divider)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-[var(--tp-accent)]" /> 工具调用名称
              </span>
              <span className="text-[12px] text-[var(--tp-text-muted)] tabular-nums">
                {record.toolNames.length} 个
              </span>
            </div>
            {record.toolNames.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {record.toolNames.map((t, i) => (
                  <span
                    key={`${t}-${i}`}
                    className="px-2.5 py-1 rounded-lg text-[12px] font-mono bg-[var(--tp-surface-subtle)] text-[var(--tp-text-primary)]"
                  >
                    {t}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-[var(--tp-text-muted)]">本步未调用外部工具（纯文本回复）</p>
            )}

            <div className="pt-2 border-t border-[var(--tp-divider)] flex items-center justify-between text-[12px]">
              <span className="text-[var(--tp-text-secondary)] flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5" /> 思考过程长度
              </span>
              <span className="text-[var(--tp-text-primary)] tabular-nums">
                {record.hasThinking ? `${record.thinkingChars.toLocaleString()} 字符（未存正文）` : '无'}
              </span>
            </div>

            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[var(--tp-text-secondary)]">所属会话 ID</span>
              <span className="font-mono text-[11px] text-[var(--tp-text-muted)] select-text">
                {record.sessionId}
              </span>
            </div>
          </div>

          <div className="rounded-2xl p-3.5 bg-emerald-500/[0.07] border border-emerald-500/20 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-[12px] leading-relaxed text-[var(--tp-text-secondary)]">
              为保护代码与隐私安全，TokenPulse 解析本地会话日志时已自动丢弃对话正文、思考文本及工具参数，仅保留上述统计元数据。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricBox({
  label,
  value,
  accent,
  green,
}: {
  label: string;
  value: string;
  accent?: boolean;
  green?: boolean;
}) {
  return (
    <div className="rounded-xl p-2.5 bg-[var(--tp-surface-subtle)]">
      <div className="text-[11px] text-[var(--tp-text-muted)]">{label}</div>
      <div
        className={`mt-0.5 text-[15px] font-semibold tabular-nums ${
          green
            ? 'text-emerald-600 dark:text-emerald-400'
            : accent
              ? 'text-[var(--tp-accent)]'
              : 'text-[var(--tp-text-primary)]'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
