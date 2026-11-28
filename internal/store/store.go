package store

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"TokenPulse/internal/model"
	"TokenPulse/internal/parser"
	"TokenPulse/internal/pricing"
)

// Store 维护内存中的只读日志索引、实时观察时间戳及多维度统计聚合。
type Store struct {
	mu            sync.RWMutex
	startedAt     time.Time
	config        model.AppConfig
	watchActive   bool
	lastSyncAt    time.Time
	fileCount     int
	fileModTimes  map[string]time.Time
	fileSizes     map[string]int64
	sessionRecs   map[string][]model.RequestRecord // sessionID -> records
	sessionTitles map[string]string                // sessionID -> human readable title
	liveObserved  map[string]map[int]time.Time     // sessionID -> stepIndex -> observedAt
}

// New 创建并初始化 Store。
func New(cfg model.AppConfig) *Store {
	return &Store{
		startedAt:     time.Now(),
		config:        cfg,
		watchActive:   cfg.WatchEnabled,
		fileModTimes:  make(map[string]time.Time),
		fileSizes:     make(map[string]int64),
		sessionRecs:   make(map[string][]model.RequestRecord),
		sessionTitles: make(map[string]string),
		liveObserved:  make(map[string]map[int]time.Time),
	}
}

// GetConfig 返回当前配置副本。
func (s *Store) GetConfig() model.AppConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cfg := s.config
	cfg.PricingRules = append([]model.PricingRule(nil), s.config.PricingRules...)
	return cfg
}

// UpdateConfig 更新配置并立即重算现有记录的参考费用。
func (s *Store) UpdateConfig(cfg model.AppConfig) error {
	if err := pricing.SaveConfig(cfg); err != nil {
		return err
	}
	s.mu.Lock()
	dirChanged := s.config.AntigravityBrainDir != cfg.AntigravityBrainDir
	s.config = cfg
	s.watchActive = cfg.WatchEnabled
	// 按新定价表重算内存中所有记录的费用
	for sid, recs := range s.sessionRecs {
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
		s.sessionRecs[sid] = recs
	}
	if dirChanged {
		s.fileModTimes = make(map[string]time.Time)
		s.fileSizes = make(map[string]int64)
		s.sessionRecs = make(map[string][]model.RequestRecord)
		s.sessionTitles = make(map[string]string)
	}
	s.mu.Unlock()

	if dirChanged {
		_, _ = s.ScanAll(false)
	}
	return nil
}

// SetWatchActive 更新监听运行态并持久化。
func (s *Store) SetWatchActive(active bool) error {
	s.mu.Lock()
	s.watchActive = active
	s.config.WatchEnabled = active
	cfg := s.config
	s.mu.Unlock()
	return pricing.SaveConfig(cfg)
}

// IsWatchActive 返回当前是否处于实时监听中。
func (s *Store) IsWatchActive() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.watchActive
}

// ScanAll 扫描 Antigravity 目录并增量解析发生变化或新增的 transcript.jsonl 文件。
// isLive 为 true 表示本次由实时监听触发，新增出现的步骤会记录落盘时刻以估算耗时。
// 返回是否存在数据变更。
func (s *Store) ScanAll(isLive bool) (bool, error) {
	s.mu.RLock()
	brainDir := s.config.AntigravityBrainDir
	rules := append([]model.PricingRule(nil), s.config.PricingRules...)
	s.mu.RUnlock()

	files, err := parser.DiscoverAntigravityTranscripts(brainDir)
	if err != nil {
		return false, err
	}

	changed := false
	now := time.Now()

	for sessionID, path := range files {
		// 同步检查会话标题（annotations/<sessionID>.pbtxt），支持重命名后实时反映
		title := parser.ReadAntigravitySessionTitle(brainDir, sessionID)

		info, statErr := os.Stat(path)
		if statErr != nil {
			continue
		}

		s.mu.RLock()
		prevSize, seenSize := s.fileSizes[path]
		prevMod, seenMod := s.fileModTimes[path]
		prevTitle := s.sessionTitles[sessionID]
		existingSteps := make(map[int]bool)
		for _, r := range s.sessionRecs[sessionID] {
			existingSteps[r.StepIndex] = true
		}
		obsCopy := make(map[int]time.Time)
		for k, v := range s.liveObserved[sessionID] {
			obsCopy[k] = v
		}
		s.mu.RUnlock()

		titleChanged := title != "" && title != prevTitle
		if titleChanged {
			s.mu.Lock()
			s.sessionTitles[sessionID] = title
			if recs, ok := s.sessionRecs[sessionID]; ok {
				for i := range recs {
					recs[i].SessionTitle = title
				}
				s.sessionRecs[sessionID] = recs
			}
			s.mu.Unlock()
			changed = true
		}

		if seenSize && seenMod && prevSize == info.Size() && prevMod.Equal(info.ModTime()) {
			continue
		}

		// 若为实时增量更新，预解析找出新出现的 step 并记录落盘时间
		recs, parseErr := parser.ParseAntigravityTranscript(path, sessionID, rules, obsCopy)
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
				recs, parseErr = parser.ParseAntigravityTranscript(path, sessionID, rules, obsCopy)
				if parseErr != nil {
					continue
				}
			}
		}

		if title != "" {
			for i := range recs {
				recs[i].SessionTitle = title
			}
		}

		s.mu.Lock()
		s.fileSizes[path] = info.Size()
		s.fileModTimes[path] = info.ModTime()
		if title != "" {
			s.sessionTitles[sessionID] = title
		}
		s.sessionRecs[sessionID] = recs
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

// GetDashboardStats 聚合生成 FlClash 风格仪表盘所需的全部卡片指标。
func (s *Store) GetDashboardStats(rangeKey string) model.DashboardStats {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	filtered := filterByRange(allRecs, rangeKey)

	stats := model.DashboardStats{
		RangeKey:        normalizeRangeKey(rangeKey),
		WatchActive:     s.watchActive,
		UptimeSeconds:   int64(time.Since(s.startedAt).Seconds()),
		DailyBudgetUSD:  s.config.DailyBudgetUSD,
		LastUpdatedUnix: s.lastSyncAt.UnixMilli(),
	}

	sessionSet := make(map[string]struct{})
	modelMap := make(map[string]*model.ModelBreakdown)
	recentModelsSeen := make(map[string]struct{})
	var speedSum float64
	var speedCount int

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

		mKey := r.SentModel
		if mKey == "" {
			mKey = r.ActualModel
		}
		if mKey == "" {
			mKey = "unknown"
		}
		mb, ok := modelMap[mKey]
		if !ok {
			mb = &model.ModelBreakdown{Model: mKey}
			modelMap[mKey] = mb
		}
		mb.Requests++
		mb.InputTokens += r.InputTokens
		mb.OutputTokens += r.OutputTokens
		mb.CacheRead += r.CacheRead
		mb.TotalTokens += r.InputTokens + r.OutputTokens + r.CacheRead + r.CacheWrite
		mb.CostUSD += r.CostUSD

		if _, seen := recentModelsSeen[r.ActualModel]; !seen && r.ActualModel != "" {
			recentModelsSeen[r.ActualModel] = struct{}{}
			stats.RecentModels = append(stats.RecentModels, r.ActualModel)
		}
	}

	stats.ActiveSessions = len(sessionSet)
	stats.TotalTokens = stats.TotalInputTokens + stats.TotalOutputTokens + stats.TotalCacheRead + stats.TotalCacheWrite
	if totalIn := stats.TotalInputTokens + stats.TotalCacheRead; totalIn > 0 {
		stats.AvgCacheHitRate = float64(stats.TotalCacheRead) / float64(totalIn) * 100.0
	}
	if speedCount > 0 {
		stats.AvgSpeedTokensPerS = speedSum / float64(speedCount)
	}

	// 模型分布按总 Token 降序排列
	for _, mb := range modelMap {
		if stats.TotalTokens > 0 {
			mb.SharePercent = float64(mb.TotalTokens) / float64(stats.TotalTokens) * 100.0
		}
		stats.ModelDistributions = append(stats.ModelDistributions, *mb)
	}
	sort.Slice(stats.ModelDistributions, func(i, j int) bool {
		return stats.ModelDistributions[i].TotalTokens > stats.ModelDistributions[j].TotalTokens
	})

	// 构造仪表盘趋势曲线数据（取按时间升序的最近 20 条请求）
	stats.InputSparkline, stats.OutputSparkline = buildSparklines(filtered)

	// 附带最新 6 条请求，供仪表盘直接呈现实时请求流
	recentCount := len(filtered)
	if recentCount > 6 {
		recentCount = 6
	}
	if recentCount > 0 {
		stats.RecentRequests = append([]model.RequestRecord(nil), filtered[:recentCount]...)
	} else {
		stats.RecentRequests = []model.RequestRecord{}
	}

	// 构造数据源健康状态（Antigravity 已接入，Codex / Claude Code 预留并检测本地目录存在性）
	stats.DataSources = s.buildDataSourceStatusesLocked(len(allRecs))

	return stats
}

// QueryRequests 查询并筛选请求明细表数据。
func (s *Store) QueryRequests(q model.RequestQuery) model.RequestListResult {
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

	var matched []model.RequestRecord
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

	return model.RequestListResult{
		Items:        matched[offset:end],
		Total:        len(matched),
		Agents:       agents,
		Models:       models,
		LastSyncUnix: s.lastSyncAt.UnixMilli(),
	}
}

// GetSessions 返回按最近活跃时间倒序排列的会话消耗汇总（含单会话上下文增长轨迹）。
func (s *Store) GetSessions(rangeKey string) []model.SessionSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()

	allRecs := s.collectAllRecordsLocked()
	filtered := filterByRange(allRecs, rangeKey)

	bySession := make(map[string][]model.RequestRecord)
	for _, r := range filtered {
		bySession[r.SessionID] = append(bySession[r.SessionID], r)
	}

	var result []model.SessionSummary
	for sid, recs := range bySession {
		// 会话内按步序升序排列，便于绘制上下文增长折线
		sort.Slice(recs, func(i, j int) bool {
			if recs[i].Timestamp != recs[j].Timestamp {
				return recs[i].Timestamp < recs[j].Timestamp
			}
			return recs[i].StepIndex < recs[j].StepIndex
		})

		summary := model.SessionSummary{
			SessionID:    sid,
			SessionTitle: s.sessionTitles[sid],
			Agent:        recs[0].Agent,
			StartTime:    recs[0].Timestamp,
			LastTime:     recs[len(recs)-1].Timestamp,
			RequestCount: len(recs),
		}
		modelFreq := make(map[string]int)
		steps := make([]model.SessionStepPoint, 0, len(recs))

		for _, r := range recs {
			summary.TotalInput += r.InputTokens
			summary.TotalOutput += r.OutputTokens
			summary.TotalCacheRead += r.CacheRead
			summary.TotalCostUSD += r.CostUSD
			ctxTotal := r.InputTokens + r.CacheRead
			if ctxTotal > summary.PeakContextTokens {
				summary.PeakContextTokens = ctxTotal
			}
			modelFreq[r.ActualModel]++
			steps = append(steps, model.SessionStepPoint{
				StepIndex:    r.StepIndex,
				Timestamp:    r.Timestamp,
				Model:        r.ActualModel,
				InputTokens:  r.InputTokens,
				CacheRead:    r.CacheRead,
				ContextTotal: ctxTotal,
				OutputTokens: r.OutputTokens,
				CacheHitRate: r.CacheHitRate,
				CostUSD:      r.CostUSD,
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
		summary.Steps = steps
		result = append(result, summary)
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].LastTime > result[j].LastTime
	})
	return result
}

// collectAllRecordsLocked 汇总全部记录并按时间降序（最新在前）排序。
func (s *Store) collectAllRecordsLocked() []model.RequestRecord {
	var all []model.RequestRecord
	for _, recs := range s.sessionRecs {
		all = append(all, recs...)
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].Timestamp != all[j].Timestamp {
			return all[i].Timestamp > all[j].Timestamp
		}
		return all[i].StepIndex > all[j].StepIndex
	})
	return all
}

func normalizeRangeKey(rangeKey string) string {
	switch strings.ToLower(strings.TrimSpace(rangeKey)) {
	case "today", "7d", "30d", "all":
		return strings.ToLower(strings.TrimSpace(rangeKey))
	default:
		return "all"
	}
}

func filterByRange(recs []model.RequestRecord, rangeKey string) []model.RequestRecord {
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
	var out []model.RequestRecord
	for _, r := range recs {
		if r.Timestamp >= cutoffMs {
			out = append(out, r)
		}
	}
	return out
}

func buildSparklines(descRecs []model.RequestRecord) ([]model.SparkPoint, []model.SparkPoint) {
	if len(descRecs) == 0 {
		return []model.SparkPoint{}, []model.SparkPoint{}
	}
	// 取最近的 20 条记录并翻转为时间升序，用于呈现平滑的节奏脉搏曲线
	n := len(descRecs)
	if n > 20 {
		n = 20
	}
	inPts := make([]model.SparkPoint, 0, n)
	outPts := make([]model.SparkPoint, 0, n)
	for i := n - 1; i >= 0; i-- {
		r := descRecs[i]
		lbl := time.UnixMilli(r.Timestamp).Local().Format("15:04")
		inPts = append(inPts, model.SparkPoint{Label: lbl, Value: float64(r.InputTokens)})
		outPts = append(outPts, model.SparkPoint{Label: lbl, Value: float64(r.OutputTokens)})
	}
	return inPts, outPts
}

func (s *Store) buildDataSourceStatusesLocked(totalAntigravityRecs int) []model.DataSourceStatus {
	home, _ := os.UserHomeDir()
	agStatus := "active"
	if !s.watchActive {
		agStatus = "paused"
	} else if _, err := os.Stat(s.config.AntigravityBrainDir); err != nil {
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

	return []model.DataSourceStatus{
		{
			ID:            "antigravity",
			Name:          "Antigravity",
			Mode:          "本地会话日志（只读）",
			Status:        agStatus,
			Path:          s.config.AntigravityBrainDir,
			FileCount:     s.fileCount,
			RecordCount:   totalAntigravityRecs,
			LastSyncUnix:  s.lastSyncAt.UnixMilli(),
			ComplianceTag: "零代理 · 纯本地只读",
		},
		{
			ID:            "codex",
			Name:          "Codex CLI",
			Mode:          "本地 JSONL / 官方 OTel（Phase 2）",
			Status:        codexStatus,
			Path:          codexDir,
			FileCount:     0,
			RecordCount:   0,
			LastSyncUnix:  0,
			ComplianceTag: "官方 OTel & 本地日志",
		},
		{
			ID:            "claude-code",
			Name:          "Claude Code",
			Mode:          "官方 OpenTelemetry（Phase 2）",
			Status:        claudeStatus,
			Path:          claudeDir,
			FileCount:     0,
			RecordCount:   0,
			LastSyncUnix:  0,
			ComplianceTag: "官方 OTLP 遥测",
		},
	}
}
