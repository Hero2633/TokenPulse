import { memo } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Coins,
  Database,
  LayoutGrid,
  MessageSquareText,
  PanelLeft,
} from 'lucide-react';
import tokenPulseLogo from '../assets/tokenpulse-logo.png';
import type { NavPage } from '../types/api';

interface SidebarProps {
  activePage: NavPage;
  onSelectPage: (page: NavPage) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  totalRequests: number;
  watchActive: boolean;
  appVersion?: string;
}

const navItems: Array<{
  id: NavPage;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'dashboard', label: '总览', icon: LayoutGrid },
  { id: 'requests', label: '请求日志', icon: ArrowUpDown },
  { id: 'sessions', label: '会话分析', icon: MessageSquareText },
  { id: 'models', label: '模型排行', icon: BarChart3 },
  { id: 'pricing', label: '模型定价', icon: Coins },
  { id: 'sources', label: '数据源', icon: Database },
];

export const Sidebar = memo(function Sidebar({
  activePage,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  totalRequests,
  watchActive,
  appVersion,
}: SidebarProps) {
  return (
    <aside
      style={{ backgroundColor: 'var(--tp-sidebar-bg)' }}
      className={`h-full shrink-0 flex flex-col border-r border-[var(--tp-divider)] transition-[width] duration-150 ease-out ${
        collapsed ? 'w-[68px]' : 'w-[204px]'
      }`}
    >
      <div className="wails-drag h-14 px-3.5 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? '展开侧边栏' : '收起侧边栏'}
          className="wails-no-drag w-9 h-9 rounded-xl flex items-center justify-center text-[var(--tp-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <PanelLeft className="w-[18px] h-[18px]" />
        </button>

        {!collapsed && (
          <div className="flex items-center gap-2 pr-1">
            <img
              src={tokenPulseLogo}
              alt="TokenPulse"
              width={24}
              height={24}
              draggable={false}
              className="w-6 h-6 rounded-md object-contain shrink-0"
            />
            <span className="text-[14px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
              TokenPulse
            </span>
          </div>
        )}
      </div>

      <nav className="flex-1 px-2.5 py-1 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPage(item.id)}
              title={collapsed ? item.label : undefined}
              style={{
                backgroundColor: active ? 'var(--tp-nav-active-bg)' : 'transparent',
              }}
              className={`relative w-full h-10.5 px-3 rounded-xl flex items-center gap-3 text-[13.5px] transition-colors cursor-pointer ${
                active
                  ? 'font-semibold text-[var(--tp-text-primary)]'
                  : 'font-medium text-[var(--tp-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-[var(--tp-text-primary)]'
              }`}
            >
              {active && (
                <span
                  style={{ backgroundColor: 'var(--tp-accent)' }}
                  className="absolute left-0 top-1/2 -translate-y-1/2 w-[3.5px] h-5 rounded-r-full"
                />
              )}
              <Icon className="w-[17px] h-[17px] shrink-0" />
              {!collapsed && (
                <>
                  <span className="truncate">{item.label}</span>
                  {item.id === 'requests' && totalRequests > 0 && (
                    <span className="ml-auto text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/10 text-[var(--tp-text-secondary)] tabular-nums">
                      {totalRequests}
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* 极简底部状态标识 */}
      <div className="px-3.5 py-3 flex items-center justify-between text-[11.5px] text-[var(--tp-text-muted)]">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              watchActive ? 'bg-emerald-500 animate-pulse-dot' : 'bg-slate-400'
            }`}
          />
          {!collapsed && <span>{watchActive ? '实时监听中' : '监听已暂停'}</span>}
        </div>
        {!collapsed && <span className="font-mono text-[10.5px]">{appVersion || 'v0.2.0'}</span>}
      </div>
    </aside>
  );
});
