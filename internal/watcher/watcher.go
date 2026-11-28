package watcher

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"

	"TokenPulse/internal/provider/antigravity"
	"TokenPulse/internal/store"
)

// Watcher 结合 fsnotify 与轻量轮询兜底，同时监听 Antigravity、Codex、Claude Code 三个日志根目录。
type Watcher struct {
	store    *store.Store
	onChange func()

	mu          sync.Mutex
	fsw         *fsnotify.Watcher
	watchedDirs map[string]struct{}
	cancel      context.CancelFunc
}

func New(st *store.Store, onChange func()) *Watcher {
	return &Watcher{
		store:       st,
		onChange:    onChange,
		watchedDirs: make(map[string]struct{}),
	}
}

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

	// 1. Antigravity
	if cfg.AntigravityBrainDir != "" {
		w.addDir(fsw, cfg.AntigravityBrainDir)
		if annDir := antigravity.AnnotationsDir(cfg.AntigravityBrainDir); annDir != "" {
			w.addDir(fsw, annDir)
		}
		if files, err := antigravity.DiscoverTranscripts(cfg.AntigravityBrainDir); err == nil {
			for _, fp := range files {
				w.addDir(fsw, filepath.Dir(fp))
			}
		}
	}

	// 2. Codex (监听根目录捕获 session_index.jsonl，递归监听 sessions/ 与 archived_sessions/)
	if cfg.CodexHomeDir != "" {
		w.addDir(fsw, cfg.CodexHomeDir)
		for _, sub := range []string{"sessions", "archived_sessions"} {
			w.walkAndWatchDirs(fsw, filepath.Join(cfg.CodexHomeDir, sub), 4)
		}
	}

	// 3. Claude Code (递归监听 projects/ 下项目与子代理目录)
	if cfg.ClaudeProjectsDir != "" {
		w.walkAndWatchDirs(fsw, cfg.ClaudeProjectsDir, 3)
	}
}

func (w *Watcher) walkAndWatchDirs(fsw *fsnotify.Watcher, root string, maxDepth int) {
	if _, err := os.Stat(root); err != nil {
		return
	}
	baseDepth := len(filepath.SplitList(root))
	_ = baseDepth
	_ = filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err != nil || !d.IsDir() {
			return nil
		}
		rel, relErr := filepath.Rel(root, path)
		if relErr == nil && rel != "." {
			depth := len(stringsSplitPath(rel))
			if depth > maxDepth {
				return filepath.SkipDir
			}
		}
		w.addDir(fsw, path)
		return nil
	})
}

func stringsSplitPath(rel string) []string {
	var parts []string
	for _, p := range filepath.SplitList(rel) {
		_ = p
	}
	for rel != "." && rel != "" {
		parts = append(parts, filepath.Base(rel))
		parent := filepath.Dir(rel)
		if parent == rel {
			break
		}
		rel = parent
	}
	return parts
}

func (w *Watcher) addDir(fsw *fsnotify.Watcher, dir string) {
	if _, err := os.Stat(dir); err != nil {
		return
	}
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
	fallbackTicker := time.NewTicker(1200 * time.Millisecond)
	defer fallbackTicker.Stop()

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
		case <-debounceCh:
			debounceCh = nil
			triggerScan()
		case <-fallbackTicker.C:
			triggerScan()
		}
	}
}
