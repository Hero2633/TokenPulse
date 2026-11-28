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
	"TokenPulse/internal/pricing"
	"TokenPulse/internal/provider/antigravity"
)

// Store 维护内存中的只读日志索引、父子会话归并拓扑及多维度统计聚合。
type Store struct {
	mu            sync.RWMutex
	startedAt     time.Time
	cfg           domain.AppConfig
	watchActive   bool
	lastSyncAt    time.Time
	fileCount     int
	fileModTimes  map[string]time.Time
	fileSizes     map[string]int64
	rawRecs       map[string][]domain.RequestRecord // origSessionID -> raw parsed records
	sessionTitles map[string]string                 // origSessionID -> human readable title
	parentOf      map[string]string                 // childSessionID -> parentSessionID
	liveObserved  map[string]map[int]time.Time      // origSessionID -> stepIndex -> observedAt
}

// New 创建并初始化 Store。
func New(cfg domain.AppConfig) *Store {
	return &Store{
		startedAt:     time.Now(),
		cfg:           cfg,
		watchActive:   cfg.WatchEnabled,
		fileModTimes:  make(map[string]time.Time),
		fileSizes:     make(map[string]int64),
		rawRecs:       make(map[string][]domain.RequestRecord),
		sessionTitles: make(map[string]string),
		parentOf:      make(map[string]string),
		liveObserved:  make(map[string]map[int]time.Time),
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
	dirChanged := s.cfg.AntigravityBrainDir != cfg.AntigravityBrainDir
	s.cfg = cfg
	s.watchActive = cfg.WatchEnabled
	for sid, recs := range s.rawRecs {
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
		s.rawRecs[sid] = recs
	}
	if dirChanged {
		s.fileModTimes = make(map[string]time.Time)
		s.fileSizes = make(map[string]int64)
		s.rawRecs = make(map[string][]domain.RequestRecord)
		s.sessionTitles = make(map[string]string)
		s.parentOf = make(map[string]string)
	}
	s.mu.Unlock()

	if dirChanged {
		_, _ = s.ScanAll(false)
	}
	return nil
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

// ScanAll 扫描 Antigravity 目录、增量解析日志并自动维护「子代理 -> 主会话」归并拓扑。
func (s *Store) ScanAll(isLive bool) (bool, error) {
	s.mu.RLock()
	brainDir := s.cfg.AntigravityBrainDir
	rules := append([]domain.PricingRule(nil), s.cfg.PricingRules...)
	s.mu.RUnlock()

	files, err := antigravity.DiscoverTranscripts(brainDir)
	if err != nil {
		return false, err
	}

	changed := false
	now := time.Now()

	for sessionID, path := range files {
		title := antigravity.ReadSessionTitle(brainDir, sessionID)

		info, statErr := os.Stat(path)
		if statErr != nil {
			continue
		}

		s.mu.RLock()
		prevSize, seenSize := s.fileSizes[path]
		prevMod, seenMod := s.fileModTimes[path]
		prevTitle := s.sessionTitles[sessionID]
		existingSteps := make(map[int]bool)
		for _, r := range s.rawRecs[sessionID] {
			existingSteps[r.StepIndex] = true
		}
		obsCopy := make(map[int]time.Time)
		for k, v := range s.liveObserved[sessionID] {
			obsCopy[k] = v
		}
		s.mu.RUnlock()

		if title != "" && title != prevTitle {
			s.mu.Lock()
			s.sessionTitles[sessionID] = title
			s.mu.Unlock()
			changed = true
		}

		fileModified := !(seenSize && seenMod && prevSize == info.Size() && prevMod.Equal(info.ModTime()))
		if !fileModified {
			continue
		}

		// 扫描该会话是否委派了子代理，建立 parent -> child 归属边
		spawned := antigravity.ExtractSpawnedSubagents(path, sessionID, files)
		if len(spawned) > 0 {
			s.mu.Lock()
			for _, childID := range spawned {
				if _, already := s.parentOf[childID]; !already {
					s.parentOf[childID] = sessionID
				}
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
			s.sessionTitles[sessionID] = title
		}
		s.rawRecs[sessionID] = recs
		if len(obsCopy) > 0 {
			s.liveObserved[sessionID] = obsCopy
		}
		s.mu.Unlock()
		changed = true
	}

	s.mu.Lock()
	s.fileCount = len(files)
	s.lastSyncAt = now
	s.mu.Unlock()

	return changed, nil
}

// collectAllRecordsLocked 汇总所有记录并将子代理会话自动归并至其所属根主会话。
func (s *Store) collectAllRecordsLocked() []domain.RequestRecord {
	var all []domain.RequestRecord
	for origSID, recs := range s.rawRecs {
		rootSID := antigravity.ResolveRootSession(origSID, s.parentOf)
		rootTitle := s.sessionTitles[rootSID]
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
	sort.Slice(all, func(i, j int) bool {
		if all[i].Timestamp != all[j].Timestamp {
			return all[i].Timestamp > all[j].Timestamp
		}
		return all[i].StepIndex > all[j].StepIndex
	})
	return all
}

func (s *Store) GetDashboardStats(rangeKey string) domain.DashboardStats {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	filtered := filterByRange(allRecs, rangeKey)

	stats := domain.DashboardStats{
		RangeKey:        normalizeRangeKey(rangeKey),
		WatchActive:     s.watchActive,
		UptimeSeconds:   int64(time.Since(s.startedAt).Seconds()),
		DailyBudgetUSD:  s.cfg.DailyBudgetUSD,
		LastUpdatedUnix: s.lastSyncAt.UnixMilli(),
	}

	sessionSet := make(map[string]struct{})
	modelMap := make(map[string]*domain.ModelBreakdown)
	agentMap := make(map[string]*domain.AgentBreakdown)
	agentSessions := make(map[string]map[string]struct{})
	recentModelsSeen := make(map[string]struct{})
	var speedSum float64
	var speedCount int
	var durations []float64
	var durationSum float64

	for _, r := range filtered {
		stats.TotalRequests++
		sessionSet[r.SessionID] = struct{}{}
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
		}
		recTotal := r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
		mb.Requests++
		mb.InputTokens += r.InputTokens
		mb.OutputTokens += r.OutputTokens
		mb.CacheRead += r.CacheRead
		mb.TotalTokens += recTotal
		mb.CostUSD += r.CostUSD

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
		ab.Requests++
		ab.TotalTokens += recTotal
		ab.CostUSD += r.CostUSD
		agentSessions[agKey][r.SessionID] = struct{}{}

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

	for _, mb := range modelMap {
		if stats.TotalTokens > 0 {
			mb.SharePercent = float64(mb.TotalTokens) / float64(stats.TotalTokens) * 100.0
		}
		stats.ModelDistributions = append(stats.ModelDistributions, *mb)
	}
	sort.Slice(stats.ModelDistributions, func(i, j int) bool {
		if stats.ModelDistributions[i].CostUSD != stats.ModelDistributions[j].CostUSD {
			return stats.ModelDistributions[i].CostUSD > stats.ModelDistributions[j].CostUSD
		}
		return stats.ModelDistributions[i].TotalTokens > stats.ModelDistributions[j].TotalTokens
	})

	for agKey, ab := range agentMap {
		ab.Sessions = len(agentSessions[agKey])
		if stats.TotalTokens > 0 {
			ab.SharePercent = float64(ab.TotalTokens) / float64(stats.TotalTokens) * 100.0
		}
		stats.AgentDistributions = append(stats.AgentDistributions, *ab)
	}
	sort.Slice(stats.AgentDistributions, func(i, j int) bool {
		return stats.AgentDistributions[i].TotalTokens > stats.AgentDistributions[j].TotalTokens
	})

	stats.TimeSeries = buildTimeSeries(filtered, stats.RangeKey)
	stats.Rolling5h = buildRollingWindow(allRecs, 5)
	stats.TopSessions = s.buildTopSessionsLocked(filtered, 5)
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

	stats.DataSources = s.buildDataSourceStatusesLocked(len(allRecs))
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

// GetSessions 仅返回根主会话（所有派生的子 Agent 请求与费用均已归入其所属主会话）。
func (s *Store) GetSessions(rangeKey string) []domain.SessionSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	filtered := filterByRange(allRecs, rangeKey)

	bySession := make(map[string][]domain.RequestRecord)
	for _, r := range filtered {
		bySession[r.SessionID] = append(bySession[r.SessionID], r)
	}

	var result []domain.SessionSummary
	for sid, recs := range bySession {
		sort.Slice(recs, func(i, j int) bool {
			if recs[i].Timestamp != recs[j].Timestamp {
				return recs[i].Timestamp < recs[j].Timestamp
			}
			return recs[i].StepIndex < recs[j].StepIndex
		})

		summary := domain.SessionSummary{
			SessionID:    sid,
			SessionTitle: s.sessionTitles[sid],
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
	cutoff := time.Now().Add(-time.Duration(hours) * time.Hour).UnixMilli()
	win := domain.RollingWindowStats{WindowHours: hours}
	var earliest int64
	for _, r := range allRecs {
		if r.Timestamp < cutoff {
			continue
		}
		win.Requests++
		win.InputTokens += r.InputTokens
		win.OutputTokens += r.OutputTokens
		win.CacheRead += r.CacheRead
		win.TotalTokens += r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
		win.CostUSD += r.CostUSD
		if earliest == 0 || r.Timestamp < earliest {
			earliest = r.Timestamp
		}
	}
	if win.TotalTokens > 0 && earliest > 0 {
		elapsedMin := time.Since(time.UnixMilli(earliest)).Minutes()
		if elapsedMin >= 1 {
			win.TokensPerMin = float64(win.TotalTokens) / elapsedMin
		}
	}
	return win
}

func (s *Store) buildTopSessionsLocked(recs []domain.RequestRecord, limit int) []domain.TopSessionItem {
	bySession := make(map[string][]domain.RequestRecord)
	for _, r := range recs {
		bySession[r.SessionID] = append(bySession[r.SessionID], r)
	}
	items := make([]domain.TopSessionItem, 0, len(bySession))
	for sid, list := range bySession {
		item := domain.TopSessionItem{
			SessionID:    sid,
			SessionTitle: s.sessionTitles[sid],
			Agent:        list[0].Agent,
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

func (s *Store) buildDataSourceStatusesLocked(totalAntigravityRecs int) []domain.DataSourceStatus {
	home, _ := os.UserHomeDir()
	agStatus := "active"
	if !s.watchActive {
		agStatus = "paused"
	} else if _, err := os.Stat(s.cfg.AntigravityBrainDir); err != nil {
		agStatus = "not_found"
	}

	codexDir := filepath.Join(home, ".codex", "sessions")
	codexStatus := "standby"
	if _, err := os.Stat(codexDir); err != nil {
		codexStatus = "not_found"
	}

	claudeDir := filepath.Join(home, ".claude")
	claudeStatus := "standby"
	if _, err := os.Stat(claudeDir); err != nil {
		claudeStatus = "not_found"
	}

	return []domain.DataSourceStatus{
		{
			ID:            "antigravity",
			Name:          "Antigravity",
			Mode:          "本地会话日志",
			Status:        agStatus,
			Path:          s.cfg.AntigravityBrainDir,
			FileCount:     s.fileCount,
			RecordCount:   totalAntigravityRecs,
			LastSyncUnix:  s.lastSyncAt.UnixMilli(),
			ComplianceTag: "本地只读",
		},
		{
			ID:            "codex",
			Name:          "Codex CLI",
			Mode:          "本地 JSONL / OpenTelemetry",
			Status:        codexStatus,
			Path:          codexDir,
			FileCount:     0,
			RecordCount:   0,
			LastSyncUnix:  0,
			ComplianceTag: "即将支持",
		},
		{
			ID:            "claude-code",
			Name:          "Claude Code",
			Mode:          "OpenTelemetry (OTLP)",
			Status:        claudeStatus,
			Path:          claudeDir,
			FileCount:     0,
			RecordCount:   0,
			LastSyncUnix:  0,
			ComplianceTag: "即将支持",
		},
	}
}
