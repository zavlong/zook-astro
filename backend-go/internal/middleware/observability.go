package middleware

import (
	"bufio"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

// LatencyRecorder is the minimal telemetry hook interface implemented by
// platform/telemetry so HTTP latency and error rates are captured with zero
// cross-package coupling.
type LatencyRecorder interface {
	RecordRequest(method, path string, statusCode int, duration time.Duration)
}

// LatencyRecorderFunc adapts a plain function to LatencyRecorder.
type LatencyRecorderFunc func(method, path string, statusCode int, duration time.Duration)

func (f LatencyRecorderFunc) RecordRequest(method, path string, statusCode int, duration time.Duration) {
	f(method, path, statusCode, duration)
}

type statusCaptureWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusCaptureWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusCaptureWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap exposes the underlying http.ResponseWriter so http.ResponseController
// (including RFC6455 WebSocket Hijack and Flush) can traverse statusCaptureWriter.
func (w *statusCaptureWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// Hijack forwards connection hijacking (RFC6455 WebSockets) to the underlying writer.
func (w *statusCaptureWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	if h, ok := w.ResponseWriter.(http.Hijacker); ok {
		return h.Hijack()
	}
	return http.NewResponseController(w.ResponseWriter).Hijack()
}

// RequestIDAndMetrics ensures every request carries an `X-Request-ID` header
// and context value, and reports status + latency to recorder when non-nil.
func RequestIDAndMetrics(recorder LatencyRecorder, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get("X-Request-ID"))
		if reqID == "" || len(reqID) > 128 {
			reqID = uuid.NewString()
		}
		w.Header().Set("X-Request-ID", reqID)
		r = r.WithContext(WithRequestID(r.Context(), reqID))

		start := time.Now()
		sw := &statusCaptureWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)

		if recorder != nil {
			recorder.RecordRequest(r.Method, r.URL.Path, sw.status, time.Since(start))
		}
	})
}
