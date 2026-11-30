package store

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"TokenPulse/internal/config"
	"TokenPulse/internal/domain"
	"TokenPulse/internal/otel"
	"TokenPulse/internal/pricing"
	"TokenPulse/internal/provider/antigravity"
	"TokenPulse/internal/provider/claude"
	"TokenPulse/internal/provider/codex"
)

// Store 维护 Antigravity / Codex / Claude Code 三端只读日志索引与多维度统计聚合。
type Store struct {
	mu           sync.RWMutex
	startedAt    time.Time
	cfg          domain.AppConfig
	watchActive  bool
	lastSyncAt   time.Time
	fileModTimes map[string]time.Time
	fileSizes    map[string]int64

	// Antigravity 状态（含子代理归并）
	agRecs       map[string][]domain.RequestRecord // origSessionID -> records
	agTitles     map[string]string
	agParentOf   map[string]string
	agObserved   map[string]map[int]time.Time
	agFileCount  int
	agLastSyncAt time.Time

	// Codex 状态（含子代理归并）
	codexRecs       map[string][]domain.RequestRecord // filePath -> records
	codexTitles     map[string]string                 // sessionID -> thread_name / 兜底标题
	codexParentOf   map[string]string                 // subagentID -> parentThreadID
	codexFileCount  int
	codexLastSyncAt time.Time

	// Claude Code 状态
	claudeRecs       map[string][]domain.RequestRecord // filePath -> records
	claudeTitles     map[string]string                 // rootSessionID -> title
	claudeFileCount  int
	claudeLastSyncAt time.Time

	// 本地 OTel 精确性能侧车
	otelSidecar *otel.SidecarStore
}

// SetOtelSidecar 注入本地 OTel 性能侧车存储，用于聚合阶段无副作用地融合精确 TTFT / 耗时 / 速度。
func (s *Store) SetOtelSidecar(sc *otel.SidecarStore) {
	s.mu.Lock()
	s.otelSidecar = sc
	s.mu.Unlock()
}

// New 创建并初始化多数据源 Store。
func New(cfg domain.AppConfig) *Store {
	return &Store{
		startedAt:     time.Now(),
		cfg:           cfg,
		watchActive:   cfg.WatchEnabled,
		fileModTimes:  make(map[string]time.Time),
		fileSizes:     make(map[string]int64),
		agRecs:        make(map[string][]domain.RequestRecord),
		agTitles:      make(map[string]string),
		agParentOf:    make(map[string]string),
		agObserved:    make(map[string]map[int]time.Time),
		codexRecs:     make(map[string][]domain.RequestRecord),
		codexTitles:   make(map[string]string),
		codexParentOf: make(map[string]string),
		claudeRecs:    make(map[string][]domain.RequestRecord),
		claudeTitles:  make(map[string]string),
	}
}

func (s *Store) GetConfig() domain.AppConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cfg := s.cfg
	cfg.PricingRules = append([]domain.PricingRule(nil), s.cfg.PricingRules...)
	return cfg
}

func (s *Store) UpdateConfig(cfg domain.AppConfig) error {
	if err := config.Save(cfg); err != nil {
		return err
	}
	s.mu.Lock()
	agChanged := s.cfg.AntigravityBrainDir != cfg.AntigravityBrainDir
	codexChanged := s.cfg.CodexHomeDir != cfg.CodexHomeDir
	claudeChanged := s.cfg.ClaudeProjectsDir != cfg.ClaudeProjectsDir

	s.cfg = cfg
	s.watchActive = cfg.WatchEnabled

	reprice := func(m map[string][]domain.RequestRecord) {
		for k, recs := range m {
			for i := range recs {
				c, saved := pricing.EstimateCost(
					recs[i].ActualModel,
					recs[i].InputTokens,
					recs[i].OutputTokens,
					recs[i].CacheRead,
					recs[i].CacheWrite,
					cfg.PricingRules,
				)
				recs[i].CostUSD = c
				recs[i].SavedCostUSD = saved
			}
			m[k] = recs
		}
	}
	reprice(s.agRecs)
	reprice(s.codexRecs)
	reprice(s.claudeRecs)

	if agChanged {
		s.clearFileCachePrefixLocked(s.agRecs)
		s.agRecs = make(map[string][]domain.RequestRecord)
		s.agTitles = make(map[string]string)
		s.agParentOf = make(map[string]string)
	}
	if codexChanged {
		s.clearFileCacheKeysLocked(s.codexRecs)
		s.codexRecs = make(map[string][]domain.RequestRecord)
		s.codexTitles = make(map[string]string)
		s.codexParentOf = make(map[string]string)
	}
	if claudeChanged {
		s.clearFileCacheKeysLocked(s.claudeRecs)
		s.claudeRecs = make(map[string][]domain.RequestRecord)
		s.claudeTitles = make(map[string]string)
	}
	s.mu.Unlock()

	if agChanged || codexChanged || claudeChanged {
		_, _ = s.ScanAll(false)
	}
	return nil
}

func (s *Store) clearFileCachePrefixLocked(_ map[string][]domain.RequestRecord) {
	// 重置所有文件缓存以允许完整重扫
	s.fileModTimes = make(map[string]time.Time)
	s.fileSizes = make(map[string]int64)
}

func (s *Store) clearFileCacheKeysLocked(m map[string][]domain.RequestRecord) {
	for fp := range m {
		delete(s.fileModTimes, fp)
		delete(s.fileSizes, fp)
	}
}

func (s *Store) SetWatchActive(active bool) error {
	s.mu.Lock()
	s.watchActive = active
	s.cfg.WatchEnabled = active
	cfg := s.cfg
	s.mu.Unlock()
	return config.Save(cfg)
}

func (s *Store) IsWatchActive() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.watchActive
}

// ScanAll 依次增量扫描 Antigravity、Codex 与 Claude Code 本地日志目录。
func (s *Store) ScanAll(isLive bool) (bool, error) {
	s.mu.RLock()
	cfg := s.cfg
	rules := append([]domain.PricingRule(nil), s.cfg.PricingRules...)
	s.mu.RUnlock()

	now := time.Now()
	changed := false

	if agChanged, _ := s.scanAntigravity(cfg.AntigravityBrainDir, rules, isLive, now); agChanged {
		changed = true
	}
	if codexChanged, _ := s.scanCodex(cfg.CodexHomeDir, rules, now); codexChanged {
		changed = true
	}
	if claudeChanged, _ := s.scanClaude(cfg.ClaudeProjectsDir, rules, now); claudeChanged {
		changed = true
	}

	s.mu.Lock()
	s.lastSyncAt = now
	s.mu.Unlock()

	return changed, nil
}

func (s *Store) scanAntigravity(brainDir string, rules []domain.PricingRule, isLive bool, now time.Time) (bool, error) {
	files, err := antigravity.DiscoverTranscripts(brainDir)
	if err != nil {
		return false, err
	}
	changed := false

	for sessionID, path := range files {
		title := antigravity.ReadSessionTitle(brainDir, sessionID)
		info, statErr := os.Stat(path)
		if statErr != nil {
			continue
		}

		s.mu.RLock()
		prevSize, seenSize := s.fileSizes[path]
		prevMod, seenMod := s.fileModTimes[path]
		prevTitle := s.agTitles[sessionID]
		existingSteps := make(map[int]bool)
		for _, r := range s.agRecs[sessionID] {
			existingSteps[r.StepIndex] = true
		}
		obsCopy := make(map[int]time.Time)
		for k, v := range s.agObserved[sessionID] {
			obsCopy[k] = v
		}
		s.mu.RUnlock()

		if title != "" && title != prevTitle {
			s.mu.Lock()
			s.agTitles[sessionID] = title
			s.mu.Unlock()
			changed = true
		}

		if seenSize && seenMod && prevSize == info.Size() && prevMod.Equal(info.ModTime()) {
			continue
		}

		spawned := antigravity.ExtractSpawnedSubagents(brainDir, path, sessionID, files)
		if len(spawned) > 0 {
			s.mu.Lock()
			for _, childID := range spawned {
				s.agParentOf[childID] = sessionID
			}
			s.mu.Unlock()
		}

		recs, parseErr := antigravity.ParseTranscript(path, sessionID, rules, obsCopy)
		if parseErr != nil {
			continue
		}

		if isLive {
			newObsAdded := false
			for _, r := range recs {
				if !existingSteps[r.StepIndex] {
					if _, already := obsCopy[r.StepIndex]; !already {
						obsCopy[r.StepIndex] = now
						newObsAdded = true
					}
				}
			}
			if newObsAdded {
				recs, parseErr = antigravity.ParseTranscript(path, sessionID, rules, obsCopy)
				if parseErr != nil {
					continue
				}
			}
		}

		s.mu.Lock()
		s.fileSizes[path] = info.Size()
		s.fileModTimes[path] = info.ModTime()
		if title != "" {
			s.agTitles[sessionID] = title
		}
		s.agRecs[sessionID] = recs
		if len(obsCopy) > 0 {
			s.agObserved[sessionID] = obsCopy
		}
		s.mu.Unlock()
		changed = true
	}

	s.mu.Lock()
	s.agFileCount = len(files)
	s.agLastSyncAt = now
	s.mu.Unlock()
	return changed, nil
}

func (s *Store) scanCodex(codexHome string, rules []domain.PricingRule, now time.Time) (bool, error) {
	files, err := codex.DiscoverRollouts(codexHome)
	if err != nil {
		return false, err
	}
	titles := codex.LoadSessionTitles(codexHome)
	changed := false

	alive := make(map[string]struct{}, len(files))
	for _, fp := range files {
		alive[fp] = struct{}{}
	}
	// 清理已从磁盘删除或被压缩替换的旧路径缓存（防 .jsonl -> .jsonl.zst 双重统计）
	s.mu.Lock()
	for fp := range s.codexRecs {
		if _, ok := alive[fp]; !ok {
			delete(s.codexRecs, fp)
			delete(s.fileSizes, fp)
			delete(s.fileModTimes, fp)
			changed = true
		}
	}
	s.mu.Unlock()

	// 检测 session_index.jsonl 是否有标题更新
	idxPath := filepath.Join(codexHome, "session_index.jsonl")
	if info, statErr := os.Stat(idxPath); statErr == nil {
		s.mu.RLock()
		prevSize, seenSize := s.fileSizes[idxPath]
		prevMod, seenMod := s.fileModTimes[idxPath]
		s.mu.RUnlock()
		if !seenSize || !seenMod || prevSize != info.Size() || !prevMod.Equal(info.ModTime()) {
			s.mu.Lock()
			s.fileSizes[idxPath] = info.Size()
			s.fileModTimes[idxPath] = info.ModTime()
			for k, v := range titles {
				s.codexTitles[k] = v
			}
			for fp, recs := range s.codexRecs {
				for i := range recs {
					if t := titles[recs[i].SessionID]; t != "" {
						recs[i].SessionTitle = t
					}
				}
				s.codexRecs[fp] = recs
			}
			s.mu.Unlock()
			changed = true
		}
	}

	for _, path := range files {
		info, statErr := os.Stat(path)
		if statErr != nil {
			continue
		}
		s.mu.RLock()
		prevSize, seenSize := s.fileSizes[path]
		prevMod, seenMod := s.fileModTimes[path]
		s.mu.RUnlock()

		if seenSize && seenMod && prevSize == info.Size() && prevMod.Equal(info.ModTime()) {
			continue
		}

		res, parseErr := codex.ParseRollout(path, rules, titles)
		if parseErr != nil {
			continue
		}

		s.mu.Lock()
		s.fileSizes[path] = info.Size()
		s.fileModTimes[path] = info.ModTime()
		if res.ParentSessionID != "" && res.SessionID != "" {
			s.codexParentOf[res.SessionID] = res.ParentSessionID
		}
		if res.SessionTitle != "" && res.SessionID != "" && s.codexTitles[res.SessionID] == "" {
			s.codexTitles[res.SessionID] = res.SessionTitle
		}
		s.codexRecs[path] = res.Records
		s.mu.Unlock()
		changed = true
	}

	s.mu.Lock()
	s.codexFileCount = len(files)
	s.codexLastSyncAt = now
	s.mu.Unlock()
	return changed, nil
}

func (s *Store) scanClaude(projectsDir string, rules []domain.PricingRule, now time.Time) (bool, error) {
	files, err := claude.DiscoverTranscripts(projectsDir)
	if err != nil {
		return false, err
	}
	changed := false

	alive := make(map[string]struct{}, len(files))
	for _, tf := range files {
		alive[tf.Path] = struct{}{}
	}
	s.mu.Lock()
	for fp := range s.claudeRecs {
		if _, ok := alive[fp]; !ok {
			delete(s.claudeRecs, fp)
			delete(s.fileSizes, fp)
			delete(s.fileModTimes, fp)
			changed = true
		}
	}
	s.mu.Unlock()

	for _, tf := range files {
		info, statErr := os.Stat(tf.Path)
		if statErr != nil {
			continue
		}
		s.mu.RLock()
		prevSize, seenSize := s.fileSizes[tf.Path]
		prevMod, seenMod := s.fileModTimes[tf.Path]
		s.mu.RUnlock()

		if seenSize && seenMod && prevSize == info.Size() && prevMod.Equal(info.ModTime()) {
			continue
		}

		rootID, title, recs, parseErr := claude.ParseTranscript(tf, rules)
		if parseErr != nil {
			continue
		}

		s.mu.Lock()
		s.fileSizes[tf.Path] = info.Size()
		s.fileModTimes[tf.Path] = info.ModTime()
		if !tf.IsSubagent && title != "" && rootID != "" {
			s.claudeTitles[rootID] = title
		}
		s.claudeRecs[tf.Path] = recs
		s.mu.Unlock()
		changed = true
	}

	s.mu.Lock()
	s.claudeFileCount = len(files)
	s.claudeLastSyncAt = now
	s.mu.Unlock()
	return changed, nil
}

// collectAllRecordsLocked 汇总 Antigravity（含子代理归并）、Codex 与 Claude Code 全部记录并按时间降序排列。
func (s *Store) collectAllRecordsLocked() []domain.RequestRecord {
	var all []domain.RequestRecord

	for origSID, recs := range s.agRecs {
		rootSID := antigravity.ResolveRootSession(origSID, s.agParentOf)
		rootTitle := s.agTitles[rootSID]
		isSub := rootSID != origSID
		for _, r := range recs {
			r.SessionID = rootSID
			r.SessionTitle = rootTitle
			if isSub {
				r.SubagentSessionID = origSID
			} else {
				r.SubagentSessionID = ""
			}
			all = append(all, r)
		}
	}

	for _, recs := range s.codexRecs {
		for _, r := range recs {
			origSID := r.SessionID
			rootSID := antigravity.ResolveRootSession(origSID, s.codexParentOf)
			if rootSID != origSID {
				r.SubagentSessionID = origSID
				r.SessionID = rootSID
			}
			if t := s.codexTitles[rootSID]; t != "" {
				r.SessionTitle = t
			}
			all = append(all, r)
		}
	}

	for _, recs := range s.claudeRecs {
		for _, r := range recs {
			if t := s.claudeTitles[r.SessionID]; t != "" {
				r.SessionTitle = t
			}
			all = append(all, r)
		}
	}

	if s.otelSidecar != nil {
		s.otelSidecar.EnrichRecords(all)
	}

	sort.Slice(all, func(i, j int) bool {
		if all[i].Timestamp != all[j].Timestamp {
			return all[i].Timestamp > all[j].Timestamp
		}
		return all[i].StepIndex > all[j].StepIndex
	})
	return all
}

func (s *Store) GetDashboardStats(rangeKey string, agent string) domain.DashboardStats {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	inRangeAll := filterByRange(allRecs, rangeKey)

	stats := domain.DashboardStats{
		RangeKey:         normalizeRangeKey(rangeKey),
		AllRequestsCount: len(allRecs),
		WatchActive:      s.watchActive,
		UptimeSeconds:    int64(time.Since(s.startedAt).Seconds()),
		DailyBudgetUSD:   s.cfg.DailyBudgetUSD,
		LastUpdatedUnix:  s.lastSyncAt.UnixMilli(),
	}

	// 先基于当前时间范围内全部 Agent 数据构建完整 Agent 分布（供顶部切换栏与分布卡展示）
	var inRangeTotalTokens int64
	agentMap := make(map[string]*domain.AgentBreakdown)
	agentSessions := make(map[string]map[string]struct{})
	for _, r := range inRangeAll {
		agKey := r.Agent
		if agKey == "" {
			agKey = "Unknown"
		}
		ab, ok := agentMap[agKey]
		if !ok {
			ab = &domain.AgentBreakdown{Agent: agKey}
			agentMap[agKey] = ab
			agentSessions[agKey] = make(map[string]struct{})
		}
		recTotal := r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
		ab.Requests++
		ab.TotalTokens += recTotal
		ab.CostUSD += r.CostUSD
		agentSessions[agKey][r.SessionID] = struct{}{}
		inRangeTotalTokens += recTotal
	}
	for agKey, ab := range agentMap {
		ab.Sessions = len(agentSessions[agKey])
		if inRangeTotalTokens > 0 {
			ab.SharePercent = float64(ab.TotalTokens) / float64(inRangeTotalTokens) * 100.0
		}
		stats.AgentDistributions = append(stats.AgentDistributions, *ab)
	}
	sort.Slice(stats.AgentDistributions, func(i, j int) bool {
		return stats.AgentDistributions[i].TotalTokens > stats.AgentDistributions[j].TotalTokens
	})

	selected := strings.TrimSpace(agent)
	filtered := inRangeAll
	rollingBase := allRecs
	if selected != "" {
		canonical := selected
		for _, r := range allRecs {
			if strings.EqualFold(r.Agent, selected) {
				canonical = r.Agent
				break
			}
		}
		stats.SelectedAgent = canonical

		filtered = make([]domain.RequestRecord, 0, len(inRangeAll))
		for _, r := range inRangeAll {
			if strings.EqualFold(r.Agent, selected) {
				filtered = append(filtered, r)
			}
		}
		rollingBase = make([]domain.RequestRecord, 0, len(allRecs))
		for _, r := range allRecs {
			if strings.EqualFold(r.Agent, selected) {
				rollingBase = append(rollingBase, r)
			}
		}
	}

	sessionSet := make(map[string]struct{})
	modelMap := make(map[string]*domain.ModelBreakdown)
	modelAgents := make(map[string]map[string]struct{})
	recentModelsSeen := make(map[string]struct{})
	var speedSum float64
	var speedCount int
	var durations []float64
	var durationSum float64

	for _, r := range filtered {
		stats.TotalRequests++
		sessionSet[r.Agent+":"+r.SessionID] = struct{}{}
		stats.TotalInputTokens += r.InputTokens
		stats.TotalOutputTokens += r.OutputTokens
		stats.TotalCacheWrite += r.CacheWrite
		stats.TotalCacheRead += r.CacheRead
		stats.TotalCostUSD += r.CostUSD
		stats.TotalSavedCostUSD += r.SavedCostUSD

		if r.InputTokens > stats.PeakInputTokens {
			stats.PeakInputTokens = r.InputTokens
		}
		if r.OutputTokens > stats.PeakOutputTokens {
			stats.PeakOutputTokens = r.OutputTokens
		}
		if ctxSize := r.InputTokens + r.CacheRead; ctxSize > stats.PeakContextTokens {
			stats.PeakContextTokens = ctxSize
		}
		if r.TokensPerSec != nil && *r.TokensPerSec > 0 {
			speedSum += *r.TokensPerSec
			speedCount++
		}
		if r.DurationSeconds != nil && *r.DurationSeconds > 0 {
			durations = append(durations, *r.DurationSeconds)
			durationSum += *r.DurationSeconds
		}

		mKey := r.SentModel
		if mKey == "" {
			mKey = r.ActualModel
		}
		if mKey == "" {
			mKey = "unknown"
		}
		mb, ok := modelMap[mKey]
		if !ok {
			mb = &domain.ModelBreakdown{Model: mKey}
			modelMap[mKey] = mb
			modelAgents[mKey] = make(map[string]struct{})
		}
		recTotal := r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
		mb.Requests++
		mb.InputTokens += r.InputTokens
		mb.OutputTokens += r.OutputTokens
		mb.CacheRead += r.CacheRead
		mb.CacheWrite += r.CacheWrite
		mb.TotalTokens += recTotal
		mb.CostUSD += r.CostUSD
		mb.SavedCostUSD += r.SavedCostUSD
		if r.Agent != "" {
			modelAgents[mKey][r.Agent] = struct{}{}
		}

		if _, seen := recentModelsSeen[r.ActualModel]; !seen && r.ActualModel != "" {
			recentModelsSeen[r.ActualModel] = struct{}{}
			stats.RecentModels = append(stats.RecentModels, r.ActualModel)
		}
	}

	stats.ActiveSessions = len(sessionSet)
	stats.TotalTokens = stats.TotalInputTokens + stats.TotalOutputTokens + stats.TotalCacheRead + stats.TotalCacheWrite
	if totalIn := stats.TotalInputTokens + stats.TotalCacheRead + stats.TotalCacheWrite; totalIn > 0 {
		stats.AvgCacheHitRate = float64(stats.TotalCacheRead) / float64(totalIn) * 100.0
	}
	if speedCount > 0 {
		stats.AvgSpeedTokensPerS = speedSum / float64(speedCount)
	}
	if len(durations) > 0 {
		stats.AvgDurationSeconds = durationSum / float64(len(durations))
		if len(durations) >= 5 {
			sort.Float64s(durations)
			rank := int(0.95*float64(len(durations)) + 0.999999)
			if rank < 1 {
				rank = 1
			}
			if rank > len(durations) {
				rank = len(durations)
			}
			stats.P95DurationSeconds = durations[rank-1]
		}
	}

	for mKey, mb := range modelMap {
		if totalIn := mb.InputTokens + mb.CacheRead + mb.CacheWrite; totalIn > 0 {
			mb.CacheHitRate = float64(mb.CacheRead) / float64(totalIn) * 100.0
		}
		if stats.TotalTokens > 0 {
			mb.SharePercent = float64(mb.TotalTokens) / float64(stats.TotalTokens) * 100.0
		}
		if stats.TotalCostUSD > 0 {
			mb.CostSharePercent = mb.CostUSD / stats.TotalCostUSD * 100.0
		}
		if stats.TotalRequests > 0 {
			mb.RequestSharePercent = float64(mb.Requests) / float64(stats.TotalRequests) * 100.0
		}
		agSet := modelAgents[mKey]
		agents := make([]string, 0, len(agSet))
		for ag := range agSet {
			agents = append(agents, ag)
		}
		sort.Strings(agents)
		mb.Agents = agents
		stats.ModelDistributions = append(stats.ModelDistributions, *mb)
	}
	sort.Slice(stats.ModelDistributions, func(i, j int) bool {
		if stats.ModelDistributions[i].CostUSD != stats.ModelDistributions[j].CostUSD {
			return stats.ModelDistributions[i].CostUSD > stats.ModelDistributions[j].CostUSD
		}
		return stats.ModelDistributions[i].TotalTokens > stats.ModelDistributions[j].TotalTokens
	})

	stats.TimeSeries = buildTimeSeries(filtered, stats.RangeKey)
	stats.Rolling5h = buildRollingWindow(rollingBase, 5)
	stats.TopSessions = s.buildTopSessionsLocked(filtered, 8)
	stats.InputSparkline, stats.OutputSparkline = buildSparklines(filtered)

	recentCount := len(filtered)
	if recentCount > 6 {
		recentCount = 6
	}
	if recentCount > 0 {
		stats.RecentRequests = append([]domain.RequestRecord(nil), filtered[:recentCount]...)
	} else {
		stats.RecentRequests = []domain.RequestRecord{}
	}

	stats.DataSources = s.buildDataSourceStatusesLocked(allRecs)
	return stats
}

func (s *Store) QueryRequests(q domain.RequestQuery) domain.RequestListResult {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	agentSet := make(map[string]struct{})
	modelSet := make(map[string]struct{})
	for _, r := range allRecs {
		if r.Agent != "" {
			agentSet[r.Agent] = struct{}{}
		}
		if r.ActualModel != "" {
			modelSet[r.ActualModel] = struct{}{}
		}
	}

	inRange := filterByRange(allRecs, q.RangeKey)
	searchLower := strings.ToLower(strings.TrimSpace(q.Search))

	var matched []domain.RequestRecord
	for _, r := range inRange {
		if q.Agent != "" && !strings.EqualFold(r.Agent, q.Agent) {
			continue
		}
		if q.Model != "" && !strings.EqualFold(r.ActualModel, q.Model) && !strings.EqualFold(r.SentModel, q.Model) {
			continue
		}
		if searchLower != "" {
			haystack := strings.ToLower(fmt.Sprintf("%s %s %s %s %s %s",
				r.ActualModel, r.SentModel, r.SessionTitle, r.SessionID, r.Agent, strings.Join(r.ToolNames, " ")))
			if !strings.Contains(haystack, searchLower) {
				continue
			}
		}
		matched = append(matched, r)
	}

	limit := q.Limit
	if limit <= 0 || limit > 1000 {
		limit = 200
	}
	offset := q.Offset
	if offset < 0 {
		offset = 0
	}
	if offset > len(matched) {
		offset = len(matched)
	}
	end := offset + limit
	if end > len(matched) {
		end = len(matched)
	}

	agents := make([]string, 0, len(agentSet))
	for a := range agentSet {
		agents = append(agents, a)
	}
	sort.Strings(agents)

	models := make([]string, 0, len(modelSet))
	for m := range modelSet {
		models = append(models, m)
	}
	sort.Strings(models)

	return domain.RequestListResult{
		Items:        matched[offset:end],
		Total:        len(matched),
		Agents:       agents,
		Models:       models,
		LastSyncUnix: s.lastSyncAt.UnixMilli(),
	}
}

func (s *Store) GetSessions(rangeKey string) []domain.SessionSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	filtered := filterByRange(allRecs, rangeKey)

	bySession := make(map[string][]domain.RequestRecord)
	for _, r := range filtered {
		key := r.Agent + "::" + r.SessionID
		bySession[key] = append(bySession[key], r)
	}

	var result []domain.SessionSummary
	for _, recs := range bySession {
		sort.Slice(recs, func(i, j int) bool {
			if recs[i].Timestamp != recs[j].Timestamp {
				return recs[i].Timestamp < recs[j].Timestamp
			}
			return recs[i].StepIndex < recs[j].StepIndex
		})

		summary := domain.SessionSummary{
			SessionID:    recs[0].SessionID,
			SessionTitle: s.resolveTitleLocked(recs[0].Agent, recs[0].SessionID, recs[0].SessionTitle),
			Agent:        recs[0].Agent,
			StartTime:    recs[0].Timestamp,
			LastTime:     recs[len(recs)-1].Timestamp,
			RequestCount: len(recs),
		}
		modelFreq := make(map[string]int)
		subSet := make(map[string]struct{})
		steps := make([]domain.SessionStepPoint, 0, len(recs))

		for _, r := range recs {
			summary.TotalInput += r.InputTokens
			summary.TotalOutput += r.OutputTokens
			summary.TotalCacheRead += r.CacheRead
			summary.TotalCostUSD += r.CostUSD
			if r.SubagentSessionID != "" {
				subSet[r.SubagentSessionID] = struct{}{}
			}
			ctxTotal := r.InputTokens + r.CacheRead
			if ctxTotal > summary.PeakContextTokens {
				summary.PeakContextTokens = ctxTotal
			}
			modelFreq[r.ActualModel]++
			steps = append(steps, domain.SessionStepPoint{
				RecordID:          r.ID,
				StepIndex:         r.StepIndex,
				Timestamp:         r.Timestamp,
				Model:             r.ActualModel,
				InputTokens:       r.InputTokens,
				CacheRead:         r.CacheRead,
				ContextTotal:      ctxTotal,
				OutputTokens:      r.OutputTokens,
				CacheHitRate:      r.CacheHitRate,
				CostUSD:           r.CostUSD,
				SubagentSessionID: r.SubagentSessionID,
			})
		}

		maxCnt := 0
		for m, cnt := range modelFreq {
			if cnt > maxCnt {
				maxCnt = cnt
				summary.PrimaryModel = m
			}
		}
		if totalIn := summary.TotalInput + summary.TotalCacheRead; totalIn > 0 {
			summary.AvgCacheHitRate = float64(summary.TotalCacheRead) / float64(totalIn) * 100.0
		}
		summary.SubagentCount = len(subSet)
		summary.Steps = steps
		result = append(result, summary)
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].LastTime > result[j].LastTime
	})
	return result
}

func (s *Store) resolveTitleLocked(agent, sessionID, fallback string) string {
	switch agent {
	case "Antigravity":
		if t := s.agTitles[sessionID]; t != "" {
			return t
		}
	case "Codex":
		if t := s.codexTitles[sessionID]; t != "" {
			return t
		}
	case "Claude Code":
		if t := s.claudeTitles[sessionID]; t != "" {
			return t
		}
	}
	return fallback
}

func (s *Store) GetRequestByID(id string) *domain.RequestRecord {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, r := range s.collectAllRecordsLocked() {
		if r.ID == id {
			cp := r
			return &cp
		}
	}
	return nil
}

func buildTimeSeries(recs []domain.RequestRecord, rangeKey string) []domain.TimeBucket {
	now := time.Now()
	buckets := make(map[string]*domain.TimeBucket)
	var keys []string

	if rangeKey == "today" {
		endHour := now.Hour()
		startHour := 0
		if endHour >= 12 {
			startHour = endHour - 11
		}
		for h := startHour; h <= endHour; h++ {
			k := fmt.Sprintf("%02d", h)
			keys = append(keys, k)
			buckets[k] = &domain.TimeBucket{Key: k, Label: fmt.Sprintf("%02d:00", h)}
		}
		for _, r := range recs {
			t := time.UnixMilli(r.Timestamp).Local()
			k := fmt.Sprintf("%02d", t.Hour())
			b, ok := buckets[k]
			if !ok {
				b = &domain.TimeBucket{Key: k, Label: fmt.Sprintf("%02d:00", t.Hour())}
				buckets[k] = b
				keys = append(keys, k)
			}
			addRecordToBucket(b, r)
		}
		sort.Strings(keys)
	} else {
		days := 7
		if rangeKey == "30d" {
			days = 14
		}
		if rangeKey == "all" {
			daySet := make(map[string]struct{})
			for i := 6; i >= 0; i-- {
				d := now.AddDate(0, 0, -i)
				k := d.Format("2006-01-02")
				daySet[k] = struct{}{}
				buckets[k] = &domain.TimeBucket{Key: k, Label: d.Format("01-02")}
			}
			for _, r := range recs {
				d := time.UnixMilli(r.Timestamp).Local()
				k := d.Format("2006-01-02")
				b, ok := buckets[k]
				if !ok {
					b = &domain.TimeBucket{Key: k, Label: d.Format("01-02")}
					buckets[k] = b
					daySet[k] = struct{}{}
				}
				addRecordToBucket(b, r)
			}
			for k := range daySet {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			if len(keys) > 14 {
				keys = keys[len(keys)-14:]
			}
		} else {
			for i := days - 1; i >= 0; i-- {
				d := now.AddDate(0, 0, -i)
				k := d.Format("2006-01-02")
				keys = append(keys, k)
				buckets[k] = &domain.TimeBucket{Key: k, Label: d.Format("01-02")}
			}
			for _, r := range recs {
				d := time.UnixMilli(r.Timestamp).Local()
				k := d.Format("2006-01-02")
				if b, ok := buckets[k]; ok {
					addRecordToBucket(b, r)
				}
			}
		}
	}

	out := make([]domain.TimeBucket, 0, len(keys))
	for _, k := range keys {
		out = append(out, *buckets[k])
	}
	return out
}

func addRecordToBucket(b *domain.TimeBucket, r domain.RequestRecord) {
	b.InputTokens += r.InputTokens
	b.OutputTokens += r.OutputTokens
	b.CacheRead += r.CacheRead
	b.CacheWrite += r.CacheWrite
	b.TotalTokens += r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
	b.CostUSD += r.CostUSD
	b.Requests++
}

func buildRollingWindow(allRecs []domain.RequestRecord, hours int) domain.RollingWindowStats {
	start := time.Now().Add(-time.Duration(hours) * time.Hour)
	cutoff := start.UnixMilli()
	win := domain.RollingWindowStats{WindowHours: hours}

	// 每 15 分钟一个分桶，预先初始化保证无数据时也返回完整长度
	const slotMs = int64(15 * 60 * 1000)
	slotCount := hours * 4
	if slotCount < 1 {
		slotCount = 1
	}
	win.Buckets = make([]domain.RollingSlot, slotCount)
	for i := range win.Buckets {
		bs := time.UnixMilli(cutoff + int64(i)*slotMs).Local()
		be := time.UnixMilli(cutoff + int64(i+1)*slotMs).Local()
		win.Buckets[i].Label = bs.Format("15:04")
		win.Buckets[i].EndLabel = be.Format("15:04")
	}

	var earliest, latest int64
	var netTokens int64
	sessionSet := make(map[string]struct{})
	type modelAgg struct {
		cost   float64
		tokens int64
	}
	modelStats := make(map[string]*modelAgg)
	for _, r := range allRecs {
		if r.Timestamp < cutoff {
			continue
		}
		recTotal := r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
		recNet := r.InputTokens + r.OutputTokens + r.CacheWrite
		win.Requests++
		win.InputTokens += r.InputTokens
		win.OutputTokens += r.OutputTokens
		win.CacheRead += r.CacheRead
		win.CacheWrite += r.CacheWrite
		win.TotalTokens += recTotal
		netTokens += recNet
		win.CostUSD += r.CostUSD
		win.SavedCostUSD += r.SavedCostUSD
		sessionSet[r.Agent+"::"+r.SessionID] = struct{}{}
		if earliest == 0 || r.Timestamp < earliest {
			earliest = r.Timestamp
		}
		if r.Timestamp > latest {
			latest = r.Timestamp
		}

		mKey := r.SentModel
		if mKey == "" {
			mKey = r.ActualModel
		}
		if mKey != "" {
			ma := modelStats[mKey]
			if ma == nil {
				ma = &modelAgg{}
				modelStats[mKey] = ma
			}
			ma.cost += r.CostUSD
			ma.tokens += recTotal
		}

		idx := int((r.Timestamp - cutoff) / slotMs)
		if idx < 0 {
			idx = 0
		}
		if idx >= slotCount {
			idx = slotCount - 1
		}
		b := &win.Buckets[idx]
		b.Requests++
		b.TotalTokens += recTotal
		b.NetTokens += recNet
		b.CostUSD += r.CostUSD
	}
	win.ActiveSessions = len(sessionSet)
	win.LastRequestUnix = latest
	if totalIn := win.InputTokens + win.CacheRead + win.CacheWrite; totalIn > 0 {
		win.CacheHitRate = float64(win.CacheRead) / float64(totalIn) * 100.0
	}
	for _, b := range win.Buckets {
		if b.TotalTokens > win.PeakSlotTokens {
			win.PeakSlotTokens = b.TotalTokens
		}
	}
	var topCost float64
	var topTokens int64
	for m, ma := range modelStats {
		if win.TopModel == "" || ma.cost > topCost || (ma.cost == topCost && ma.tokens > topTokens) {
			win.TopModel, topCost, topTokens = m, ma.cost, ma.tokens
		}
	}
	if earliest > 0 {
		elapsedMin := time.Since(time.UnixMilli(earliest)).Minutes()
		maxMin := float64(hours * 60)
		if elapsedMin > maxMin {
			elapsedMin = maxMin
		}
		win.ElapsedMinutes = elapsedMin
		if elapsedMin >= 1 {
			if win.TotalTokens > 0 {
				win.TokensPerMin = float64(win.TotalTokens) / elapsedMin
			}
			if netTokens > 0 {
				win.NetTokensPerMin = float64(netTokens) / elapsedMin
			}
		}
	}
	return win
}

func (s *Store) buildTopSessionsLocked(recs []domain.RequestRecord, limit int) []domain.TopSessionItem {
	bySession := make(map[string][]domain.RequestRecord)
	for _, r := range recs {
		key := r.Agent + "::" + r.SessionID
		bySession[key] = append(bySession[key], r)
	}
	items := make([]domain.TopSessionItem, 0, len(bySession))
	for _, list := range bySession {
		sid := list[0].SessionID
		agent := list[0].Agent
		item := domain.TopSessionItem{
			SessionID:    sid,
			SessionTitle: s.resolveTitleLocked(agent, sid, list[0].SessionTitle),
			Agent:        agent,
			RequestCount: len(list),
		}
		var inSum, cacheSum int64
		modelFreq := make(map[string]int)
		subSet := make(map[string]struct{})
		for _, r := range list {
			inSum += r.InputTokens
			cacheSum += r.CacheRead
			item.TotalCostUSD += r.CostUSD
			if r.SubagentSessionID != "" {
				subSet[r.SubagentSessionID] = struct{}{}
			}
			if ctx := r.InputTokens + r.CacheRead; ctx > item.PeakContextTokens {
				item.PeakContextTokens = ctx
			}
			modelFreq[r.ActualModel]++
		}
		if inSum+cacheSum > 0 {
			item.AvgCacheHitRate = float64(cacheSum) / float64(inSum+cacheSum) * 100.0
		}
		maxCnt := 0
		for m, c := range modelFreq {
			if c > maxCnt {
				maxCnt = c
				item.PrimaryModel = m
			}
		}
		item.SubagentCount = len(subSet)
		items = append(items, item)
	}
	sort.Slice(items, func(i, j int) bool {
		return items[i].TotalCostUSD > items[j].TotalCostUSD
	})
	if len(items) > limit {
		items = items[:limit]
	}
	return items
}

func normalizeRangeKey(rangeKey string) string {
	switch strings.ToLower(strings.TrimSpace(rangeKey)) {
	case "today", "7d", "30d", "all":
		return strings.ToLower(strings.TrimSpace(rangeKey))
	default:
		return "all"
	}
}

func filterByRange(recs []domain.RequestRecord, rangeKey string) []domain.RequestRecord {
	key := normalizeRangeKey(rangeKey)
	if key == "all" {
		return recs
	}
	now := time.Now()
	var cutoff time.Time
	switch key {
	case "today":
		cutoff = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	case "7d":
		cutoff = now.AddDate(0, 0, -7)
	case "30d":
		cutoff = now.AddDate(0, 0, -30)
	}
	cutoffMs := cutoff.UnixMilli()
	var out []domain.RequestRecord
	for _, r := range recs {
		if r.Timestamp >= cutoffMs {
			out = append(out, r)
		}
	}
	return out
}

func buildSparklines(descRecs []domain.RequestRecord) ([]domain.SparkPoint, []domain.SparkPoint) {
	if len(descRecs) == 0 {
		return []domain.SparkPoint{}, []domain.SparkPoint{}
	}
	n := len(descRecs)
	if n > 20 {
		n = 20
	}
	inPts := make([]domain.SparkPoint, 0, n)
	outPts := make([]domain.SparkPoint, 0, n)
	for i := n - 1; i >= 0; i-- {
		r := descRecs[i]
		lbl := time.UnixMilli(r.Timestamp).Local().Format("15:04")
		inPts = append(inPts, domain.SparkPoint{Label: lbl, Value: float64(r.InputTokens)})
		outPts = append(outPts, domain.SparkPoint{Label: lbl, Value: float64(r.OutputTokens)})
	}
	return inPts, outPts
}

func (s *Store) buildDataSourceStatusesLocked(allRecs []domain.RequestRecord) []domain.DataSourceStatus {
	countByAgent := make(map[string]int)
	for _, r := range allRecs {
		countByAgent[r.Agent]++
	}

	resolveStatus := func(dir string, existsCheck bool) string {
		if !s.watchActive {
			return "paused"
		}
		if !existsCheck || strings.TrimSpace(dir) == "" {
			return "not_found"
		}
		if _, err := os.Stat(dir); err != nil {
			return "not_found"
		}
		return "active"
	}

	return []domain.DataSourceStatus{
		{
			ID:            "antigravity",
			Name:          "Antigravity",
			Mode:          "本地会话日志",
			Status:        resolveStatus(s.cfg.AntigravityBrainDir, true),
			Path:          s.cfg.AntigravityBrainDir,
			FileCount:     s.agFileCount,
			RecordCount:   countByAgent["Antigravity"],
			LastSyncUnix:  s.agLastSyncAt.UnixMilli(),
			ComplianceTag: "本地只读",
		},
		{
			ID:            "codex",
			Name:          "Codex",
			Mode:          "CLI / Desktop / IDE 共享目录",
			Status:        resolveStatus(s.cfg.CodexHomeDir, true),
			Path:          s.cfg.CodexHomeDir,
			FileCount:     s.codexFileCount,
			RecordCount:   countByAgent["Codex"],
			LastSyncUnix:  s.codexLastSyncAt.UnixMilli(),
			ComplianceTag: "CLI & App 共享",
		},
		{
			ID:            "claude-code",
			Name:          "Claude Code",
			Mode:          "CLI / VS Code / Desktop 共享目录",
			Status:        resolveStatus(s.cfg.ClaudeProjectsDir, true),
			Path:          s.cfg.ClaudeProjectsDir,
			FileCount:     s.claudeFileCount,
			RecordCount:   countByAgent["Claude Code"],
			LastSyncUnix:  s.claudeLastSyncAt.UnixMilli(),
			ComplianceTag: "CLI & App 共享",
		},
	}
}
