import { Minus, Pin, Square, X } from 'lucide-react';
import {
  windowClose,
  windowMinimize,
  windowToggleAlwaysOnTop,
  windowToggleMaximize,
} from '../lib/bridge';

interface TitleBarProps {
  alwaysOnTop: boolean;
  onAlwaysOnTopChange: (v: boolean) => void;
}

export function TitleBar({ alwaysOnTop, onAlwaysOnTopChange }: TitleBarProps) {
  const handlePin = async () => {
    const next = await windowToggleAlwaysOnTop();
    onAlwaysOnTopChange(next);
  };

  return (
    <header className="wails-drag h-10 shrink-0 flex items-center justify-end px-3 gap-0.5 select-none">
      <button
        type="button"
        onClick={handlePin}
        title={alwaysOnTop ? '取消窗口置顶' : '窗口置顶'}
        className={`wails-no-drag w-8 h-7 rounded-lg flex items-center justify-center transition-colors ${
          alwaysOnTop
            ? 'text-[var(--tp-accent)] bg-[var(--tp-accent-soft)]'
            : 'text-[var(--tp-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10'
        }`}
      >
        <Pin className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => void windowMinimize()}
        title="最小化"
        className="wails-no-drag w-8 h-7 rounded-lg flex items-center justify-center text-[var(--tp-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => void windowToggleMaximize()}
        title="最大化 / 还原"
        className="wails-no-drag w-8 h-7 rounded-lg flex items-center justify-center text-[var(--tp-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
      >
        <Square className="w-3 h-3" />
      </button>

      <button
        type="button"
        onClick={() => void windowClose()}
        title="关闭"
        className="wails-no-drag w-8 h-7 rounded-lg flex items-center justify-center text-[var(--tp-text-secondary)] hover:bg-rose-500 hover:text-white transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </header>
  );
}
