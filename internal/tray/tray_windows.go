//go:build windows

package tray

import (
	"runtime"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	wmApp            = 0x8000
	wmTrayCallback   = wmApp + 1
	wmUserQuit       = wmApp + 2
	wmLButtonUp      = 0x0202
	wmLButtonDblClk  = 0x0203
	wmRButtonUp      = 0x0205
	wmContextMenu    = 0x007B
	wmCommand        = 0x0111
	wmDestroy        = 0x0002

	nimAdd           = 0x00000000
	nimModify        = 0x00000001
	nimDelete        = 0x00000002
	nifMessage       = 0x00000001
	nifIcon          = 0x00000002
	nifTip           = 0x00000004

	mfString         = 0x00000000
	mfSeparator      = 0x00000800
	tpmBottomAlign   = 0x0020
	tpmLeftAlign     = 0x0000
	tpmRightButton   = 0x0002
	tpmReturnCmd     = 0x0100

	cmdShowWindow    = 1001
	cmdToggleWatch   = 1002
	cmdQuitApp       = 1003

	imageIcon        = 1
	lrDefaultSize    = 0x00000040
	idiApplication   = 32512
)

var (
	user32                  = windows.NewLazySystemDLL("user32.dll")
	shell32                 = windows.NewLazySystemDLL("shell32.dll")
	kernel32                = windows.NewLazySystemDLL("kernel32.dll")

	procRegisterClassExW    = user32.NewProc("RegisterClassExW")
	procCreateWindowExW     = user32.NewProc("CreateWindowExW")
	procDestroyWindow       = user32.NewProc("DestroyWindow")
	procDefWindowProcW      = user32.NewProc("DefWindowProcW")
	procGetMessageW         = user32.NewProc("GetMessageW")
	procTranslateMessage    = user32.NewProc("TranslateMessage")
	procDispatchMessageW    = user32.NewProc("DispatchMessageW")
	procPostMessageW        = user32.NewProc("PostMessageW")
	procPostQuitMessage     = user32.NewProc("PostQuitMessage")
	procCreatePopupMenu     = user32.NewProc("CreatePopupMenu")
	procAppendMenuW         = user32.NewProc("AppendMenuW")
	procTrackPopupMenu      = user32.NewProc("TrackPopupMenu")
	procDestroyMenu         = user32.NewProc("DestroyMenu")
	procSetForegroundWindow = user32.NewProc("SetForegroundWindow")
	procGetCursorPos        = user32.NewProc("GetCursorPos")
	procLoadImageW          = user32.NewProc("LoadImageW")
	procLoadIconW           = user32.NewProc("LoadIconW")
	procGetModuleHandleW    = kernel32.NewProc("GetModuleHandleW")
	procShellNotifyIconW    = shell32.NewProc("Shell_NotifyIconW")
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type point struct {
	x int32
	y int32
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

type notifyIconDataW struct {
	cbSize           uint32
	hwnd             uintptr
	uID              uint32
	uFlags           uint32
	uCallbackMessage uint32
	hIcon            uintptr
	szTip            [128]uint16
	dwState          uint32
	dwStateMask      uint32
	szInfo           [256]uint16
	uVersion         uint32
	szInfoTitle      [64]uint16
	dwInfoFlags      uint32
	guidItem         windows.GUID
	hBalloonIcon     uintptr
}

// Callbacks 定义托盘交互事件回调。
type Callbacks struct {
	OnShow        func()
	OnToggleWatch func()
	IsWatching    func() bool
	OnQuit        func()
}

// Manager 管理纯 Go 原生 Windows 系统托盘图标与右键菜单（零 CGO 依赖）。
type Manager struct {
	mu   sync.Mutex
	hwnd uintptr
	nid  notifyIconDataW
	cb   Callbacks
	done chan struct{}
}

var (
	activeMu  sync.RWMutex
	activeMgr *Manager
)

// Start 在独立锁定的 OS 线程上启动 Windows 系统托盘消息循环。
func Start(cb Callbacks) *Manager {
	m := &Manager{
		cb:   cb,
		done: make(chan struct{}),
	}
	activeMu.Lock()
	activeMgr = m
	activeMu.Unlock()

	go m.runLoop()
	return m
}

// Stop 移除系统托盘图标并退出托盘消息循环。
func (m *Manager) Stop() {
	if m == nil {
		return
	}
	m.mu.Lock()
	hwnd := m.hwnd
	m.mu.Unlock()
	if hwnd != 0 {
		procPostMessageW.Call(hwnd, wmUserQuit, 0, 0)
	}
}

func (m *Manager) runLoop() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer close(m.done)

	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := syscall.UTF16PtrFromString("TokenPulseTrayWindowClass")
	winTitle, _ := syscall.UTF16PtrFromString("TokenPulseTray")

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   syscall.NewCallback(trayWndProc),
		hInstance:     hInst,
		lpszClassName: className,
	}
	procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	hwnd, _, _ := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(winTitle)),
		0,
		0, 0, 0, 0,
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return
	}

	// 从当前可执行文件内嵌资源加载 Wails 编译生成的专属应用图标（资源 ID 通常为 3）
	hIcon := loadEmbeddedAppIcon(hInst)

	var nid notifyIconDataW
	nid.cbSize = uint32(unsafe.Sizeof(nid))
	nid.hwnd = hwnd
	nid.uID = 1
	nid.uFlags = nifMessage | nifIcon | nifTip
	nid.uCallbackMessage = wmTrayCallback
	nid.hIcon = hIcon
	tipUTF16, _ := syscall.UTF16FromString("TokenPulse · AI Token 实时监控")
	copy(nid.szTip[:], tipUTF16)

	m.mu.Lock()
	m.hwnd = hwnd
	m.nid = nid
	m.mu.Unlock()

	procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&nid)))

	var message msg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&message)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&message)))
		procDispatchMessageW.Call(uintptr(unsafe.Pointer(&message)))
	}

	procShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&nid)))
}

func loadEmbeddedAppIcon(hInst uintptr) uintptr {
	// Wails winres 将 icon.ico 编译为可执行文件内嵌资源，常见 ID 为 3 或 1 或 2
	for _, resID := range []uintptr{3, 1, 2, 101} {
		h, _, _ := procLoadImageW.Call(
			hInst,
			resID,
			imageIcon,
			16, 16,
			lrDefaultSize,
		)
		if h != 0 {
			return h
		}
	}
	fallback, _, _ := procLoadIconW.Call(0, idiApplication)
	return fallback
}

func trayWndProc(hwnd uintptr, message uint32, wParam, lParam uintptr) uintptr {
	activeMu.RLock()
	m := activeMgr
	activeMu.RUnlock()

	switch message {
	case wmTrayCallback:
		ev := uint32(lParam & 0xFFFF)
		switch ev {
		case wmLButtonUp, wmLButtonDblClk:
			if m != nil && m.cb.OnShow != nil {
				go m.cb.OnShow()
			}
		case wmRButtonUp, wmContextMenu:
			if m != nil {
				m.showContextMenu(hwnd)
			}
		}
		return 0

	case wmUserQuit:
		procDestroyWindow.Call(hwnd)
		return 0

	case wmDestroy:
		procPostQuitMessage.Call(0)
		return 0
	}

	ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(message), wParam, lParam)
	return ret
}

func (m *Manager) showContextMenu(hwnd uintptr) {
	menu, _, _ := procCreatePopupMenu.Call()
	if menu == 0 {
		return
	}
	defer procDestroyMenu.Call(menu)

	showText, _ := syscall.UTF16PtrFromString("显示 TokenPulse")
	watchLabel := "暂停实时监听"
	if m.cb.IsWatching != nil && !m.cb.IsWatching() {
		watchLabel = "恢复实时监听"
	}
	watchText, _ := syscall.UTF16PtrFromString(watchLabel)
	quitText, _ := syscall.UTF16PtrFromString("退出 TokenPulse")

	procAppendMenuW.Call(menu, mfString, cmdShowWindow, uintptr(unsafe.Pointer(showText)))
	procAppendMenuW.Call(menu, mfString, cmdToggleWatch, uintptr(unsafe.Pointer(watchText)))
	procAppendMenuW.Call(menu, mfSeparator, 0, 0)
	procAppendMenuW.Call(menu, mfString, cmdQuitApp, uintptr(unsafe.Pointer(quitText)))

	var pt point
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	procSetForegroundWindow.Call(hwnd)

	cmd, _, _ := procTrackPopupMenu.Call(
		menu,
		tpmLeftAlign|tpmBottomAlign|tpmRightButton|tpmReturnCmd,
		uintptr(pt.x),
		uintptr(pt.y),
		0,
		hwnd,
		0,
	)

	switch cmd {
	case cmdShowWindow:
		if m.cb.OnShow != nil {
			go m.cb.OnShow()
		}
	case cmdToggleWatch:
		if m.cb.OnToggleWatch != nil {
			go m.cb.OnToggleWatch()
		}
	case cmdQuitApp:
		if m.cb.OnQuit != nil {
			go m.cb.OnQuit()
		}
	}
}
