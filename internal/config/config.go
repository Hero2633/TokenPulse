package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"TokenPulse/internal/domain"
	"TokenPulse/internal/pricing"
)

// DefaultAntigravityBrainDir 返回默认 Antigravity 会话日志根目录。
func DefaultAntigravityBrainDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".gemini", "antigravity", "brain")
}

// FilePath 返回 TokenPulse 自身配置文件路径。
func FilePath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "tokenpulse_config.json"
	}
	return filepath.Join(home, ".tokenpulse", "config.json")
}

// LoadOrDefault 读取本地持久化配置；不存在时返回默认配置（开机自启默认关闭，关闭最小化到托盘默认开启）。
func LoadOrDefault() domain.AppConfig {
	cfg := domain.AppConfig{
		AntigravityBrainDir: DefaultAntigravityBrainDir(),
		WatchEnabled:        true,
		Theme:               "light",
		PricingRules:        pricing.DefaultRules(),
		PricingVersion:      pricing.CurrentPricingVersion,
		DailyBudgetUSD:      5.0,
		CloseToTray:         true,
		AutoStart:           false,
	}

	raw, err := os.ReadFile(FilePath())
	if err != nil {
		return cfg
	}

	var loaded domain.AppConfig
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return cfg
	}
	if strings.TrimSpace(loaded.AntigravityBrainDir) != "" {
		cfg.AntigravityBrainDir = loaded.AntigravityBrainDir
	}
	if loaded.Theme == "light" || loaded.Theme == "dark" {
		cfg.Theme = loaded.Theme
	}
	cfg.WatchEnabled = loaded.WatchEnabled

	if loaded.PricingVersion >= pricing.CurrentPricingVersion && len(loaded.PricingRules) > 0 {
		cfg.PricingRules = loaded.PricingRules
		cfg.PricingVersion = loaded.PricingVersion
	} else {
		cfg.PricingRules = pricing.DefaultRules()
		cfg.PricingVersion = pricing.CurrentPricingVersion
	}

	if loaded.DailyBudgetUSD > 0 {
		cfg.DailyBudgetUSD = loaded.DailyBudgetUSD
	}

	var rawMap map[string]json.RawMessage
	if json.Unmarshal(raw, &rawMap) == nil {
		if _, hasClose := rawMap["closeToTray"]; hasClose {
			cfg.CloseToTray = loaded.CloseToTray
		}
		if _, hasAuto := rawMap["autoStart"]; hasAuto {
			cfg.AutoStart = loaded.AutoStart
		}
	}
	return cfg
}

// Save 将配置原子写入 ~/.tokenpulse/config.json。
func Save(cfg domain.AppConfig) error {
	if cfg.PricingVersion < pricing.CurrentPricingVersion {
		cfg.PricingVersion = pricing.CurrentPricingVersion
	}
	path := FilePath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
