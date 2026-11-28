import { HelpCircle, RefreshCw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ColumnPicker,
  getDefaultVisibleColumns,
} from '../components/ColumnPicker';
import { RequestDrawer } from '../components/RequestDrawer';
import { queryRequests } from '../lib/bridge';
import {
  formatCost,
  formatDuration,
  formatPercent,
  formatSpeed,
  formatTimeShort,
  formatTokensCompact,
  getDurationTone,
} from '../lib/format';
import type { RangeKey, RequestListResult, RequestRecord } from '../types/api';

interface RequestsPageProps {
  rangeKey: RangeKey;
  onRangeChange: (r: RangeKey) => void;
  refreshTick: number;
  onForceRefresh: () => void;
}

const rangeLabels: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近7天' },
  { key: '30d', label: '近30天' },
  { key: 'all', label: '全部' },
];

export function RequestsPage({
  rangeKey,
  onRangeChange,
  refreshTick,
  onForceRefresh,
}: RequestsPageProps) {
  const [search, setSearch] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [result, setResult] = useState<RequestListResult>({
    items: [],
    total: 0,
    agents: [],
    models: [],
    lastSyncUnix: 0,
  });
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('tokenpulse.columns.v1');
      if (saved) return { ...getDefaultVisibleColumns(), ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return getDefaultVisibleColumns();
  });
  const [activeRecord, setActiveRecord] = useState<RequestRecord | null>(null);

  const handleColsChange = (next: Record<string, boolean>) => {
    setVisibleCols(next);
    try {
      localStorage.setItem('tokenpulse.columns.v1', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let alive = true;
    void queryRequests({
      rangeKey,
      agent: '',
      model: selectedModel,
      search,
      limit: 300,
      offset: 0,
    }).then((res) => {
      if (alive) setResult(res);
    });
    return () => {
      alive = false;
    };
  }, [rangeKey, selectedModel, search, refreshTick]);

  const show = (k: string) => Boolean(visibleCols[k]);

  return (
    <div className="h-full flex flex-col px-7 pb-6 pt-1 gap-4 overflow-hidden">
      {/* 顶部标题与控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            请求日志
          </h1>
          <span className="px-2.5 py-0.5 rounded-full text-[12px] font-semibold bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] tabular-nums">
            {result.total}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* 紧凑时间周期胶囊 */}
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

          {/* 模型筛选 */}
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="h-9 px-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] text-[var(--tp-text-primary)] outline-none cursor-pointer"
          >
            <option value="">全部模型 ({result.models.length})</option>
            {result.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {/* 关键字搜索 */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--tp-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索模型 / 会话 / 工具..."
              className="h-9 w-52 pl-8 pr-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] text-[var(--tp-text-primary)] placeholder:text-[var(--tp-text-muted)] outline-none focus:border-[var(--tp-accent)]"
            />
          </div>

          <ColumnPicker visibleCols={visibleCols} onChange={handleColsChange} />

          <button
            type="button"
            onClick={onForceRefresh}
            title="立即刷新"
            className="w-9 h-9 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 主表格 Bento 容器 */}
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
                {show('cacheHitRate') && <th className="py-3.5 px-3 text-right">缓存命中率</th>}
                {show('cost') && <th className="py-3.5 px-3 text-right">费用</th>}
                {show('ttft') && (
                  <th className="py-3.5 px-3 text-right">
                    <span
                      className="inline-flex items-center gap-1"
                      title="Antigravity 本地日志不含原生首字时间戳，此列在后续 OTel 数据源接入后自动生效"
                    >
                      首字耗时 <HelpCircle className="w-3 h-3 text-[var(--tp-text-muted)]" />
                    </span>
                  </th>
                )}
                {show('duration') && (
                  <th className="py-3.5 px-3 text-right">
                    <span
                      className="inline-flex items-center gap-1"
                      title="实时监听按落盘时间差近似估算；历史记录按相邻步骤时间差估算（带 ≈ 标识）"
                    >
                      耗时 <HelpCircle className="w-3 h-3 text-[var(--tp-text-muted)]" />
                    </span>
                  </th>
                )}
                {show('speed') && (
                  <th className="py-3.5 px-3 text-right">
                    <span
                      className="inline-flex items-center gap-1"
                      title="按 输出 Token / 估算耗时 近似计算"
                    >
                      速度 <HelpCircle className="w-3 h-3 text-[var(--tp-text-muted)]" />
                    </span>
                  </th>
                )}
                {show('status') && <th className="py-3.5 pl-3 pr-5 text-right">状态</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--tp-divider)] text-[13px]">
              {result.items.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setActiveRecord(r)}
                  className="hover:bg-[var(--tp-surface-subtle)]/75 transition-colors cursor-pointer"
                >
                  {show('time') && (
                    <td className="py-3 pl-5 pr-3 text-[var(--tp-text-secondary)] tabular-nums">
                      {formatTimeShort(r.timestamp)}
                    </td>
                  )}
                  {show('agent') && (
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--tp-text-primary)]">
                        <span className="w-5 h-5 rounded-md bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          A
                        </span>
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
                        className={`font-medium ${
                          r.cacheHitRate >= 80
                            ? 'text-[var(--tp-accent)]'
                            : r.cacheHitRate > 0
                              ? 'text-[var(--tp-text-primary)]'
                              : 'text-[var(--tp-text-muted)]'
                        }`}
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
                    <td className="py-3 px-3 text-right text-[var(--tp-text-muted)] tabular-nums">
                      {r.ttftSeconds !== null ? formatDuration(r.ttftSeconds, true) : '—'}
                    </td>
                  )}
                  {show('duration') && (
                    <td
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
              ))}

              {result.items.length === 0 && (
                <tr>
                  <td
                    colSpan={17}
                    className="py-20 text-center text-[13px] text-[var(--tp-text-muted)]"
                  >
                    当前筛选范围内暂无本地请求记录（试试切换时间范围为「全部」，或在 Antigravity 中发起一次对话）
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RequestDrawer record={activeRecord} onClose={() => setActiveRecord(null)} />
    </div>
  );
}
