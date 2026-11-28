import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resetDefaultPricing, saveConfig } from '../lib/bridge';
import type { AppConfig, PricingRule } from '../types/api';

interface PricingPageProps {
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
}

export function PricingPage({ config, onConfigSaved }: PricingPageProps) {
  const [rules, setRules] = useState<PricingRule[]>([]);
  const [budget, setBudget] = useState<number>(5);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (config) {
      setRules(config.pricingRules.map((r) => ({ ...r })));
      setBudget(config.dailyBudgetUsd || 5);
    }
  }, [config]);

  const updateRule = (idx: number, patch: Partial<PricingRule>) => {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRule = () => {
    setRules((prev) => [
      {
        modelPattern: 'custom-model',
        displayName: '自定义模型',
        provider: 'Custom',
        inputPerMillion: 1.0,
        outputPerMillion: 5.0,
        cacheReadPerMillion: 0.1,
        cacheWritePerMillion: 0.0,
        note: '自定义单价',
      },
      ...prev,
    ]);
  };

  const removeRule = (idx: number) => {
    setRules((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const next: AppConfig = {
        ...config,
        pricingRules: rules,
        dailyBudgetUsd: Number(budget) > 0 ? Number(budget) : 5,
      };
      await saveConfig(next);
      onConfigSaved(next);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    const next = await resetDefaultPricing();
    if (next) {
      onConfigSaved(next);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    }
  };

  return (
    <div className="h-full flex flex-col px-7 pb-6 pt-1 gap-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
            模型定价表
          </h1>
          <p className="text-[12px] text-[var(--tp-text-muted)] mt-0.5">
            单位：USD / 每百万 Token（按最长前缀匹配，保存后立即重算历史与实时参考费用）
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 px-3 h-9 rounded-xl bg-[var(--tp-card-bg)] border border-[var(--tp-divider)] text-[12.5px]">
            <span className="text-[var(--tp-text-secondary)]">日预算参考 ($)</span>
            <input
              type="number"
              min="0.5"
              step="0.5"
              value={budget}
              onChange={(e) => setBudget(parseFloat(e.target.value) || 5)}
              className="w-16 bg-transparent text-right font-semibold text-[var(--tp-text-primary)] outline-none tabular-nums"
            />
          </div>

          <button
            type="button"
            onClick={addRule}
            className="h-9 px-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)] flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> 新增模型
          </button>

          <button
            type="button"
            onClick={() => void handleReset()}
            className="h-9 px-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] font-medium text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> 恢复默认
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            style={{ backgroundColor: 'var(--tp-accent)' }}
            className="h-9 px-4 rounded-xl text-white text-[13px] font-medium hover:brightness-105 flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {savedNotice ? '已保存并重算' : '保存配置'}
          </button>
        </div>
      </div>

      <div className="bento-card flex-1 min-h-0 overflow-auto">
        <table className="w-full text-left border-collapse text-[13px]">
          <thead className="sticky top-0 bg-[var(--tp-card-bg)] border-b border-[var(--tp-divider)] text-[12px] text-[var(--tp-text-secondary)]">
            <tr>
              <th className="py-3.5 pl-5 pr-3">匹配前缀</th>
              <th className="py-3.5 px-3">展示名称</th>
              <th className="py-3.5 px-3">系列</th>
              <th className="py-3.5 px-3 text-right">输入 ($/1M)</th>
              <th className="py-3.5 px-3 text-right">输出 ($/1M)</th>
              <th className="py-3.5 px-3 text-right">缓存读 ($/1M)</th>
              <th className="py-3.5 px-3 text-right">缓存写 ($/1M)</th>
              <th className="py-3.5 pl-3 pr-5 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--tp-divider)]">
            {rules.map((r, idx) => (
              <tr key={`${r.modelPattern}-${idx}`} className="hover:bg-[var(--tp-surface-subtle)]/50">
                <td className="py-2.5 pl-5 pr-3">
                  <input
                    value={r.modelPattern}
                    onChange={(e) => updateRule(idx, { modelPattern: e.target.value })}
                    className="w-40 px-2.5 py-1.5 rounded-lg bg-[var(--tp-surface-subtle)] font-mono text-[12px] text-[var(--tp-text-primary)] outline-none focus:ring-1 focus:ring-[var(--tp-accent)]"
                  />
                </td>
                <td className="py-2.5 px-3">
                  <input
                    value={r.displayName}
                    onChange={(e) => updateRule(idx, { displayName: e.target.value })}
                    className="w-36 px-2.5 py-1.5 rounded-lg bg-[var(--tp-surface-subtle)] text-[12.5px] text-[var(--tp-text-primary)] outline-none focus:ring-1 focus:ring-[var(--tp-accent)]"
                  />
                </td>
                <td className="py-2.5 px-3">
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--tp-surface-subtle)] text-[var(--tp-text-secondary)]">
                    {r.provider}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right">
                  <NumInput
                    value={r.inputPerMillion}
                    onChange={(v) => updateRule(idx, { inputPerMillion: v })}
                  />
                </td>
                <td className="py-2.5 px-3 text-right">
                  <NumInput
                    value={r.outputPerMillion}
                    onChange={(v) => updateRule(idx, { outputPerMillion: v })}
                  />
                </td>
                <td className="py-2.5 px-3 text-right">
                  <NumInput
                    value={r.cacheReadPerMillion}
                    onChange={(v) => updateRule(idx, { cacheReadPerMillion: v })}
                  />
                </td>
                <td className="py-2.5 px-3 text-right">
                  <NumInput
                    value={r.cacheWritePerMillion}
                    onChange={(v) => updateRule(idx, { cacheWritePerMillion: v })}
                  />
                </td>
                <td className="py-2.5 pl-3 pr-5 text-right">
                  <button
                    type="button"
                    onClick={() => removeRule(idx)}
                    title="删除规则"
                    className="w-8 h-8 rounded-lg text-[var(--tp-text-muted)] hover:text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NumInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      type="number"
      step="0.01"
      min="0"
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-20 px-2 py-1.5 rounded-lg bg-[var(--tp-surface-subtle)] text-right font-mono text-[12.5px] text-[var(--tp-text-primary)] tabular-nums outline-none focus:ring-1 focus:ring-[var(--tp-accent)]"
    />
  );
}
