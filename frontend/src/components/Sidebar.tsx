import {
  Activity,
  ArrowUpDown,
  Coins,
  Database,
  LayoutGrid,
  MessageSquareText,
  PanelLeft,
} from 'lucide-react';
import type { NavPage } from '../types/api';

interface SidebarProps {
  activePage: NavPage;
  onSelectPage: (page: NavPage) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  totalRequests: number;
}

const navItems: Array<{
  id: NavPage;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'dashboard', label: '仪表盘', icon: LayoutGrid },
  { id: 'requests', label: '请求日志', icon: ArrowUpDown },
  { id: 'sessions', label: '会话分析', icon: MessageSquareText },
  { id: 'pricing', label: '模型定价', icon: Coins },
  { id: 'sources', label: '数据源', icon: Database },
];

export function Sidebar({
  activePage,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  totalRequests,
}: SidebarProps) {
  return (
    <aside
      style={{ backgroundColor: 'var(--tp-sidebar-bg)' }}
      className={`h-full shrink-0 flex flex-col transition-all duration-200 border-r border-[var(--tp-divider)] ${
        collapsed ? 'w-[68px]' : 'w-[208px]'
      }`}
    >
      {/* 顶部栏：可拖拽 + 折叠按钮，贴合 FlClash 左上角风格 */}
      <div className="wails-drag h-14 px-3.5 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? '展开侧边栏' : '收起侧边栏'}
          className="wails-no-drag w-9 h-9 rounded-xl flex items-center justify-center text-[var(--tp-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
        >
          <PanelLeft className="w-[18px] h-[18px]" />
        </button>

        {!collapsed && (
          <div className="flex items-center gap-1.5 pr-1">
            <span className="w-6 h-6 rounded-lg bg-[var(--tp-accent)] text-white flex items-center justify-center shadow-sm">
              <Activity className="w-3.5 h-3.5" />
            </span>
            <span className="text-[14px] font-semibold tracking-tight text-[var(--tp-text-primary)]">
              TokenPulse
            </span>
          </div>
        )}
      </div>

      {/* 导航菜单 */}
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
              className={`relative w-full h-11 px-3 rounded-xl flex items-center gap-3 text-[14px] transition-all cursor-pointer ${
                active
                  ? 'font-semibold text-[var(--tp-text-primary)]'
                  : 'font-medium text-[var(--tp-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-[var(--tp-text-primary)]'
              }`}
            >
              {/* FlClash 标志性左侧蓝色细指示条 */}
              {active && (
                <span
                  style={{ backgroundColor: 'var(--tp-accent)' }}
                  className="absolute left-0 top-1/2 -translate-y-1/2 w-[3.5px] h-5 rounded-r-full"
                />
              )}
              <Icon
                className={`w-[18px] h-[18px] shrink-0 ${
                  active ? 'text-[var(--tp-text-primary)]' : 'text-[var(--tp-text-secondary)]'
                }`}
              />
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

      {/* 底部合规标识徽章 */}
      {!collapsed && (
        <div className="p-3.5">
          <div className="rounded-2xl px-3 py-2.5 bg-white/60 dark:bg-white/[0.04] border border-[var(--tp-divider)]">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-[12px] font-medium text-[var(--tp-text-primary)]">
                本地只读合规
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--tp-text-muted)]">
              不代理网络 · 不读取凭证 · 不留存对话正文
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
