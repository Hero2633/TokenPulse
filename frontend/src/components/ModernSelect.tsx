import { Check, ChevronDown } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
}

interface ModernSelectProps {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  onChange: (value: string) => void;
  minWidthClass?: string;
}

/**
 * 现代自定义下拉选择器（彻底替代系统原生 select，保持浅/深色卡片统一质感）。
 */
export const ModernSelect = memo(function ModernSelect({
  value,
  options,
  placeholder = '请选择',
  onChange,
  minWidthClass = 'min-w-[164px]',
}: ModernSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-9 ${minWidthClass} max-w-[230px] px-3 rounded-xl border bg-[var(--tp-card-bg)] text-[13px] font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          open
            ? 'border-[var(--tp-accent)] text-[var(--tp-text-primary)]'
            : 'border-[var(--tp-divider)] text-[var(--tp-text-primary)] hover:border-[var(--tp-text-muted)]/40'
        }`}
      >
        <span className="inline-flex items-center gap-2 truncate">
          {current?.icon}
          <span className="truncate">{current ? current.label : placeholder}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-[var(--tp-text-muted)] transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--tp-accent)]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          style={{
            backgroundColor: 'var(--tp-card-bg)',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.22), 0 2px 6px rgba(0, 0, 0, 0.08)',
          }}
          className="absolute right-0 mt-1.5 min-w-full w-60 rounded-2xl border border-[var(--tp-divider)] p-1.5 z-40"
        >
          <div className="max-h-72 overflow-y-auto space-y-0.5">
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value || '__all__'}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-xl text-[13px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--tp-accent-soft)] text-[var(--tp-accent)] font-semibold'
                      : 'text-[var(--tp-text-primary)] hover:bg-[var(--tp-surface-subtle)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {opt.icon}
                    <span className="truncate font-mono text-[12.5px]">{opt.label}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    {opt.hint && (
                      <span className="text-[11px] text-[var(--tp-text-muted)] tabular-nums">
                        {opt.hint}
                      </span>
                    )}
                    {selected && <Check className="w-3.5 h-3.5 text-[var(--tp-accent)]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
