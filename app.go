package main

import (
	"context"
	"os"
	"sync"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"TokenPulse/internal/autostart"
	"TokenPulse/internal/model"
	"TokenPulse/internal/pricing"
	"TokenPulse/internal/store"
	"TokenPulse/internal/tray"
	"TokenPulse/internal/watcher"
)

// App 暴露给前端调用的 Wails 应用结构体。
type App struct {
	ctx         context.Context
	store       *store.Store
	watcher     *watcher.Watcher
	trayMgr     *tray.Manager
	mu          sync.Mutex
	alwaysOnTop bool
	quitting    atomic.Bool
}

// NewApp 创建 TokenPulse 应用实例并加载本地配置。
func NewApp() *App {
	cfg := pricing.LoadOrDefaultConfig()
	// 以操作系统实际注册表状态同步 AutoStart，保证界面展示与系统现状一致（绝不默认开启）
	cfg.AutoStart = autostart.IsEnabled()

	st := store.New(cfg)
	app := &App{
		store: st,
	}
	app.watcher = watcher.New(st, func() {
		if app.ctx != nil {
			runtime.EventsEmit(app.ctx, "tokenpulse:updated")
		}
	})
	return app
}

// startup 在 Wails 启动时调用：执行首次历史只读扫描、启动实时监听与系统托盘。
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	_, _ = a.store.ScanAll(false)
	_ = a.watcher.Start(ctx)

	a.trayMgr = tray.Start(tray.Callbacks{
		OnShow: func() {
			if a.ctx != nil {
				runtime.WindowUnminimise(a.ctx)
				runtime.WindowShow(a.ctx)
			}
		},
		OnToggleWatch: func() {
			next := !a.store.IsWatchActive()
			_, _ = a.ToggleWatch(next)
		},
		IsWatching: func() bool {
			return a.store.IsWatchActive()
		},
		OnQuit: func() {
			a.QuitApp()
		},
	})
}

// beforeClose 拦截窗口关闭事件：当用户启用“关闭最小化到托盘”且非托盘主动退出时，仅隐藏窗口保持后台常驻。
func (a *App) beforeClose(ctx context.Context) (prevent bool) {
	if a.quitting.Load() {
		return false
	}
	if a.store.GetConfig().CloseToTray {
		runtime.WindowHide(ctx)
		return true
	}
	return false
}

// shutdown 在真正退出应用时释放监听与托盘图标。
func (a *App) shutdown(ctx context.Context) {
	if a.watcher != nil {
		a.watcher.Stop()
	}
	if a.trayMgr != nil {
		a.trayMgr.Stop()
	}
}

// QuitApp 真正退出整个应用程序（由系统托盘右键「退出」调用）。
func (a *App) QuitApp() {
	a.quitting.Store(true)
	if a.trayMgr != nil {
		a.trayMgr.Stop()
	}
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}

// GetDashboardStats 获取总览聚合指标。
func (a *App) GetDashboardStats(rangeKey string) model.DashboardStats {
	return a.store.GetDashboardStats(rangeKey)
}

// QueryRequests 查询并筛选请求明细表。
func (a *App) QueryRequests(q model.RequestQuery) model.RequestListResult {
	return a.store.QueryRequests(q)
}

// GetSessions 获取会话维度的消耗统计与上下文轨迹。
func (a *App) GetSessions(rangeKey string) []model.SessionSummary {
	return a.store.GetSessions(rangeKey)
}

// GetRequestByID 按 ID 获取单条完整请求记录。
func (a *App) GetRequestByID(id string) *model.RequestRecord {
	return a.store.GetRequestByID(id)
}

// GetConfig 获取当前本地配置与定价表。
func (a *App) GetConfig() model.AppConfig {
	cfg := a.store.GetConfig()
	cfg.AutoStart = autostart.IsEnabled()
	return cfg
}

// SaveConfig 保存配置与定价表，并按需同步系统开机自启状态。
func (a *App) SaveConfig(cfg model.AppConfig) error {
	if err := autostart.SetEnabled(cfg.AutoStart); err != nil {
		// 若注册表操作失败，保持实际状态不谎报成功
		cfg.AutoStart = autostart.IsEnabled()
	}
	if err := a.store.UpdateConfig(cfg); err != nil {
		return err
	}
	if a.watcher != nil {
		a.watcher.RefreshWatchDirs()
	}
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "tokenpulse:updated")
	}
	return nil
}

// SetAutoStart 单独切换开机自启动配置（默认关闭，仅由用户主动触发）。
func (a *App) SetAutoStart(enabled bool) (bool, error) {
	if err := autostart.SetEnabled(enabled); err != nil {
		return autostart.IsEnabled(), err
	}
	cfg := a.store.GetConfig()
	cfg.AutoStart = enabled
	if err := a.store.UpdateConfig(cfg); err != nil {
		return enabled, err
	}
	return enabled, nil
}

// SetCloseToTray 切换点击关闭按钮时是否最小化到托盘。
func (a *App) SetCloseToTray(enabled bool) (bool, error) {
	cfg := a.store.GetConfig()
	cfg.CloseToTray = enabled
	if err := a.store.UpdateConfig(cfg); err != nil {
		return cfg.CloseToTray, err
	}
	return enabled, nil
}

// ResetDefaultPricing 恢复校准后的默认参考单价表。
func (a *App) ResetDefaultPricing() (model.AppConfig, error) {
	cfg := a.store.GetConfig()
	cfg.PricingRules = pricing.DefaultPricingRules()
	cfg.PricingVersion = pricing.CurrentPricingVersion
	err := a.SaveConfig(cfg)
	return cfg, err
}

// ToggleWatch 切换实时文件监听开关。
func (a *App) ToggleWatch(enabled bool) (bool, error) {
	if err := a.store.SetWatchActive(enabled); err != nil {
		return a.store.IsWatchActive(), err
	}
	if enabled {
		_, _ = a.store.ScanAll(false)
		if a.watcher != nil {
			a.watcher.RefreshWatchDirs()
		}
	}
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "tokenpulse:updated")
	}
	return enabled, nil
}

// ForceRefresh 手动触发一次增量扫描。
func (a *App) ForceRefresh() error {
	_, err := a.store.ScanAll(false)
	if err == nil && a.ctx != nil {
		runtime.EventsEmit(a.ctx, "tokenpulse:updated")
	}
	return err
}

// SelectBrainDirectory 打开系统目录选择器供用户自定义 Antigravity 日志目录。
func (a *App) SelectBrainDirectory() (string, error) {
	if a.ctx == nil {
		return "", nil
	}
	current := a.store.GetConfig().AntigravityBrainDir
	if _, err := os.Stat(current); err != nil {
		current, _ = os.UserHomeDir()
	}
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title:            "选择 Antigravity brain 会话日志目录",
		DefaultDirectory: current,
	})
}

// --- 无边框窗口控制方法 ---

func (a *App) WindowToggleAlwaysOnTop() bool {
	a.mu.Lock()
	a.alwaysOnTop = !a.alwaysOnTop
	next := a.alwaysOnTop
	a.mu.Unlock()
	if a.ctx != nil {
		runtime.WindowSetAlwaysOnTop(a.ctx, next)
	}
	return next
}

func (a *App) WindowMinimize() {
	if a.ctx != nil {
		runtime.WindowMinimise(a.ctx)
	}
}

func (a *App) WindowToggleMaximize() {
	if a.ctx != nil {
		runtime.WindowToggleMaximise(a.ctx)
	}
}

// WindowClose 点击自定义标题栏 X 按钮：若开启最小化到托盘则隐藏窗口常驻，否则彻底退出。
func (a *App) WindowClose() {
	if a.ctx == nil {
		return
	}
	if a.store.GetConfig().CloseToTray {
		runtime.WindowHide(a.ctx)
		return
	}
	a.QuitApp()
}
