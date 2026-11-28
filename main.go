package main

import (
	"embed"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"

	"TokenPulse/internal/app"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	service := app.NewService()

	err := wails.Run(&options.App{
		Title:     "TokenPulse",
		Width:     1240,
		Height:    800,
		MinWidth:  980,
		MinHeight: 660,
		Frameless: true,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 244, G: 246, B: 249, A: 255},
		OnStartup:        service.Startup,
		OnBeforeClose:    service.BeforeClose,
		OnShutdown:       service.Shutdown,
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId:               "io.github.hero2633.tokenpulse.single-instance",
			OnSecondInstanceLaunch: service.OnSecondInstanceLaunch,
		},
		Bind: []interface{}{
			service,
		},
		Windows: &windows.Options{
			WebviewIsTransparent: false,
			WindowIsTranslucent:  false,
			DisableWindowIcon:    false,
			Theme:                windows.SystemDefault,
		},
	})
	if err != nil {
		println("Error:", err.Error())
	}
}
