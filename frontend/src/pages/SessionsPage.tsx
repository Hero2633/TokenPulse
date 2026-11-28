import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Layers,
  Sparkles,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AgentIcon } from '../components/AgentIcon';
import { RequestDrawer } from '../components/RequestDrawer';
import { getRequestByID, getSessions } from '../lib/bridge';
import {
  formatCost,
  formatDateTime,
  formatPercent,
  formatTimeShort,
  formatTokensCompact,
  getCacheHitStyle,
  shortSessionId,
} from '../lib/format';
import type {
  RangeKey,
  RequestRecord,
  SessionStepPoint,
  SessionSummary,
} from '../types/api';

interface SessionsPageProps {
  rangeKey: RangeKey;
  refreshTick: number;
  initialSessionId?: string;
}

function displaySessionTitle(s: SessionSummary): string {
  const t = s.sessionTitle?.trim();
  if (t) return t;
  return `未命名会话 · ${shortSessionId(s.sessionId)}`;
}

export const SessionsPage = memo(function SessionsPage({
  rangeKey,
  refreshTick,
  initialSessionId,
}: SessionsPageProps) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialSessionId || '');
  const [agentFilter, setAgentFilter] = useState<string>('');
  const [collapsedAgents, setCollapsedAgents] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState(false);

  // 上下文条形图交互状态：悬浮预览 + 点击锁定 + 双向联动表格
  const [hoveredStep, setHoveredStep] = useState<{
    step: SessionStepPoint;
    leftPct: number;
  } | null>(null);
  const [selectedStepIdx, setSelectedStepIdx] = useState<number | null>(null);
  const [drawerRecord, setDrawerRecord] = useState<RequestRecord | null>(null);

  const chartBoxRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());
  const barRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (initialSessionId) {
      setSelectedId(initialSessionId);
      setSelectedStepIdx(null);
    }
  }, [initialSessionId]);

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

  // 切换会话时清除旧步序选中
  useEffect(() => {
    setSelectedStepIdx(null);
    setHoveredStep(null);
  }, [selectedId]);

  const allAgents = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      const key = s.agent || '其他';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [sessions]);

  const groupedSessions = useMemo(() => {
    const groups = new Map<
      string,
      { agent: string; items: SessionSummary[]; totalCost: number }
    >();
    for (const s of sessions) {
      const ag = s.agent || '其他';
      if (agentFilter && ag !== agentFilter) continue;
      let g = groups.get(ag);
      if (!g) {
        g = { agent: ag, items: [], totalCost: 0 };
        groups.set(ag, g);
      }
      g.items.push(s);
      g.totalCost += s.totalCostUsd;
    }
    return Array.from(groups.values());
  }, [sessions, agentFilter]);

  const visibleFlat = useMemo(
    () => groupedSessions.flatMap((g) => g.items),
    [groupedSessions],
  );

  const active =
    visibleFlat.find((s) => s.sessionId === selectedId) ?? visibleFlat[0] ?? null;
  const maxCtx = active
    ? Math.max(...active.steps.map((s) => s.contextTotal), 1)
    : 1;
  const activeHitStyle = active ? getCacheHitStyle(active.avgCacheHitRate) : null;

  const selectedStepObj = useMemo(() => {
    if (!active || selectedStepIdx === null) return null;
    return active.steps.find((s) => s.stepIndex === selectedStepIdx) ?? null;
  }, [active, selectedStepIdx]);

  const toggleGroup = (agent: string) => {
    setCollapsedAgents((prev) => ({ ...prev, [agent]: !prev[agent] }));
  };

  const handleCopyId = (id: string) => {
    void navigator.clipboard?.writeText(id);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1500);
  };

  // 点击条形图柱子：锁定高亮并自动滚动下方表格到对应行
  const handleSelectBar = (step: SessionStepPoint) => {
    if (selectedStepIdx === step.stepIndex) {
      setSelectedStepIdx(null);
      return;
    }
    setSelectedStepIdx(step.stepIndex);
    const rowEl = rowRefs.current.get(step.stepIndex);
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  // 反向点击下方步骤表某一行：同步选中并滚动上方对应柱子到视野内
  const handleSelectRow = (step: SessionStepPoint) => {
    setSelectedStepIdx(step.stepIndex);
    const barEl = barRefs.current.get(step.stepIndex);
    if (barEl) {
      barEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  };

  const handleOpenStepDetail = async (step: SessionStepPoint) => {
    if (!step.recordId) return;
    const rec = await getRequestByID(step.recordId);
    if (rec) setDrawerRecord(rec);
  };

  const handleBarHover = (step: SessionStepPoint, el: HTMLButtonElement) => {
    const box = chartBoxRef.current;
    if (!box) {
      setHoveredStep({ step, leftPct: 50 });
      return;
    }
    const boxRect = box.getBoundingClientRect();
    const barRect = el.getBoundingClientRect();
    const center = barRect.left + barRect.width / 2 - boxRect.left;
    const pct = boxRect.width > 0 ? (center / boxRect.width) * 100 : 50;
    setHoveredStep({ step, leftPct: Math.min(82, Math.max(18, pct)) });
  };

  const previewStep = hoveredStep?.step ?? null;
  const previewHit = previewStep ? getCacheHitStyle(previewStep.cacheHitRate) : null;

  return (
    <div className="h-full flex flex-col px-7 pb-6 pt-1 gap-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-[23px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            会话分析
          </h1>
          <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
            按 Agent 分组管理对话，悬浮或点击条形图即可查看并联动定位具体步序
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setAgentFilter('')}
            style={!agentFilter ? { backgroundColor: 'var(--tp-accent)' } : undefined}
            className={`h-8 px-3 rounded-xl text-[12px] font-medium transition-colors cursor-pointer ${
              !agentFilter
                ? 'text-white'
                : 'bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
            }`}
          >
            全部 ({sessions.length})
          </button>
          {allAgents.map((a) => {
            const selected = agentFilter === a.name;
            return (
              <button
                key={a.name}
                type="button"
                onClick={() => setAgentFilter(selected ? '' : a.name)}
                style={selected ? { backgroundColor: 'var(--tp-accent)' } : undefined}
                className={`h-8 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  selected
                    ? 'text-white'
                    : 'bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]'
                }`}
              >
                <AgentIcon agent={a.name} size={14} />
                <span>{a.name}</span>
                <span className={`tabular-nums ${selected ? 'text-white/80' : 'text-[var(--tp-text-muted)]'}`}>
                  {a.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-4">
        {/* 左侧：按 Agent 分组的会话列表 */}
        <div className="bento-card col-span-12 lg:col-span-4 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
            {groupedSessions.map((group) => {
              const collapsed = Boolean(collapsedAgents[group.agent]);
              return (
                <div key={group.agent} className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.agent)}
                    className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between text-[12px] font-semibold text-[var(--tp-text-secondary)] hover:bg-[var(--tp-surface-subtle)] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          collapsed ? '-rotate-90' : ''
                        }`}
                      />
                      <AgentIcon agent={group.agent} size={15} />
                      <span className="text-[var(--tp-text-primary)]">{group.agent}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[11px] bg-[var(--tp-surface-subtle)] text-[var(--tp-text-muted)] tabular-nums">
                        {group.items.length}
                      </span>
                    </span>
                    <span className="text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatCost(group.totalCost)}
                    </span>
                  </button>

                  {!collapsed && (
                    <div className="space-y-1.5 pl-1">
                      {group.items.map((s) => {
                        const isSelected = active?.sessionId === s.sessionId;
                        const hit = getCacheHitStyle(s.avgCacheHitRate);
                        const title = displaySessionTitle(s);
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
                            <div className="flex items-start justify-between gap-2">
                              <span
                                title={title}
                                className="text-[13.5px] font-semibold text-[var(--tp-text-primary)] leading-snug line-clamp-1"
                              >
                                {title}
                              </span>
                              <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                                {formatCost(s.totalCostUsd)}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-[var(--tp-text-secondary)]">
                              <span className="truncate font-mono">{s.primaryModel || '—'}</span>
                              <span className="tabular-nums shrink-0">
                                {s.requestCount} 步
                                {s.subagentCount ? ` · 含${s.subagentCount}子任务` : ''}
                              </span>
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
                    </div>
                  )}
                </div>
              );
            })}

            {groupedSessions.length === 0 && (
              <div className="py-16 text-center text-[13px] text-[var(--tp-text-muted)]">
                暂无会话记录
              </div>
            )}
          </div>
        </div>

        {/* 右侧：选中会话详情与可交互上下文增长轨迹 */}
        <div className="bento-card col-span-12 lg:col-span-8 flex flex-col overflow-hidden p-5 gap-4">
          {active && activeHitStyle ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--tp-divider)]">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-2xl bg-[var(--tp-surface-subtle)] flex items-center justify-center shrink-0">
                    <AgentIcon agent={active.agent} size={22} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[16px] font-semibold text-[var(--tp-text-primary)] truncate">
                        {displaySessionTitle(active)}
                      </h2>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-secondary)] shrink-0">
                        {active.agent}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[var(--tp-text-muted)] tabular-nums">
                      <span>最近活跃：{formatDateTime(active.lastTime)}</span>
                      <span>·</span>
                      <span>共 {active.requestCount} 次请求</span>
                      <button
                        type="button"
                        onClick={() => handleCopyId(active.sessionId)}
                        title={`复制会话 ID：${active.sessionId}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md hover:bg-[var(--tp-surface-subtle)] hover:text-[var(--tp-text-primary)] transition-colors cursor-pointer"
                      >
                        {copiedId ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span className="text-[11px] text-emerald-500">已复制 ID</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span className="text-[11px]">ID</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-right tabular-nums shrink-0">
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

              {/* 上下文增长条形图：自定义悬浮浮卡 + 点击锁定联动 */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[var(--tp-text-primary)] flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-[var(--tp-accent)]" />
                      上下文增长轨迹
                    </span>
                    {selectedStepObj && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] text-[11.5px] font-medium tabular-nums">
                        <span>已选 #{selectedStepObj.stepIndex}</span>
                        <span>·</span>
                        <span>上下文 {formatTokensCompact(selectedStepObj.contextTotal)}</span>
                        <button
                          type="button"
                          onClick={() => void handleOpenStepDetail(selectedStepObj)}
                          className="ml-1 inline-flex items-center gap-0.5 underline hover:opacity-80 cursor-pointer"
                        >
                          详情 <ExternalLink className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedStepIdx(null)}
                          title="取消选中"
                          className="ml-0.5 hover:opacity-70 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-[var(--tp-text-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#007AFF]" /> 缓存读取
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#6366F1]" /> 新增输入
                    </span>
                  </div>
                </div>

                <div
                  ref={chartBoxRef}
                  onMouseLeave={() => setHoveredStep(null)}
                  className="relative h-52 rounded-2xl bg-[var(--tp-surface-subtle)] pt-14 px-3 pb-2 flex flex-col justify-end"
                >
                  {/* 现代悬浮数据浮卡（即时显示，无原生 title 延迟） */}
                  {previewStep && previewHit && hoveredStep && (
                    <div
                      style={{
                        left: `${hoveredStep.leftPct}%`,
                        transform: 'translateX(-50%)',
                        backgroundColor: 'var(--tp-card-bg)',
                        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.24)',
                      }}
                      className="pointer-events-none absolute top-2 z-20 px-3 py-2 rounded-xl border border-[var(--tp-divider)] text-[11.5px] whitespace-nowrap tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-semibold text-[var(--tp-text-primary)]">
                          步序 #{previewStep.stepIndex}
                          <span className="ml-1.5 font-normal text-[var(--tp-text-muted)]">
                            {formatTimeShort(previewStep.timestamp)}
                          </span>
                        </span>
                        <span className={`px-1.5 py-0.2 rounded-full text-[10.5px] font-semibold ${previewHit.badgeClass}`}>
                          命中 {formatPercent(previewStep.cacheHitRate)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-3 text-[var(--tp-text-secondary)]">
                        <span>
                          上下文 <strong className="text-[var(--tp-text-primary)]">{formatTokensCompact(previewStep.contextTotal)}</strong>
                        </span>
                        <span>缓存 {formatTokensCompact(previewStep.cacheRead)}</span>
                        <span>输入 {formatTokensCompact(previewStep.inputTokens)}</span>
                        <span>输出 {formatTokensCompact(previewStep.outputTokens)}</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCost(previewStep.costUsd)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* 可横向滚动的柱状列表 */}
                  <div className="flex-1 flex items-end gap-1.5 overflow-x-auto pb-1">
                    {active.steps.map((st) => {
                      const totalH = Math.max(10, (st.contextTotal / maxCtx) * 100);
                      const cacheRatio =
                        st.contextTotal > 0 ? (st.cacheRead / st.contextTotal) * 100 : 0;
                      const isSelected = selectedStepIdx === st.stepIndex;
                      const isHovered = hoveredStep?.step.stepIndex === st.stepIndex;
                      const dimmed =
                        selectedStepIdx !== null && !isSelected && !isHovered;

                      return (
                        <button
                          key={st.stepIndex}
                          ref={(el) => {
                            if (el) barRefs.current.set(st.stepIndex, el);
                            else barRefs.current.delete(st.stepIndex);
                          }}
                          type="button"
                          onMouseEnter={(e) => handleBarHover(st, e.currentTarget)}
                          onClick={() => handleSelectBar(st)}
                          className="flex-1 min-w-[26px] max-w-[42px] h-full flex flex-col justify-end items-center gap-1.5 cursor-pointer outline-none group"
                        >
                          <div className="w-full flex-1 flex flex-col justify-end items-center">
                            {isSelected && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--tp-accent)] mb-1 shrink-0" />
                            )}
                            <div
                              style={{ height: `${totalH}%` }}
                              className={`w-full rounded-t-lg overflow-hidden flex flex-col justify-end bg-[#6366F1]/85 transition-opacity duration-150 ${
                                isSelected
                                  ? 'ring-2 ring-[var(--tp-accent)] ring-offset-1 ring-offset-[var(--tp-surface-subtle)] opacity-100'
                                  : dimmed
                                    ? 'opacity-40'
                                    : isHovered
                                      ? 'brightness-115 opacity-100'
                                      : 'opacity-95'
                              }`}
                            >
                              <div
                                className="w-full bg-[#007AFF]"
                                style={{ height: `${cacheRatio}%` }}
                              />
                            </div>
                          </div>

                          <span
                            className={`text-[10px] px-1 rounded tabular-nums transition-colors ${
                              isSelected
                                ? 'bg-[var(--tp-accent)] text-white font-semibold'
                                : isHovered
                                  ? 'text-[var(--tp-accent)] font-semibold'
                                  : 'text-[var(--tp-text-muted)]'
                            }`}
                          >
                            #{st.stepIndex}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 逐步骤明细表（与上方条形图双向联动，双击或点右侧按钮看详情抽屉） */}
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
                      <th className="py-2.5 px-3 text-right">详情</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--tp-divider)] tabular-nums">
                    {active.steps.map((st) => {
                      const stHit = getCacheHitStyle(st.cacheHitRate);
                      const isRowSelected = selectedStepIdx === st.stepIndex;
                      return (
                        <tr
                          key={st.stepIndex}
                          ref={(el) => {
                            if (el) rowRefs.current.set(st.stepIndex, el);
                            else rowRefs.current.delete(st.stepIndex);
                          }}
                          onClick={() => handleSelectRow(st)}
                          className={`transition-colors cursor-pointer ${
                            isRowSelected
                              ? 'bg-[var(--tp-accent-soft)]/80'
                              : 'hover:bg-[var(--tp-surface-subtle)]/60'
                          }`}
                        >
                          <td className="py-2 px-3 font-mono font-semibold text-[var(--tp-text-primary)]">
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
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleOpenStepDetail(st);
                              }}
                              title="查看该步请求详情"
                              className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-[var(--tp-text-muted)] hover:text-[var(--tp-accent)] hover:bg-[var(--tp-surface-subtle)] cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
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

      <RequestDrawer record={drawerRecord} onClose={() => setDrawerRecord(null)} />
    </div>
  );
});
