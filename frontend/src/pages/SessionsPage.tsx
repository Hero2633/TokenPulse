import { Layers, Sparkles } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import { getSessions } from '../lib/bridge';
import {
  formatCost,
  formatDateTime,
  formatPercent,
  formatTokensCompact,
  getCacheHitStyle,
  shortSessionId,
} from '../lib/format';
import type { RangeKey, SessionSummary } from '../types/api';

interface SessionsPageProps {
  rangeKey: RangeKey;
  refreshTick: number;
}

export const SessionsPage = memo(function SessionsPage({
  rangeKey,
  refreshTick,
}: SessionsPageProps) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');

  useEffect(() => {
    let alive = true;
    void getSessions(rangeKey).then((list) => {
      if (!alive) return;
      setSessions(list);
      if (list.length > 0 && !list.some((s) => s.sessionId === selectedId)) {
        setSelectedId(list[0].sessionId);
      }
    });
    return () => {
      alive = false;
    };
  }, [rangeKey, refreshTick, selectedId]);

  const active = sessions.find((s) => s.sessionId === selectedId) ?? sessions[0] ?? null;
  const maxCtx = active
    ? Math.max(...active.steps.map((s) => s.contextTotal), 1)
    : 1;
  const activeHitStyle = active ? getCacheHitStyle(active.avgCacheHitRate) : null;

  return (
    <div className="h-full flex flex-col px-7 pb-6 pt-1 gap-4 overflow-hidden">
      <div className="flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            会话分析
          </h1>
          <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
            追踪单次对话的上下文窗口增长与缓存命中轨迹
          </p>
        </div>
        <span className="px-3 py-1 rounded-full text-[12px] font-semibold bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[var(--tp-text-secondary)] tabular-nums">
          共 {sessions.length} 个会话
        </span>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-4">
        <div className="bento-card col-span-12 lg:col-span-4 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--tp-divider)] text-[13px] font-semibold text-[var(--tp-text-primary)]">
            近期会话
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {sessions.map((s) => {
              const isSelected = active?.sessionId === s.sessionId;
              const hit = getCacheHitStyle(s.avgCacheHitRate);
              return (
                <button
                  key={s.sessionId}
                  type="button"
                  onClick={() => setSelectedId(s.sessionId)}
                  className={`w-full text-left p-3 rounded-2xl transition-colors cursor-pointer border ${
                    isSelected
                      ? 'bg-[var(--tp-accent-soft)] border-[var(--tp-accent)]/30'
                      : 'bg-transparent border-transparent hover:bg-[var(--tp-surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[12.5px] font-semibold text-[var(--tp-text-primary)]">
                      <AgentIcon agent={s.agent} size={15} />
                      {shortSessionId(s.sessionId)}
                    </span>
                    <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatCost(s.totalCostUsd)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11.5px] text-[var(--tp-text-secondary)]">
                    <span className="truncate font-mono">{s.primaryModel || '—'}</span>
                    <span className="tabular-nums shrink-0">{s.requestCount} 步</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums">
                    <span className="text-[var(--tp-text-muted)]">
                      峰值 {formatTokensCompact(s.peakContextTokens)}
                    </span>
                    <span className={`font-semibold ${hit.textClass}`}>
                      命中 {formatPercent(s.avgCacheHitRate)}
                    </span>
                  </div>
                </button>
              );
            })}

            {sessions.length === 0 && (
              <div className="py-16 text-center text-[13px] text-[var(--tp-text-muted)]">
                暂无会话记录
              </div>
            )}
          </div>
        </div>

        <div className="bento-card col-span-12 lg:col-span-8 flex flex-col overflow-hidden p-5 gap-4">
          {active && activeHitStyle ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--tp-divider)]">
                <div className="flex items-center gap-2.5">
                  <AgentIcon agent={active.agent} size={22} />
                  <div>
                    <div className="font-mono text-[14px] font-semibold text-[var(--tp-text-primary)] select-text">
                      {active.sessionId}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--tp-text-muted)] tabular-nums">
                      最近活跃：{formatDateTime(active.lastTime)} · 共 {active.requestCount} 次请求
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-right tabular-nums">
                  <div>
                    <div className="text-[11px] text-[var(--tp-text-muted)]">峰值上下文</div>
                    <div className="text-[16px] font-bold text-[var(--tp-text-primary)]">
                      {formatTokensCompact(active.peakContextTokens)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--tp-text-muted)]">平均缓存命中</div>
                    <div className={`text-[16px] font-bold ${activeHitStyle.textClass}`}>
                      {formatPercent(active.avgCacheHitRate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--tp-text-muted)]">参考费用</div>
                    <div className="text-[16px] font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCost(active.totalCostUsd)}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-[var(--tp-accent)]" />
                    上下文增长轨迹
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-[var(--tp-text-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#007AFF]" /> 缓存读取
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#6366F1]" /> 新增输入
                    </span>
                  </div>
                </div>

                <div className="h-44 rounded-2xl bg-[var(--tp-surface-subtle)] p-4 flex items-end gap-2 overflow-x-auto">
                  {active.steps.map((st) => {
                    const totalH = Math.max(8, (st.contextTotal / maxCtx) * 100);
                    const cacheRatio =
                      st.contextTotal > 0 ? (st.cacheRead / st.contextTotal) * 100 : 0;
                    return (
                      <div
                        key={st.stepIndex}
                        className="flex-1 min-w-[26px] max-w-[44px] h-full flex flex-col justify-end items-center gap-1.5"
                        title={`步序 #${st.stepIndex}\n上下文总量: ${st.contextTotal.toLocaleString()}\n缓存读取: ${st.cacheRead.toLocaleString()}\n新增输入: ${st.inputTokens.toLocaleString()}\n输出: ${st.outputTokens.toLocaleString()}`}
                      >
                        <div
                          className="w-full rounded-t-lg overflow-hidden flex flex-col justify-end bg-[#6366F1]/85"
                          style={{ height: `${totalH}%` }}
                        >
                          <div
                            className="w-full bg-[#007AFF]"
                            style={{ height: `${cacheRatio}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-[var(--tp-text-muted)] tabular-nums">
                          #{st.stepIndex}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto rounded-2xl border border-[var(--tp-divider)]">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead className="sticky top-0 bg-[var(--tp-card-bg)] border-b border-[var(--tp-divider)] text-[var(--tp-text-secondary)]">
                    <tr>
                      <th className="py-2.5 px-3">步序</th>
                      <th className="py-2.5 px-3">模型</th>
                      <th className="py-2.5 px-3 text-right">新增输入</th>
                      <th className="py-2.5 px-3 text-right">缓存读取</th>
                      <th className="py-2.5 px-3 text-right">输出</th>
                      <th className="py-2.5 px-3 text-right">命中率</th>
                      <th className="py-2.5 px-3 text-right">费用</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--tp-divider)] tabular-nums">
                    {active.steps.map((st) => {
                      const stHit = getCacheHitStyle(st.cacheHitRate);
                      return (
                        <tr key={st.stepIndex} className="hover:bg-[var(--tp-surface-subtle)]/60">
                          <td className="py-2 px-3 font-mono text-[var(--tp-text-muted)]">
                            #{st.stepIndex}
                          </td>
                          <td className="py-2 px-3 font-mono text-[var(--tp-text-primary)]">
                            {st.model}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {formatTokensCompact(st.inputTokens)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {formatTokensCompact(st.cacheRead)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {formatTokensCompact(st.outputTokens)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <span className={`px-2 py-0.5 rounded-full text-[11.5px] font-semibold ${stHit.badgeClass}`}>
                              {formatPercent(st.cacheHitRate)}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right text-emerald-600 dark:text-emerald-400 font-medium">
                            {formatCost(st.costUsd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-[var(--tp-text-muted)] gap-2">
              <Sparkles className="w-8 h-8 opacity-40" />
              <span className="text-[13px]">选择左侧会话查看上下文增长轨迹</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
