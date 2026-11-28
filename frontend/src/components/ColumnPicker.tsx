import { Columns3, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface ColumnDef {
  key: string;
  label: string;
  defaultVisible: boolean;
}

export const ALL_REQUEST_COLUMNS: ColumnDef[] = [
  { key: 'time', label: '时间', defaultVisible: true },
  { key: 'agent', label: 'AGENT', defaultVisible: true },
  { key: 'requestModel', label: '请求模型', defaultVisible: false },
  { key: 'source', label: '供应商 · 账号', defaultVisible: true },
  { key: 'sentModel', label: '发送模型', defaultVisible: true },
  { key: 'actualModel', label: '实际模型', defaultVisible: false },
  { key: 'effort', label: '推理强度', defaultVisible: true },
  { key: 'input', label: '输入', defaultVisible: true },
  { key: 'output', label: '输出', defaultVisible: true },
  { key: 'cacheWrite', label: '缓存写入', defaultVisible: false },
  { key: 'cacheRead', label: '缓存读取', defaultVisible: true },
  { key: 'cacheHitRate', label: '缓存命中率', defaultVisible: true },
  { key: 'cost', label: '费用', defaultVisible: true },
  { key: 'ttft', label: '首字耗时', defaultVisible: false },
  { key: 'duration', label: '耗时', defaultVisible: true },
  { key: 'speed', label: '速度', defaultVisible: true },
  { key: 'status', label: '状态', defaultVisible: true },
];

export function getDefaultVisibleColumns(): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const c of ALL_REQUEST_COLUMNS) {
    map[c.key] = c.defaultVisible;
  }
  return map;
}

interface ColumnPickerProps {
  visibleCols: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
}

export function ColumnPicker({ visibleCols, onChange }: ColumnPickerProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="h-9 px-3 rounded-xl border border-[var(--tp-divider)] bg-[var(--tp-card-bg)] text-[13px] font-medium text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)] flex items-center gap-1.5 transition-colors cursor-pointer"
        title="自定义显示列（支持全部 17 列）"
      >
        <Columns3 className="w-4 h-4" />
        <span>列设置</span>
      </button>

      {open && (
        <div
          style={{ backgroundColor: 'var(--tp-card-bg)' }}
          className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--tp-divider)] shadow-xl p-3 z-40"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--tp-divider)]">
            <span className="text-[12px] font-semibold text-[var(--tp-text-primary)]">
              自定义展示列 (17)
            </span>
            <button
              type="button"
              onClick={() => onChange(getDefaultVisibleColumns())}
              className="text-[11px] text-[var(--tp-accent)] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> 恢复默认
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
            {ALL_REQUEST_COLUMNS.map((col) => (
              <label
                key={col.key}
                className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-[var(--tp-surface-subtle)] cursor-pointer text-[13px]"
              >
                <span className="text-[var(--tp-text-primary)]">{col.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(visibleCols[col.key])}
                  onChange={(e) =>
                    onChange({
                      ...visibleCols,
                      [col.key]: e.target.checked,
                    })
                  }
                  className="accent-[var(--tp-accent)] w-3.5 h-3.5 rounded cursor-pointer"
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
