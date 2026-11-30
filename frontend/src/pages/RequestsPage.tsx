import { ChevronLeft, ChevronRight, HelpCircle, Search } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import {
  ColumnPicker,
  getDefaultVisibleColumns,
} from '../components/ColumnPicker';
import { ModernSelect, type SelectOption } from '../components/ModernSelect';
import { RequestDrawer } from '../components/RequestDrawer';
import { queryRequests } from '../lib/bridge';
import {
  formatCost,
  formatDateTime,
  formatDuration,
  formatPercent,
  formatSpeed,
  formatTokensCompact,
  getCacheHitStyle,
  getDurationTone,
} from '../lib/format';
import type { RangeKey, RequestListResult, RequestRecord } from '../types/api';

interface RequestsPageProps {
  rangeKey: RangeKey;
  onRangeChange: (r: RangeKey) => void;
  refreshTick: number;
  watchActive: boolean;
  initialModel?: string;
}

const PAGE_SIZE = 50;

const rangeLabels: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近7天' },
  { key: '30d', label: '近30天' },
  { key: 'all', label: '全部' },
];

export const RequestsPage = memo(function RequestsPage({
  rangeKey,
  onRangeChange,
  refreshTick,
  watchActive,
  initialModel,
}: RequestsPageProps) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedAgent, setSelectedAgent] = useState('');
  const [selectedModel, setSelectedModel] = useState(initialModel || '');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<RequestListResult>({
    items: [],
    total: 0,
    agents: [],
    models: [],
    lastSyncUnix: 0,
  });
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('tokenpulse.columns.v2');
      if (saved) return { ...getDefaultVisibleColumns(), ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return getDefaultVisibleColumns();
  });
  const [activeRecord, setActiveRecord] = useState<RequestRecord | null>(null);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  // 搜索防抖 150ms
  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(0);
    }, 150);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    if (initialModel !== undefined) {
      setSelectedModel(initialModel);
      setPage(0);
    }
  }, [initialModel]);

  useEffect(() => {
    setPage(0);
  }, [rangeKey, selectedAgent, selectedModel]);

  const handleColsChange = (next: Record<string, boolean>) => {
    setVisibleCols(next);
    try {
      localStorage.setItem('tokenpulse.columns.v2', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let alive = true;
    void queryRequests({
      rangeKey,
      agent: selectedAgent,
      model: selectedModel,
      search: debouncedSearch,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    }).then((res) => {
      if (!alive) return;
      // 实时到达的新记录自动短暂柔和提示（仅在首次加载完成后生效）
      if (initializedRef.current) {
        const newlyAdded: string[] = [];
        for (const item of res.items) {
          if (!seenIdsRef.current.has(item.id)) {
            newlyAdded.push(item.id);
          }
        }
        if (newlyAdded.length > 0) {
          setFreshIds(new Set(newlyAdded));
          window.setTimeout(() => setFreshIds(new Set()), 1800);
        }
      } else {
        initializedRef.current = true;
      }
      for (const item of res.items) {
        seenIdsRef.current.add(item.id);
      }
      setResult(res);
    });
    return () => {
      alive = false;
    };
  }, [rangeKey, selectedAgent, selectedModel, debouncedSearch, page, refreshTick]);

  const agentOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [
      { value: '', label: `全部 Agent (${result.agents.length})` },
    ];
    for (const a of result.agents) {
      opts.push({
        value: a,
        label: a,
        icon: <AgentIcon agent={a} size={15} />,
      });
    }
    return opts;
  }, [result.agents]);

  const modelOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [
      { value: '', label: `全部模型 (${result.models.length})` },
    ];
    if (selectedModel && !result.models.includes(selectedModel)) {
      opts.push({ value: selectedModel, label: `${selectedModel}（系列）` });
    }
    for (const m of result.models) {
      opts.push({ value: m, label: m });
    }
    return opts;
  }, [result.models, selectedModel]);

  const show = (k: string) => Boolean(visibleCols[k]);
  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  return (
    <div className="h-full flex flex-col px-7 pb-6 pt-1 gap-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            请求日志
          </h1>
          <span className="px-2.5 py-0.5 rounded-full text-[12px] font-semibold bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] tabular-nums">
            {result.total}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[var(--tp-text-secondary)]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                watchActive ? 'bg-emerald-500 animate-pulse-dot' : 'bg-slate-400'
              }`}
            />
            {watchActive ? '实时自动同步' : '已暂停同步'}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] p-0.5 rounded-xl">
            {rangeLabels.map((r) => {
              const active = rangeKey === r.key;
              return (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => onRangeChange(r.key)}
                  style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                  className={`h-8 px-3 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          {result.agents.length > 1 && (
            <ModernSelect
              value={selectedAgent}
              options={agentOptions}
              onChange={setSelectedAgent}
              minWidthClass="min-w-[144px]"
            />
          )}

          <ModernSelect
            value={selectedModel}
            options={modelOptions}
            onChange={setSelectedModel}
            minWidthClass="min-w-[168px]"
          />

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--tp-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索模型 / 会话 / 工具..."
              className="h-9 w-52 pl-8 pr-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] text-[var(--tp-text-primary)] placeholder:text-[var(--tp-text-muted)] outline-none focus:border-[var(--tp-accent)]"
            />
          </div>

          <ColumnPicker visibleCols={visibleCols} onChange={handleColsChange} />
        </div>
      </div>

      <div className="bento-card flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead className="sticky top-0 z-10 bg-[var(--tp-card-bg)] border-b border-[var(--tp-divider)]">
              <tr className="text-[12px] font-medium text-[var(--tp-text-secondary)]">
                {show('time') && <th className="py-3.5 pl-5 pr-3">时间</th>}
                {show('agent') && <th className="py-3.5 px-3">AGENT</th>}
                {show('requestModel') && <th className="py-3.5 px-3">请求模型</th>}
                {show('source') && <th className="py-3.5 px-3">供应商 · 账号</th>}
                {show('sentModel') && <th className="py-3.5 px-3">发送模型</th>}
                {show('actualModel') && <th className="py-3.5 px-3">实际模型</th>}
                {show('effort') && <th className="py-3.5 px-3">推理强度</th>}
                {show('input') && <th className="py-3.5 px-3 text-right">输入</th>}
                {show('output') && <th className="py-3.5 px-3 text-right">输出</th>}
                {show('cacheWrite') && <th className="py-3.5 px-3 text-right">缓存写入</th>}
                {show('cacheRead') && <th className="py-3.5 px-3 text-right">缓存读取</th>}
                {show('cacheHitRate') && (
                  <th className="py-3.5 px-3 text-right">
                    <span
                      className="inline-flex items-center gap-1"
                      title="≥85% 优秀(绿) · 55-85% 正常(蓝) · <55% 偏低(橙)"
                    >
                      缓存命中率 <HelpCircle className="w-3 h-3 text-[var(--tp-text-muted)]" />
                    </span>
                  </th>
                )}
                {show('cost') && <th className="py-3.5 px-3 text-right">费用</th>}
                {show('ttft') && (
                  <th className="py-3.5 px-3 text-right">
                    <span
                      className="inline-flex items-center gap-1"
                      title="由本地 OTel 精确采集（Codex / Claude 新会话生效）"
                    >
                      首字耗时 <HelpCircle className="w-3 h-3 text-[var(--tp-text-muted)]" />
                    </span>
                  </th>
                )}
                {show('duration') && (
                  <th className="py-3.5 px-3 text-right">
                    <span
                      className="inline-flex items-center gap-1"
                      title="命中本地 OTel 遥测显示精确值；历史记录按本地日志时间锚点近似估算（带 ≈）"
                    >
                      耗时 <HelpCircle className="w-3 h-3 text-[var(--tp-text-muted)]" />
                    </span>
                  </th>
                )}
                {show('speed') && <th className="py-3.5 px-3 text-right">速度</th>}
                {show('status') && <th className="py-3.5 pl-3 pr-5 text-right">状态</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--tp-divider)] text-[13px]">
              {result.items.map((r) => {
                const hit = getCacheHitStyle(r.cacheHitRate);
                const isFresh = freshIds.has(r.id);
                return (
                  <tr
                    key={r.id}
                    onClick={() => setActiveRecord(r)}
                    className={`transition-colors duration-300 cursor-pointer ${
                      isFresh
                        ? 'bg-[var(--tp-accent-soft)]/70 hover:bg-[var(--tp-accent-soft)]'
                        : 'hover:bg-[var(--tp-surface-subtle)]/75'
                    }`}
                  >
                    {show('time') && (
                      <td className="py-3 pl-5 pr-3 font-mono text-[12.5px] text-[var(--tp-text-secondary)] tabular-nums">
                        {formatDateTime(r.timestamp)}
                      </td>
                    )}
                    {show('agent') && (
                      <td className="py-3 px-3">
                        <span className="inline-flex items-center gap-2 font-medium text-[var(--tp-text-primary)]">
                          <AgentIcon agent={r.agent} size={18} />
                          {r.agent}
                        </span>
                      </td>
                    )}
                    {show('requestModel') && (
                      <td className="py-3 px-3 text-[var(--tp-text-muted)] font-mono text-[12px]">
                        {r.requestModel || '—'}
                      </td>
                    )}
                    {show('source') && (
                      <td className="py-3 px-3 text-[var(--tp-text-secondary)]">
                        {r.sourceLabel}
                      </td>
                    )}
                    {show('sentModel') && (
                      <td className="py-3 px-3 font-mono text-[12.5px] font-medium text-[var(--tp-text-primary)]">
                        {r.sentModel || r.actualModel || '—'}
                      </td>
                    )}
                    {show('actualModel') && (
                      <td className="py-3 px-3 font-mono text-[12px] text-[var(--tp-text-secondary)]">
                        {r.actualModel || '—'}
                      </td>
                    )}
                    {show('effort') && (
                      <td className="py-3 px-3">
                        {r.reasoningEffort ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--tp-accent-soft)] text-[var(--tp-accent)]">
                            {r.reasoningEffort}
                          </span>
                        ) : (
                          <span className="text-[var(--tp-text-muted)]">—</span>
                        )}
                      </td>
                    )}
                    {show('input') && (
                      <td className="py-3 px-3 text-right font-medium text-[var(--tp-text-primary)] tabular-nums">
                        {formatTokensCompact(r.inputTokens)}
                      </td>
                    )}
                    {show('output') && (
                      <td className="py-3 px-3 text-right font-medium text-[var(--tp-text-primary)] tabular-nums">
                        {formatTokensCompact(r.outputTokens)}
                      </td>
                    )}
                    {show('cacheWrite') && (
                      <td className="py-3 px-3 text-right text-[var(--tp-text-muted)] tabular-nums">
                        {formatTokensCompact(r.cacheWrite)}
                      </td>
                    )}
                    {show('cacheRead') && (
                      <td className="py-3 px-3 text-right font-medium text-[var(--tp-text-primary)] tabular-nums">
                        {formatTokensCompact(r.cacheRead)}
                      </td>
                    )}
                    {show('cacheHitRate') && (
                      <td className="py-3 px-3 text-right tabular-nums">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-semibold ${hit.badgeClass}`}
                        >
                          {formatPercent(r.cacheHitRate)}
                        </span>
                      </td>
                    )}
                    {show('cost') && (
                      <td className="py-3 px-3 text-right font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatCost(r.costUsd)}
                      </td>
                    )}
                    {show('ttft') && (
                      <td
                        title={r.telemetryMatched && r.ttftSeconds !== null ? 'OTel 精确首字耗时' : undefined}
                        className={`py-3 px-3 text-right tabular-nums ${
                          r.ttftSeconds !== null
                            ? 'font-medium text-[var(--tp-text-primary)]'
                            : 'text-[var(--tp-text-muted)]'
                        }`}
                      >
                        {r.ttftSeconds !== null
                          ? formatDuration(r.ttftSeconds, Boolean(r.ttftApprox))
                          : '—'}
                      </td>
                    )}
                    {show('duration') && (
                      <td
                        title={
                          r.telemetryMatched
                            ? 'OTel 精确响应耗时'
                            : r.durationApprox
                              ? '本地会话日志时间锚点近似估算'
                              : undefined
                        }
                        className={`py-3 px-3 text-right font-medium tabular-nums ${getDurationTone(r.durationSeconds)}`}
                      >
                        {formatDuration(r.durationSeconds, r.durationApprox)}
                      </td>
                    )}
                    {show('speed') && (
                      <td className="py-3 px-3 text-right text-[var(--tp-text-secondary)] tabular-nums">
                        {formatSpeed(r.tokensPerSec)}
                      </td>
                    )}
                    {show('status') && (
                      <td className="py-3 pl-3 pr-5 text-right">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${
                            r.status === 'success'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : r.status === 'error'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              r.status === 'success'
                                ? 'bg-emerald-500'
                                : r.status === 'error'
                                  ? 'bg-rose-500'
                                  : 'bg-amber-500'
                            }`}
                          />
                          {r.status === 'success' ? '成功' : r.rawStatus || r.status}
                        </span>
                      </td>
                    )}
                  </tr>
                );
              })}

              {result.items.length === 0 && (
                <tr>
                  <td
                    colSpan={17}
                    className="py-20 text-center text-[13px] text-[var(--tp-text-muted)]"
                  >
                    当前筛选范围内暂无请求记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {result.total > PAGE_SIZE && (
          <div className="px-5 py-2.5 border-t border-[var(--tp-divider)] flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)] tabular-nums">
            <span>
              第 {page * PAGE_SIZE + 1} – {Math.min((page + 1) * PAGE_SIZE, result.total)} 条，共{' '}
              {result.total} 条
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="w-7 h-7 rounded-lg border border-[var(--tp-divider)] flex items-center justify-center disabled:opacity-35 hover:bg-[var(--tp-surface-subtle)] cursor-pointer disabled:cursor-default"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-medium text-[var(--tp-text-primary)]">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="w-7 h-7 rounded-lg border border-[var(--tp-divider)] flex items-center justify-center disabled:opacity-35 hover:bg-[var(--tp-surface-subtle)] cursor-pointer disabled:cursor-default"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <RequestDrawer record={activeRecord} onClose={() => setActiveRecord(null)} />
    </div>
  );
});
