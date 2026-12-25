package telemetry

import (
	"bufio"
	"math"
	"net"
	"net/http"
	"runtime"
	"runtime/metrics"
	"sort"
	"strings"
	"time"
)

type statusWriter struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.status = code
		w.wroteHeader = true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.status = http.StatusOK
		w.wroteHeader = true
	}
	return w.ResponseWriter.Write(b)
}

func (w *statusWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (w *statusWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	if h, ok := w.ResponseWriter.(http.Hijacker); ok {
		return h.Hijack()
	}
	return nil, nil, http.ErrNotSupported
}

func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// CollectRuntimeDiagnostics inspects Go 1.24 goroutine, heap, stack, and GC metrics.
func CollectRuntimeDiagnostics(startedAt time.Time) GoRuntimeStats {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)

	var lastPauseMs float64
	if ms.NumGC > 0 {
		lastIdx := (ms.NumGC + 255) % 256
		lastPauseMs = round2(float64(ms.PauseNs[lastIdx]) / 1e6)
	}

	var liveObjMB float64
	sample := [1]metrics.Sample{{Name: heapObjectsMetric}}
	metrics.Read(sample[:])
	if sample[0].Value.Kind() == metrics.KindUint64 {
		liveObjMB = round2(float64(sample[0].Value.Uint64()) / (1024.0 * 1024.0))
	}

	uptime := int64(time.Since(startedAt).Seconds())
	if uptime < 0 {
		uptime = 0
	}

	return GoRuntimeStats{
		GoVersion:     runtime.Version(),
		NumCPU:        runtime.NumCPU(),
		Goroutines:    runtime.NumGoroutine(),
		UptimeSec:     uptime,
		HeapAllocMB:   round2(float64(ms.HeapAlloc) / (1024.0 * 1024.0)),
		HeapInuseMB:   round2(float64(ms.HeapInuse) / (1024.0 * 1024.0)),
		HeapSysMB:     round2(float64(ms.HeapSys) / (1024.0 * 1024.0)),
		StackInUseMB:  round2(float64(ms.StackInuse) / (1024.0 * 1024.0)),
		LiveObjectsMB: liveObjMB,
		NumGC:         ms.NumGC,
		LastGCPauseMs: lastPauseMs,
	}
}

// NormalizePath collapses UUIDs, numeric IDs, ZK-\d+ ticket numbers, and prefixed tokens into `{id}`.
func NormalizePath(rawPath string) string {
	p := strings.TrimSpace(rawPath)
	if q := strings.IndexAny(p, "?#"); q >= 0 {
		p = p[:q]
	}
	trimmed := strings.Trim(p, "/")
	if trimmed == "" {
		return "/"
	}
	parts := strings.Split(trimmed, "/")
	out := make([]string, 0, len(parts))
	for _, seg := range parts {
		if seg == "" {
			continue
		}
		if isDynamicPathSegment(seg) {
			out = append(out, "{id}")
		} else {
			out = append(out, seg)
		}
	}
	if len(out) == 0 {
		return "/"
	}
	return "/" + strings.Join(out, "/")
}

func isDynamicPathSegment(seg string) bool {
	if seg == "{id}" || seg == ":id" || isDigits(seg) {
		return true
	}
	upper := strings.ToUpper(seg)
	if strings.HasPrefix(upper, "ZK-") && isDigits(upper[3:]) {
		return true
	}
	for _, pfx := range []string{"tkt-", "msg-", "usr-", "org-", "gal-", "sub-"} {
		if strings.HasPrefix(strings.ToLower(seg), pfx) && len(seg) > len(pfx)+4 {
			return true
		}
	}
	if len(seg) == 36 && seg[8] == '-' && seg[13] == '-' && seg[18] == '-' && seg[23] == '-' {
		return true
	}
	return len(seg) >= 24 && strings.ContainsAny(seg, "0123456789")
}

func isDigits(s string) bool {
	if len(s) == 0 {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

func percentile(vals []float64, pct float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	cp := make([]float64, len(vals))
	copy(cp, vals)
	sort.Float64s(cp)
	idx := int(math.Ceil((pct/100.0)*float64(len(cp)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(cp) {
		idx = len(cp) - 1
	}
	return round2(cp[idx])
}

func round2(v float64) float64 {
	return math.Round(v*100.0) / 100.0
}
