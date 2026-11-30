package app

import (
	"context"
	"fmt"
	"os"
	"sync"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"TokenPulse/internal/config"
	"TokenPulse/internal/domain"
	"TokenPulse/internal/otel"
	"TokenPulse/internal/platform/autostart"
	"TokenPulse/internal/platform/tray"
	"TokenPulse/internal/pricing"
	"TokenPulse/internal/store"
	"TokenPulse/internal/watcher"
)

// 构建期可通过 -ldflags 注入的开源版本信息。
var (
	Version   = "v0.2.4"
	Commit    = "dev"
	BuildDate = ""
)

// Service 负责应用生命周期编排并向前端暴露 Wails RPC 绑定方法。
type Service struct {
	ctx          context.Context
	store        *store.Store
	watcher      *watcher.Watcher
	trayMgr      *tray.Manager
	otelStore    *otel.SidecarStore
	otelReceiver *otel.Receiver
	otelMu       sync.RWMutex
	otelAgents   []domain.OtelAgentSyncState
	mu           sync.Mutex
	alwaysOnTop  bool
	quitting     atomic.Bool
}

func NewService() *Service {
	cfg := config.LoadOrDefault()
	cfg.AutoStart = autostart.IsEnabled()

	st := store.New(cfg)
	otelStore := otel.NewSidecarStore(config.OtelMetricsFilePath())
	st.SetOtelSidecar(otelStore)

	svc := &Service{
		store:     st,
		otelStore: otelStore,
	}
	emitUpdated := func() {
		if svc.ctx != nil {
			runtime.EventsEmit(svc.ctx, "tokenpulse:updated")
		}
	}
	svc.watcher = watcher.New(st, emitUpdated)
	svc.otelReceiver = otel.NewReceiver(otelStore, emitUpdated)
	return svc
}

func (s *Service) Startup(ctx context.Context) {
	s.ctx = ctx
	// 启动本地 OTLP/HTTP 回环接收器并按开关自动同步 Codex / Claude 配置
	s.applyOtelConfig(s.store.GetConfig())
	_, _ = s.store.ScanAll(false)
	_ = s.watcher.Start(ctx)
	runtime.EventsEmit(s.ctx, "tokenpulse:updated")

	s.trayMgr = tray.Start(tray.Callbacks{
		OnShow: func() {
			if s.ctx != nil {
				runtime.WindowUnminimise(s.ctx)
				runtime.WindowShow(s.ctx)
			}
		},
		OnToggleWatch: func() {
			next := !s.store.IsWatchActive()
			_, _ = s.ToggleWatch(next)
		},
		IsWatching: func() bool {
			return s.store.IsWatchActive()
		},
		OnQuit: func() {
			s.QuitApp()
		},
	})
}

func (s *Service) BeforeClose(ctx context.Context) bool {
	if s.quitting.Load() {
		return false
	}
	if s.store.GetConfig().CloseToTray {
		runtime.WindowHide(ctx)
		return true
	}
	return false
}

func (s *Service) Shutdown(ctx context.Context) {
	if s.otelReceiver != nil {
		s.otelReceiver.Stop()
	}
	if s.watcher != nil {
		s.watcher.Stop()
	}
	if s.trayMgr != nil {
		s.trayMgr.Stop()
	}
}

// OnSecondInstanceLaunch 拦截重复启动的实例，将已有主窗口从最小化或系统托盘唤醒并置前。
func (s *Service) OnSecondInstanceLaunch(_ options.SecondInstanceData) {
	if s.ctx == nil {
		return
	}
	runtime.WindowUnminimise(s.ctx)
	runtime.WindowShow(s.ctx)
	s.mu.Lock()
	pinned := s.alwaysOnTop
	s.mu.Unlock()
	runtime.WindowSetAlwaysOnTop(s.ctx, true)
	if !pinned {
		runtime.WindowSetAlwaysOnTop(s.ctx, false)
	}
}

func (s *Service) QuitApp() {
	s.quitting.Store(true)
	if s.trayMgr != nil {
		s.trayMgr.Stop()
	}
	if s.ctx != nil {
		runtime.Quit(s.ctx)
	}
}

func (s *Service) GetAppInfo() domain.AppInfo {
	return domain.AppInfo{
		Version:   Version,
		Commit:    Commit,
		BuildDate: BuildDate,
		RepoURL:   "https://github.com/Hero2633/TokenPulse",
	}
}

func (s *Service) GetDashboardStats(rangeKey string, agent string) domain.DashboardStats {
	return s.store.GetDashboardStats(rangeKey, agent)
}

func (s *Service) QueryRequests(q domain.RequestQuery) domain.RequestListResult {
	return s.store.QueryRequests(q)
}

func (s *Service) GetSessions(rangeKey string) []domain.SessionSummary {
	return s.store.GetSessions(rangeKey)
}

func (s *Service) GetRequestByID(id string) *domain.RequestRecord {
	return s.store.GetRequestByID(id)
}

func (s *Service) GetConfig() domain.AppConfig {
	cfg := s.store.GetConfig()
	cfg.AutoStart = autostart.IsEnabled()
	return cfg
}

func (s *Service) SaveConfig(cfg domain.AppConfig) error {
	if err := autostart.SetEnabled(cfg.AutoStart); err != nil {
		cfg.AutoStart = autostart.IsEnabled()
	}
	if err := s.store.UpdateConfig(cfg); err != nil {
		return err
	}
	s.applyOtelConfig(cfg)
	if s.watcher != nil {
		s.watcher.RefreshWatchDirs()
	}
	if s.ctx != nil {
		runtime.EventsEmit(s.ctx, "tokenpulse:updated")
	}
	return nil
}

func (s *Service) applyOtelConfig(cfg domain.AppConfig) {
	port := cfg.OtelPort
	if port < 1024 || port > 65535 {
		port = config.DefaultOtelPort
	}
	if s.otelReceiver != nil {
		if cfg.OtelEnabled {
			_ = s.otelReceiver.Start(port)
		} else {
			s.otelReceiver.Stop()
		}
	}
	synced := otel.SyncAllAgentConfigs(cfg)
	s.otelMu.Lock()
	s.otelAgents = synced
	s.otelMu.Unlock()
}

// GetOtelStatus 返回本地 OTLP/HTTP 接收器运行状态及 Codex / Claude 自动配置状态。
func (s *Service) GetOtelStatus() domain.OtelStatus {
	cfg := s.store.GetConfig()
	port := cfg.OtelPort
	if port < 1024 || port > 65535 {
		port = config.DefaultOtelPort
	}

	var running bool
	var lastErr string
	if s.otelReceiver != nil {
		var runPort int
		running, runPort, lastErr = s.otelReceiver.RuntimeState()
		if runPort > 0 {
			port = runPort
		}
	}

	var total, codexCnt, claudeCnt int
	var codexLast, claudeLast int64
	if s.otelStore != nil {
		total, codexCnt, codexLast, claudeCnt, claudeLast = s.otelStore.Stats()
	}

	s.otelMu.RLock()
	agents := make([]domain.OtelAgentSyncState, len(s.otelAgents))
	copy(agents, s.otelAgents)
	s.otelMu.RUnlock()

	for i := range agents {
		switch agents[i].Agent {
		case "Codex":
			agents[i].EventCount = codexCnt
			agents[i].LastEventAt = codexLast
		case "Claude Code":
			agents[i].EventCount = claudeCnt
			agents[i].LastEventAt = claudeLast
		}
	}

	return domain.OtelStatus{
		Enabled:      cfg.OtelEnabled,
		Running:      running,
		Endpoint:     fmt.Sprintf("http://127.0.0.1:%d", port),
		Port:         port,
		TotalSamples: total,
		LastError:    lastErr,
		Agents:       agents,
	}
}

// SetOtelConfig 切换本地 OTel 接收器开关或端口，并立即自动同步至 Codex / Claude 配置文件。
func (s *Service) SetOtelConfig(enabled bool, port int) (domain.OtelStatus, error) {
	if port < 1024 || port > 65535 {
		port = config.DefaultOtelPort
	}
	cfg := s.store.GetConfig()
	cfg.OtelEnabled = enabled
	cfg.OtelPort = port
	if err := s.store.UpdateConfig(cfg); err != nil {
		return s.GetOtelStatus(), err
	}
	s.applyOtelConfig(cfg)
	if s.ctx != nil {
		runtime.EventsEmit(s.ctx, "tokenpulse:updated")
	}
	return s.GetOtelStatus(), nil
}

// ResyncOtelAgentConfigs 重新检测并同步 Codex / Claude 本地 OTel 配置。
func (s *Service) ResyncOtelAgentConfigs() domain.OtelStatus {
	s.applyOtelConfig(s.store.GetConfig())
	if s.ctx != nil {
		runtime.EventsEmit(s.ctx, "tokenpulse:updated")
	}
	return s.GetOtelStatus()
}

func (s *Service) SetAutoStart(enabled bool) (bool, error) {
	if err := autostart.SetEnabled(enabled); err != nil {
		return autostart.IsEnabled(), err
	}
	cfg := s.store.GetConfig()
	cfg.AutoStart = enabled
	if err := s.store.UpdateConfig(cfg); err != nil {
		return enabled, err
	}
	return enabled, nil
}

func (s *Service) SetCloseToTray(enabled bool) (bool, error) {
	cfg := s.store.GetConfig()
	cfg.CloseToTray = enabled
	if err := s.store.UpdateConfig(cfg); err != nil {
		return cfg.CloseToTray, err
	}
	return enabled, nil
}

func (s *Service) ResetDefaultPricing() (domain.AppConfig, error) {
	cfg := s.store.GetConfig()
	cfg.PricingRules = pricing.DefaultRules()
	cfg.PricingVersion = pricing.CurrentPricingVersion
	err := s.SaveConfig(cfg)
	return cfg, err
}

func (s *Service) ToggleWatch(enabled bool) (bool, error) {
	if err := s.store.SetWatchActive(enabled); err != nil {
		return s.store.IsWatchActive(), err
	}
	if enabled {
		_, _ = s.store.ScanAll(false)
		if s.watcher != nil {
			s.watcher.RefreshWatchDirs()
		}
	}
	if s.ctx != nil {
		runtime.EventsEmit(s.ctx, "tokenpulse:updated")
	}
	return enabled, nil
}

func (s *Service) ForceRefresh() error {
	_, err := s.store.ScanAll(false)
	if err == nil && s.ctx != nil {
		runtime.EventsEmit(s.ctx, "tokenpulse:updated")
	}
	return err
}

func (s *Service) SelectBrainDirectory() (string, error) {
	return s.SelectDirectory("antigravity")
}

// SelectDirectory 打开系统目录选择器供用户自定义任意数据源目录。
func (s *Service) SelectDirectory(kind string) (string, error) {
	if s.ctx == nil {
		return "", nil
	}
	cfg := s.store.GetConfig()
	var current, title string
	switch kind {
	case "codex":
		current = cfg.CodexHomeDir
		title = "选择 Codex 目录（默认 $CODEX_HOME 或 ~/.codex）"
	case "claude":
		current = cfg.ClaudeProjectsDir
		title = "选择 Claude Code projects 目录（默认 $CLAUDE_CONFIG_DIR/projects 或 ~/.claude/projects）"
	default:
		current = cfg.AntigravityBrainDir
		title = "选择 Antigravity brain 会话日志目录"
	}
	if _, err := os.Stat(current); err != nil {
		current, _ = os.UserHomeDir()
	}
	return runtime.OpenDirectoryDialog(s.ctx, runtime.OpenDialogOptions{
		Title:            title,
		DefaultDirectory: current,
	})
}

func (s *Service) WindowToggleAlwaysOnTop() bool {
	s.mu.Lock()
	s.alwaysOnTop = !s.alwaysOnTop
	next := s.alwaysOnTop
	s.mu.Unlock()
	if s.ctx != nil {
		runtime.WindowSetAlwaysOnTop(s.ctx, next)
	}
	return next
}

func (s *Service) WindowMinimize() {
	if s.ctx != nil {
		runtime.WindowMinimise(s.ctx)
	}
}

func (s *Service) WindowToggleMaximize() {
	if s.ctx != nil {
		runtime.WindowToggleMaximise(s.ctx)
	}
}

func (s *Service) WindowClose() {
	if s.ctx == nil {
		return
	}
	if s.store.GetConfig().CloseToTray {
		runtime.WindowHide(s.ctx)
		return
	}
	s.QuitApp()
}
