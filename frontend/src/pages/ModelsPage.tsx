import {
  ArrowDown,
  ArrowUp,
  Coins,
  ExternalLink,
  Layers,
  Repeat,
  Search,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import {
  formatCost,
  formatPercent,
  formatTokensCompact,
  getCacheHitStyle,
} from '../lib/format';
import type { DashboardStats, ModelBreakdown, RangeKey } from '../types/api';

export type ModelSortKey =
  | 'model'
  | 'cost'
  | 'tokens'
  | 'requests'
  | 'hitRate'
  | 'input'
  | 'cacheRead'
  | 'output'
  | 'avgTokens'
  | 'saved';

interface ModelsPageProps {
  stats: DashboardStats;
  rangeKey: RangeKey;
  onRangeChange: (r: RangeKey) => void;
  selectedAgent: string;
  onSelectAgent: (agent: string) => void;
  onOpenModelRequests: (model: string) => void;
}

const rangeOptions: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近7天' },
  { key: '30d', label: '近30天' },
  { key: 'all', label: '全部' },
];

const primarySortTabs: Array<{
  id: 'cost' | 'tokens' | 'requests';
  label: string;
  icon: typeof Coins;
}> = [
  { id: 'cost', label: '按费用 ($)', icon: Coins },
  { id: 'tokens', label: '按 Token', icon: Layers },
  { id: 'requests', label: '按调用次数', icon: Repeat },
];

const barColors = [
  '#007AFF',
  '#6366F1',
  '#10B981',
  '#0EA5E9',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
];

// 明细表可点击排序的列（顺序与表体 td 保持一致）
const sortableCols: Array<{ key: ModelSortKey; label: string }> = [
  { key: 'model', label: '模型' },
  { key: 'requests', label: '调用次数' },
  { key: 'input', label: '新增输入' },
  { key: 'cacheRead', label: '缓存读取' },
  { key: 'output', label: '输出' },
  { key: 'tokens', label: '总 Token' },
  { key: 'avgTokens', label: '均次 Token' },
  { key: 'hitRate', label: '缓存命中率' },
  { key: 'saved', label: '缓存节省' },
  { key: 'cost', label: '参考费用' },
];

const knownAgentOrder = ['Antigravity', 'Codex', 'Claude Code'];

function getMetricValue(m: ModelBreakdown, key: ModelSortKey): number {
  switch (key) {
    case 'cost':
      return m.costUsd;
    case 'tokens':
      return m.totalTokens;
    case 'requests':
      return m.requests;
    case 'hitRate':
      return m.cacheHitRate;
    case 'input':
      return m.inputTokens;
    case 'cacheRead':
      return m.cacheRead;
    case 'output':
      return m.outputTokens;
    case 'avgTokens':
      return m.requests > 0 ? m.totalTokens / m.requests : 0;
    case 'saved':
      return m.savedCostUsd;
    case 'model':
      return 0;
  }
}

/**
 * 独立模型消耗排行页：
 * - 支持按 费用($) / 总Token / 调用次数 / 缓存命中率 排序（支持升序/降序）；
 * - 支持时间范围、Agent 工具切换与模型名关键字筛选；
 * - 展示 4 项领跑速览卡、Top 8 横向可视化对比条以及完整明细表（点击直达请求日志）。
 */
export const ModelsPage = memo(function ModelsPage({
  stats,
  rangeKey,
  onRangeChange,
  selectedAgent,
  onSelectAgent,
  onOpenModelRequests,
}: ModelsPageProps) {
  const [sortKey, setSortKey] = useState<ModelSortKey>('cost');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [search, setSearch] = useState('');

  const agentTabs = useMemo(() => {
    const map = new Map<string, { name: string; requests: number }>();
    for (const ab of stats.agentDistributions) {
      map.set(ab.agent, { name: ab.agent, requests: ab.requests });
    }
    return Array.from(map.values()).sort((a, b) => {
      const ia = knownAgentOrder.indexOf(a.name);
      const ib = knownAgentOrder.indexOf(b.name);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [stats.agentDistributions]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? stats.modelDistributions.filter((m) =>
          m.model.toLowerCase().includes(q),
        )
      : [...stats.modelDistributions];

    list.sort((a, b) => {
      if (sortKey === 'model') {
        const c = a.model.localeCompare(b.model);
        return sortDesc ? -c : c;
      }
      const va = getMetricValue(a, sortKey);
      const vb = getMetricValue(b, sortKey);
      if (va !== vb) {
        return sortDesc ? vb - va : va - vb;
      }
      if (a.costUsd !== b.costUsd) return b.costUsd - a.costUsd;
      return b.totalTokens - a.totalTokens;
    });
    return list;
  }, [stats.modelDistributions, search, sortKey, sortDesc]);

  // 基于当前全部模型分布计算 4 项维度领跑卡（不受搜索排序切换扰动）
  const leaders = useMemo(() => {
    const all = stats.modelDistributions;
    if (all.length === 0) {
      return { topCost: null, topTokens: null, topRequests: null, topHit: null };
    }
    let topCost = all[0];
    let topTokens = all[0];
    let topRequests = all[0];
    let topHit = all[0];
    for (const m of all) {
      if (m.costUsd > topCost.costUsd) topCost = m;
      if (m.totalTokens > topTokens.totalTokens) topTokens = m;
      if (m.requests > topRequests.requests) topRequests = m;
      if (m.cacheHitRate > topHit.cacheHitRate) topHit = m;
    }
    return { topCost, topTokens, topRequests, topHit };
  }, [stats.modelDistributions]);

  const handleSortClick = (key: ModelSortKey) => {
    if (sortKey === key) {
      setSortDesc((prev) => !prev);
      return;
    }
    setSortKey(key);
    // 模型名称默认 A→Z 升序，数值列默认降序
    setSortDesc(key !== 'model');
  };

  // Top 8 对比进度条以本榜单中主排序维度最大值作为 100% 满宽参考
  const top8 = filteredModels.slice(0, 8);
  const barCompareKey: 'cost' | 'tokens' | 'requests' =
    sortKey === 'tokens' || sortKey === 'requests' ? sortKey : 'cost';
  const maxCompareVal = useMemo(() => {
    if (top8.length === 0) return 1;
    return Math.max(...top8.map((m) => getMetricValue(m, barCompareKey)), 1e-6);
  }, [top8, barCompareKey]);

  const renderSortIcon = (key: ModelSortKey) => {
    if (sortKey !== key) return null;
    return sortDesc ? (
      <ArrowDown className="w-3 h-3 inline ml-0.5 text-[var(--tp-accent)]" />
    ) : (
      <ArrowUp className="w-3 h-3 inline ml-0.5 text-[var(--tp-accent)]" />
    );
  };

  return (
    <div className="h-full overflow-y-auto px-7 pb-8 pt-1 space-y-4">
      {/* 顶部控制带 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            模型排行
          </h1>
          <span className="px-2.5 py-0.5 rounded-full text-[12px] font-semibold bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] tabular-nums">
            {filteredModels.length} 个模型
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] p-0.5 rounded-xl">
            {rangeOptions.map((opt) => {
              const active = rangeKey === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onRangeChange(opt.key)}
                  style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                  className={`h-8 px-3 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--tp-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选模型名称..."
              className="h-9 w-48 pl-8 pr-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] text-[var(--tp-text-primary)] placeholder:text-[var(--tp-text-muted)] outline-none focus:border-[var(--tp-accent)]"
            />
          </div>
        </div>
      </div>

      {/* Agent 切换 + 排序维度控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex flex-wrap items-center gap-1 bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => onSelectAgent('')}
            style={selectedAgent === '' ? { backgroundColor: 'var(--tp-accent)' } : undefined}
            className={`h-8 px-3 rounded-xl text-[12px] font-medium transition-colors cursor-pointer ${
              selectedAgent === ''
                ? 'text-white'
                : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)]'
            }`}
          >
            全部 Agent
          </button>
          {agentTabs.map((ag) => {
            const active = selectedAgent.toLowerCase() === ag.name.toLowerCase();
            return (
              <button
                key={ag.name}
                type="button"
                onClick={() => onSelectAgent(ag.name)}
                style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                className={`h-8 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-white'
                    : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)]'
                }`}
              >
                <AgentIcon agent={ag.name} size={15} />
                <span>{ag.name}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] p-1 rounded-2xl">
            {primarySortTabs.map((tab) => {
              const Icon = tab.icon;
              const active = sortKey === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSortClick(tab.id)}
                  style={active ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                  className={`h-8 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : 'text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setSortDesc((v) => !v)}
            title={sortDesc ? '当前降序，点击切换升序' : '当前升序，点击切换降序'}
            className="h-10 px-3 rounded-2xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[12px] font-medium text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] inline-flex items-center gap-1 cursor-pointer"
          >
            {sortDesc ? (
              <>
                <ArrowDown className="w-3.5 h-3.5 text-[var(--tp-accent)]" /> 降序
              </>
            ) : (
              <>
                <ArrowUp className="w-3.5 h-3.5 text-[var(--tp-accent)]" /> 升序
              </>
            )}
          </button>
        </div>
      </div>

      {/* 4 项领跑速览卡 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div
          onClick={() => handleSortClick('cost')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Coins className="w-3.5 h-3.5 text-emerald-500" /> 费用最高
            </span>
            {leaders.topCost && (
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                {leaders.topCost.costSharePercent.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-[22px] font-bold text-[var(--tp-text-primary)] tabular-nums leading-none">
            {leaders.topCost ? formatCost(leaders.topCost.costUsd) : '—'}
          </div>
          <div className="text-[12px] font-mono text-[var(--tp-text-muted)] truncate">
            {leaders.topCost?.model || '暂无数据'}
          </div>
        </div>

        <div
          onClick={() => handleSortClick('tokens')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Layers className="w-3.5 h-3.5 text-[#007AFF]" /> 吞吐最高
            </span>
            {leaders.topTokens && (
              <span className="text-[11px] text-[var(--tp-accent)] font-semibold tabular-nums">
                {leaders.topTokens.sharePercent.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-[22px] font-bold text-[var(--tp-text-primary)] tabular-nums leading-none">
            {leaders.topTokens ? formatTokensCompact(leaders.topTokens.totalTokens) : '—'}
          </div>
          <div className="text-[12px] font-mono text-[var(--tp-text-muted)] truncate">
            {leaders.topTokens?.model || '暂无数据'}
          </div>
        </div>

        <div
          onClick={() => handleSortClick('requests')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Repeat className="w-3.5 h-3.5 text-[#6366F1]" /> 调用最频
            </span>
            {leaders.topRequests && (
              <span className="text-[11px] text-indigo-500 font-semibold tabular-nums">
                {leaders.topRequests.requestSharePercent.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-[22px] font-bold text-[var(--tp-text-primary)] tabular-nums leading-none">
            {leaders.topRequests ? `${leaders.topRequests.requests.toLocaleString()} 次` : '—'}
          </div>
          <div className="text-[12px] font-mono text-[var(--tp-text-muted)] truncate">
            {leaders.topRequests?.model || '暂无数据'}
          </div>
        </div>

        <div
          onClick={() => handleSortClick('hitRate')}
          className="bento-card bento-card-interactive p-4 flex flex-col justify-between gap-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[12px] text-[var(--tp-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Sparkles className="w-3.5 h-3.5 text-sky-500" /> 最高缓存命中
            </span>
            {leaders.topHit && (
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                省 {formatCost(leaders.topHit.savedCostUsd)}
              </span>
            )}
          </div>
          <div
            className={`text-[22px] font-bold tabular-nums leading-none ${
              leaders.topHit
                ? getCacheHitStyle(leaders.topHit.cacheHitRate).textClass
                : 'text-[var(--tp-text-primary)]'
            }`}
          >
            {leaders.topHit ? formatPercent(leaders.topHit.cacheHitRate) : '—'}
          </div>
          <div className="text-[12px] font-mono text-[var(--tp-text-muted)] truncate">
            {leaders.topHit?.model || '暂无数据'}
          </div>
        </div>
      </div>

      {/* Top 8 可视化横向对比榜单 */}
      <div className="bento-card p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[var(--tp-text-primary)] inline-flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            Top {Math.min(8, filteredModels.length)} 模型横向对比
            <span className="text-[11.5px] font-normal text-[var(--tp-text-muted)]">
              （点击条目直达该模型请求日志）
            </span>
          </h2>
          <span className="text-[11.5px] text-[var(--tp-text-muted)]">
            {barCompareKey === 'cost'
              ? '按参考费用排序'
              : barCompareKey === 'tokens'
                ? '按总 Token 吞吐排序'
                : '按调用次数排序'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
          {top8.map((m, idx) => {
            const val = getMetricValue(m, barCompareKey);
            const widthPct = maxCompareVal > 0 ? Math.max(3, (val / maxCompareVal) * 100) : 3;
            const sharePct =
              barCompareKey === 'cost'
                ? m.costSharePercent
                : barCompareKey === 'tokens'
                  ? m.sharePercent
                  : m.requestSharePercent;
            const badgeColor =
              idx === 0
                ? 'bg-amber-500/18 text-amber-600 dark:text-amber-300'
                : idx === 1
                  ? 'bg-slate-400/20 text-slate-600 dark:text-slate-300'
                  : idx === 2
                    ? 'bg-orange-500/18 text-orange-600 dark:text-orange-300'
                    : 'bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)]';

            return (
              <button
                key={m.model}
                type="button"
                onClick={() => onOpenModelRequests(m.model)}
                className="text-left p-2.5 -m-1 rounded-xl hover:bg-[var(--tp-surface-subtle)]/75 transition-colors cursor-pointer space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md text-[11px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${badgeColor}`}
                    >
                      {idx + 1}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {(m.agents ?? []).map((ag) => (
                        <AgentIcon key={ag} agent={ag} size={14} />
                      ))}
                    </div>
                    <span className="font-mono font-semibold text-[var(--tp-text-primary)] truncate">
                      {m.model}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums text-[12px]">
                    <span className="font-semibold text-[var(--tp-text-primary)]">
                      {barCompareKey === 'cost'
                        ? formatCost(m.costUsd)
                        : barCompareKey === 'tokens'
                          ? formatTokensCompact(m.totalTokens)
                          : `${m.requests.toLocaleString()} 次`}
                    </span>
                    <span className="text-[11px] text-[var(--tp-text-muted)] w-11 text-right">
                      {sharePct.toFixed(1)}%
                    </span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-[var(--tp-surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-200"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: barColors[idx % barColors.length],
                    }}
                  />
                </div>
              </button>
            );
          })}

          {top8.length === 0 && (
            <div className="col-span-2 py-8 text-center text-[13px] text-[var(--tp-text-muted)]">
              当前筛选范围内暂无模型消耗记录
            </div>
          )}
        </div>
      </div>

      {/* 全量模型明细排行表 */}
      <div className="bento-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse whitespace-nowrap text-[12.5px]">
            <thead className="bg-[var(--tp-surface-subtle)]/70 border-b border-[var(--tp-divider)] text-[var(--tp-text-secondary)]">
              <tr>
                <th className="py-3 pl-5 pr-2 w-12">排名</th>
                {sortableCols.map((col) => (
                  <th
                    key={col.key}
                    onClick={() => handleSortClick(col.key)}
                    className={`py-3 px-3 cursor-pointer hover:text-[var(--tp-text-primary)] select-none ${
                      col.key === 'model' ? '' : 'text-right'
                    } ${sortKey === col.key ? 'text-[var(--tp-text-primary)]' : ''}`}
                  >
                    {col.label}
                    {renderSortIcon(col.key)}
                  </th>
                ))}
                <th className="py-3 pl-3 pr-5 text-right">明细</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--tp-divider)] tabular-nums">
              {filteredModels.map((m, idx) => {
                const hit = getCacheHitStyle(m.cacheHitRate);
                const avgPerReq = m.requests > 0 ? m.totalTokens / m.requests : 0;
                const mainShare =
                  sortKey === 'tokens'
                    ? m.sharePercent
                    : sortKey === 'requests'
                      ? m.requestSharePercent
                      : m.costSharePercent;

                return (
                  <tr
                    key={m.model}
                    onClick={() => onOpenModelRequests(m.model)}
                    className="hover:bg-[var(--tp-surface-subtle)]/70 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 pl-5 pr-2 font-mono font-semibold text-[var(--tp-text-muted)]">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1 shrink-0">
                          {(m.agents ?? []).map((ag) => (
                            <AgentIcon key={ag} agent={ag} size={15} />
                          ))}
                        </div>
                        <span className="font-mono font-semibold text-[var(--tp-text-primary)]">
                          {m.model}
                        </span>
                        <span className="text-[11px] text-[var(--tp-text-muted)]">
                          {mainShare.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-[var(--tp-text-primary)]">
                      {m.requests.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--tp-text-secondary)]">
                      {formatTokensCompact(m.inputTokens)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--tp-text-secondary)]">
                      {formatTokensCompact(m.cacheRead)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--tp-text-secondary)]">
                      {formatTokensCompact(m.outputTokens)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[var(--tp-text-primary)]">
                      {formatTokensCompact(m.totalTokens)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--tp-text-muted)]">
                      {formatTokensCompact(avgPerReq)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11.5px] font-semibold ${hit.badgeClass}`}
                      >
                        {formatPercent(m.cacheHitRate)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--tp-text-secondary)]">
                      {formatCost(m.savedCostUsd)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCost(m.costUsd)}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right">
                      <span
                        title="查看该模型请求日志"
                        className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-[var(--tp-text-muted)] hover:text-[var(--tp-accent)]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                );
              })}

              {filteredModels.length === 0 && (
                <tr>
                  <td
                    colSpan={12}
                    className="py-16 text-center text-[13px] text-[var(--tp-text-muted)]"
                  >
                    暂无符合条件的模型数据
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
});
