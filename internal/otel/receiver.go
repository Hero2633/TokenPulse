package otel

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const maxOTLPBodyBytes = 4 << 20 // 4 MiB 单包上限，防本机异常进程误发超大报文

// Receiver 是内置的轻量 OTLP/HTTP JSON 接收器，严格仅绑定 127.0.0.1 回环地址。
type Receiver struct {
	mu          sync.Mutex
	store       *SidecarStore
	correlator  *CodexCorrelator
	onIngested  func()
	server      *http.Server
	listener    net.Listener
	port        int
	running     bool
	lastError   string
	notifyTimer *time.Timer
}

// NewReceiver 创建 OTLP/HTTP JSON 接收器实例。
func NewReceiver(store *SidecarStore, onIngested func()) *Receiver {
	return &Receiver{
		store:      store,
		correlator: NewCodexCorrelator(),
		onIngested: onIngested,
	}
}

// Start 在 127.0.0.1:<port> 启动监听。若已运行在相同端口则幂等返回 nil。
func (r *Receiver) Start(port int) error {
	if port < 1024 || port > 65535 {
		port = 43180
	}

	r.mu.Lock()
	if r.running && r.port == port {
		r.mu.Unlock()
		return nil
	}
	r.mu.Unlock()

	// 若之前在别的端口运行，先优雅关闭
	r.Stop()

	addr := fmt.Sprintf("127.0.0.1:%d", port)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		r.mu.Lock()
		r.running = false
		r.port = port
		r.lastError = fmt.Sprintf("本地回环端口 %s 监听失败：%v", addr, err)
		r.mu.Unlock()
		return err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/v1/logs", r.handleLogs)
	mux.HandleFunc("/v1/traces", r.handleTraces)
	mux.HandleFunc("/v1/metrics", r.handleMetrics)
	mux.HandleFunc("/healthz", r.handleHealth)

	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	r.mu.Lock()
	r.listener = ln
	r.server = srv
	r.port = port
	r.running = true
	r.lastError = ""
	r.mu.Unlock()

	go func() {
		serveErr := srv.Serve(ln)
		if serveErr != nil && serveErr != http.ErrServerClosed {
			r.mu.Lock()
			r.running = false
			r.lastError = serveErr.Error()
			r.mu.Unlock()
		}
	}()
	return nil
}

// Stop 优雅关闭 OTLP HTTP 监听服务。
func (r *Receiver) Stop() {
	r.mu.Lock()
	srv := r.server
	if r.notifyTimer != nil {
		r.notifyTimer.Stop()
		r.notifyTimer = nil
	}
	r.server = nil
	r.listener = nil
	r.running = false
	r.mu.Unlock()

	if srv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}
}

// RuntimeState 返回当前接收器的运行状态与错误信息。
func (r *Receiver) RuntimeState() (running bool, port int, lastError string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.running, r.port, r.lastError
}

func (r *Receiver) handleHealth(w http.ResponseWriter, req *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"ok"}`))
}

func (r *Receiver) handleMetrics(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	_, _ = io.Copy(io.Discard, http.MaxBytesReader(w, req.Body, maxOTLPBodyBytes))
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{}`))
}

func (r *Receiver) handleLogs(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	body, err := readOTLPBody(w, req)
	if err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	var payload otlpLogsRequest
	if err := json.Unmarshal(body, &payload); err != nil {
		// 非 JSON 负载（例如客户端误发 protobuf）返回 415 明确告知
		http.Error(w, "expected OTLP/HTTP JSON payload", http.StatusUnsupportedMediaType)
		return
	}

	now := time.Now()
	var samples []MetricSample
	samples = append(samples, ExtractClaudeLogSamples(payload, now)...)
	samples = append(samples, r.correlator.ExtractLogSamples(payload, now)...)

	if added := r.store.Append(samples); added > 0 {
		r.scheduleNotify()
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{}`))
}

func (r *Receiver) handleTraces(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	body, err := readOTLPBody(w, req)
	if err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	var payload otlpTracesRequest
	if err := json.Unmarshal(body, &payload); err != nil {
		http.Error(w, "expected OTLP/HTTP JSON payload", http.StatusUnsupportedMediaType)
		return
	}

	now := time.Now()
	var samples []MetricSample
	samples = append(samples, ExtractClaudeTraceSamples(payload, now)...)
	samples = append(samples, r.correlator.ExtractTraceSamples(payload, now)...)

	if added := r.store.Append(samples); added > 0 {
		r.scheduleNotify()
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{}`))
}

func (r *Receiver) scheduleNotify() {
	if r.onIngested == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.notifyTimer != nil {
		return
	}
	r.notifyTimer = time.AfterFunc(300*time.Millisecond, func() {
		r.mu.Lock()
		r.notifyTimer = nil
		cb := r.onIngested
		r.mu.Unlock()
		if cb != nil {
			cb()
		}
	})
}

func readOTLPBody(w http.ResponseWriter, req *http.Request) ([]byte, error) {
	limited := http.MaxBytesReader(w, req.Body, maxOTLPBodyBytes)
	defer limited.Close()

	var reader io.Reader = limited
	if strings.EqualFold(strings.TrimSpace(req.Header.Get("Content-Encoding")), "gzip") {
		gz, err := gzip.NewReader(limited)
		if err != nil {
			return nil, err
		}
		defer gz.Close()
		reader = io.LimitReader(gz, maxOTLPBodyBytes*4)
	}
	return io.ReadAll(reader)
}
