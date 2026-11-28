package main

import (
	"context"
	"os"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"TokenPulse/internal/model"
	"TokenPulse/internal/pricing"
	"TokenPulse/internal/store"
	"TokenPulse/internal/watcher"
)

// App 暴露给前端调用的 Wails 应用结构体。
type App struct {
	ctx        context.Context
	store      *store.Store
	watcher    *watcher.Watcher
	mu         sync.Mutex
	alwaysOnTop bool
}

// NewApp 创建 TokenPulse 应用实例并加载本地配置。
func NewApp() *App {
	cfg := pricing.LoadOrDefaultConfig()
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

// startup 在 Wails 启动时调用：执行首次历史只读扫描并启动实时监听。
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	_, _ = a.store.ScanAll(false)
	_ = a.watcher.Start(ctx)
}

// shutdown 在应用退出时释放监听资源。
func (a *App) shutdown(ctx context.Context) {
	if a.watcher != nil {
		a.watcher.Stop()
	}
}

// GetDashboardStats 获取仪表盘聚合指标。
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
	return a.store.GetConfig()
}

// SaveConfig 保存配置与定价表并触发前端刷新。
func (a *App) SaveConfig(cfg model.AppConfig) error {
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

// ResetDefaultPricing 恢复默认参考单价表。
func (a *App) ResetDefaultPricing() (model.AppConfig, error) {
	cfg := a.store.GetConfig()
	cfg.PricingRules = pricing.DefaultPricingRules()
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

// --- 无边框窗口控制方法（匹配 FlClash 右上角标题栏） ---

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

func (a *App) WindowClose() {
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}
