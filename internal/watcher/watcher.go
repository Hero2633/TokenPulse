package watcher

import (
	"context"
	"path/filepath"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"

	"TokenPulse/internal/parser"
	"TokenPulse/internal/store"
)

// Watcher 结合 fsnotify 文件系统监听与低频轮询兜底，实时捕获 Antigravity 会话日志变更。
type Watcher struct {
	store    *store.Store
	onChange func()

	mu          sync.Mutex
	fsw         *fsnotify.Watcher
	watchedDirs map[string]struct{}
	cancel      context.CancelFunc
}

// New 创建 Watcher 实例。
func New(st *store.Store, onChange func()) *Watcher {
	return &Watcher{
		store:       st,
		onChange:    onChange,
		watchedDirs: make(map[string]struct{}),
	}
}

// Start 启动后台只读监听循环（可安全随 ctx 退出）。
func (w *Watcher) Start(parentCtx context.Context) error {
	ctx, cancel := context.WithCancel(parentCtx)
	w.mu.Lock()
	w.cancel = cancel
	w.mu.Unlock()

	fsw, err := fsnotify.NewWatcher()
	if err == nil {
		w.mu.Lock()
		w.fsw = fsw
		w.mu.Unlock()
		w.syncWatchDirs()
	}

	go w.loop(ctx)
	return nil
}

// Stop 优雅停止后台监听。
func (w *Watcher) Stop() {
	w.mu.Lock()
	if w.cancel != nil {
		w.cancel()
	}
	if w.fsw != nil {
		_ = w.fsw.Close()
		w.fsw = nil
	}
	w.mu.Unlock()
}

// RefreshWatchDirs 在用户修改监听目录后重新注册 fsnotify 监听路径。
func (w *Watcher) RefreshWatchDirs() {
	w.syncWatchDirs()
}

func (w *Watcher) syncWatchDirs() {
	w.mu.Lock()
	fsw := w.fsw
	w.mu.Unlock()
	if fsw == nil {
		return
	}

	cfg := w.store.GetConfig()
	if cfg.AntigravityBrainDir == "" {
		return
	}

	w.addDir(fsw, cfg.AntigravityBrainDir)
	if annDir := parser.AntigravityAnnotationsDir(cfg.AntigravityBrainDir); annDir != "" {
		w.addDir(fsw, annDir)
	}

	files, err := parser.DiscoverAntigravityTranscripts(cfg.AntigravityBrainDir)
	if err != nil {
		return
	}
	for _, filePath := range files {
		w.addDir(fsw, filepath.Dir(filePath))
	}
}

func (w *Watcher) addDir(fsw *fsnotify.Watcher, dir string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, ok := w.watchedDirs[dir]; ok {
		return
	}
	if err := fsw.Add(dir); err == nil {
		w.watchedDirs[dir] = struct{}{}
	}
}

func (w *Watcher) loop(ctx context.Context) {
	// 1.2 秒轻量兜底轮询（仅 os.Stat 检查 Size/ModTime），确保 Windows 嵌套目录写入也能秒级自动刷新。
	fallbackTicker := time.NewTicker(1200 * time.Millisecond)
	defer fallbackTicker.Stop()

	// 防抖定时器，避免单次批量写入触发高频重复刷新。
	var debounceTimer *time.Timer
	var debounceCh <-chan time.Time

	triggerScan := func() {
		if !w.store.IsWatchActive() {
			return
		}
		w.syncWatchDirs()
		changed, err := w.store.ScanAll(true)
		if err == nil && changed && w.onChange != nil {
			w.onChange()
		}
	}

	w.mu.Lock()
	fsw := w.fsw
	w.mu.Unlock()

	var eventsCh <-chan fsnotify.Event
	var errsCh <-chan error
	if fsw != nil {
		eventsCh = fsw.Events
		errsCh = fsw.Errors
	}

	for {
		select {
		case <-ctx.Done():
			if debounceTimer != nil {
				debounceTimer.Stop()
			}
			return

		case <-eventsCh:
			if !w.store.IsWatchActive() {
				continue
			}
			if debounceTimer != nil {
				debounceTimer.Stop()
			}
			debounceTimer = time.NewTimer(150 * time.Millisecond)
			debounceCh = debounceTimer.C

		case <-errsCh:
			// 忽略瞬时文件系统监听告警，由兜底轮询继续保障可用性

		case <-debounceCh:
			debounceCh = nil
			triggerScan()

		case <-fallbackTicker.C:
			triggerScan()
		}
	}
}
