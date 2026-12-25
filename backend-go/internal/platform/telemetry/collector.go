package telemetry

import (
	"context"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const (
	ringCapacity      = 16384
	maxTrackedRoutes  = 256
	maxTopRoutes      = 20
	heapObjectsMetric = "/memory/classes/heap/objects:bytes"
)

// Supported latency aggregation windows.
const (
	Window1H  = "1h"
	Window24H = "24h"
	Window7D  = "7d"
)

// ClampWindow canonicalizes a window query string to "1h", "24h", or "7d".
func ClampWindow(raw string) (string, time.Duration) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case Window24H:
		return Window24H, 24 * time.Hour
	case Window7D:
		return Window7D, 7 * 24 * time.Hour
	default:
		return Window1H, time.Hour
	}
}

// RouteStat summarizes HTTP latency (Avg/P95/Max) and error rate for one normalized route.
type RouteStat struct {
	Method       string  `json:"method"`
	Route        string  `json:"route"`
	Count        int64   `json:"count"`
	Errors       int64   `json:"errors"`
	ErrorRatePct float64 `json:"errorRatePct"`
	AvgMs        float64 `json:"avgMs"`
	P95Ms        float64 `json:"p95Ms"`
	MaxMs        float64 `json:"maxMs"`
}

// GoRuntimeStats captures Go 1.24 runtime goroutine, heap, stack, and GC diagnostics.
type GoRuntimeStats struct {
	GoVersion     string  `json:"goVersion"`
	NumCPU        int     `json:"numCpu"`
	Goroutines    int     `json:"goroutines"`
	UptimeSec     int64   `json:"uptimeSec"`
	HeapAllocMB   float64 `json:"heapAllocMb"`
	HeapInuseMB   float64 `json:"heapInuseMb"`
	HeapSysMB     float64 `json:"heapSysMb"`
	StackInUseMB  float64 `json:"stackInUseMb"`
	LiveObjectsMB float64 `json:"liveObjectsMb"`
	NumGC         uint32  `json:"numGc"`
	LastGCPauseMs float64 `json:"lastGcPauseMs"`
}

// LatencyWindowSnapshot reports HTTP latency & error rates filtered to `1h`, `24h`, or `7d`.
type LatencyWindowSnapshot struct {
	Window        string         `json:"window"`
	AppEnv        string         `json:"appEnv"`
	TotalRequests int64          `json:"totalRequests"`
	TotalErrors   int64          `json:"totalErrors"`
	Errors4xx     int64          `json:"errors4xx"`
	Errors5xx     int64          `json:"errors5xx"`
	ErrorRatePct  float64        `json:"errorRatePct"`
	AvgLatencyMs  float64        `json:"avgLatencyMs"`
	P95LatencyMs  float64        `json:"p95LatencyMs"`
	MaxLatencyMs  float64        `json:"maxLatencyMs"`
	TopRoutes     []RouteStat    `json:"topRoutes"`
	Runtime       GoRuntimeStats `json:"runtime"`
	GeneratedAt   time.Time      `json:"generatedAt"`
}

type routeEntry struct {
	method string
	route  string
}

// ringSample is a compact flat value type (zero pointer fields -> zero GC scan overhead).
type ringSample struct {
	tsUnix    int64
	routeIdx  uint16
	status    uint16
	latencyMs float32
	valid     bool
}

// Collector is a low-overhead HTTP route latency ring-buffer and Go 1.24 + PG 16
// diagnostics provider implementing contracts.RouteTelemetryRecorder and
// contracts.SystemHealthProvider.
type Collector struct {
	appEnv    string
	startedAt time.Time

	mu        sync.Mutex
	nowFn     func() time.Time
	ring      [ringCapacity]ringSample
	cursor    int
	count     int
	routeList []routeEntry
	routeIdx  map[routeEntry]uint16

	pgDB   PGQuerier
	pgPool PoolStatReader
}

var (
	_ contracts.RouteTelemetryRecorder = (*Collector)(nil)
	_ contracts.SystemHealthProvider   = (*Collector)(nil)
)

// NewCollector creates a low-overhead HTTP latency ring-buffer Collector.
func NewCollector(appEnv string) *Collector {
	env := strings.ToLower(strings.TrimSpace(appEnv))
	if env == "" {
		env = "development"
	}
	return &Collector{
		appEnv:    env,
		startedAt: time.Now().UTC(),
		nowFn:     func() time.Time { return time.Now().UTC() },
		routeList: make([]routeEntry, 0, 64),
		routeIdx:  make(map[routeEntry]uint16, 64),
	}
}

// SetClock overrides the internal clock (intended for deterministic window unit tests).
func (c *Collector) SetClock(fn func() time.Time) {
	if c == nil || fn == nil {
		return
	}
	c.mu.Lock()
	c.nowFn = fn
	c.mu.Unlock()
}

// AttachPostgres attaches optional PG 16 query and pool handles for SystemHealthSnapshot.
func (c *Collector) AttachPostgres(db PGQuerier, pool PoolStatReader) {
	if c == nil {
		return
	}
	c.mu.Lock()
	c.pgDB = db
	c.pgPool = pool
	c.mu.Unlock()
}

// Middleware wraps an http.Handler and records per-route status & latency into the ring buffer.
func (c *Collector) Middleware(next http.Handler) http.Handler {
	if next == nil {
		next = http.NotFoundHandler()
	}
	if c == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		durMs := float64(time.Since(start).Microseconds()) / 1000.0
		c.RecordRequest(r.Method, r.URL.Path, sw.status, durMs)
	})
}

// RecordRequest implements contracts.RouteTelemetryRecorder.
func (c *Collector) RecordRequest(method, rawPath string, status int, latencyMs float64) {
	if c == nil {
		return
	}
	c.mu.Lock()
	now := c.nowFn()
	c.mu.Unlock()
	c.RecordRequestAt(now, method, rawPath, status, latencyMs)
}

// RecordRequestAt appends one timestamped HTTP sample into the ring buffer.
func (c *Collector) RecordRequestAt(ts time.Time, method, rawPath string, status int, latencyMs float64) {
	if c == nil {
		return
	}
	if latencyMs < 0 {
		latencyMs = 0
	}
	m := strings.ToUpper(strings.TrimSpace(method))
	if m == "" {
		m = http.MethodGet
	}
	if status <= 0 {
		status = http.StatusOK
	}
	norm := NormalizePath(rawPath)
	rk := routeEntry{method: m, route: norm}

	c.mu.Lock()
	idx, ok := c.routeIdx[rk]
	if !ok {
		if len(c.routeList) >= maxTrackedRoutes {
			overflow := routeEntry{method: m, route: "/*"}
			if oIdx, oOK := c.routeIdx[overflow]; oOK {
				idx = oIdx
			} else {
				idx = uint16(len(c.routeList))
				c.routeList = append(c.routeList, overflow)
				c.routeIdx[overflow] = idx
			}
		} else {
			idx = uint16(len(c.routeList))
			c.routeList = append(c.routeList, rk)
			c.routeIdx[rk] = idx
		}
	}

	c.ring[c.cursor] = ringSample{
		tsUnix:    ts.UTC().Unix(),
		routeIdx:  idx,
		status:    uint16(status),
		latencyMs: float32(latencyMs),
		valid:     true,
	}
	c.cursor = (c.cursor + 1) % ringCapacity
	if c.count < ringCapacity {
		c.count++
	}
	c.mu.Unlock()
}

// Snapshot computes Avg/P95/Max latency, error rate, top routes, and Go 1.24 runtime
// diagnostics for the requested window ("1h", "24h", or "7d").
func (c *Collector) Snapshot(window string) LatencyWindowSnapshot {
	winLabel, dur := ClampWindow(window)
	rt := CollectRuntimeDiagnostics(time.Now().UTC())
	if c == nil {
		return LatencyWindowSnapshot{
			Window:      winLabel,
			AppEnv:      "development",
			TopRoutes:   []RouteStat{},
			Runtime:     rt,
			GeneratedAt: time.Now().UTC(),
		}
	}

	c.mu.Lock()
	now := c.nowFn().UTC()
	cutoff := now.Add(-dur).Unix()
	routes := make([]routeEntry, len(c.routeList))
	copy(routes, c.routeList)

	samples := make([]ringSample, 0, c.count)
	for i := 0; i < ringCapacity; i++ {
		s := c.ring[i]
		if s.valid && s.tsUnix >= cutoff && s.tsUnix <= now.Unix()+60 {
			samples = append(samples, s)
		}
	}
	startedAt := c.startedAt
	appEnv := c.appEnv
	c.mu.Unlock()

	rt = CollectRuntimeDiagnostics(startedAt)
	if sec := int64(now.Sub(startedAt).Seconds()); sec >= 0 {
		rt.UptimeSec = sec
	}

	type acc struct {
		entry  routeEntry
		count  int64
		errors int64
		sumMs  float64
		maxMs  float64
		lats   []float64
	}
	perRoute := make(map[uint16]*acc)
	allLats := make([]float64, 0, len(samples))

	var totReq, err4xx, err5xx int64
	var sumLat, maxLat float64

	for _, s := range samples {
		lat := float64(s.latencyMs)
		totReq++
		sumLat += lat
		if lat > maxLat {
			maxLat = lat
		}
		allLats = append(allLats, lat)

		is4xx := s.status >= 400 && s.status < 500
		is5xx := s.status >= 500
		if is4xx {
			err4xx++
		}
		if is5xx {
			err5xx++
		}

		ra := perRoute[s.routeIdx]
		if ra == nil {
			var re routeEntry
			if int(s.routeIdx) < len(routes) {
				re = routes[s.routeIdx]
			}
			ra = &acc{entry: re}
			perRoute[s.routeIdx] = ra
		}
		ra.count++
		if is4xx || is5xx {
			ra.errors++
		}
		ra.sumMs += lat
		if lat > ra.maxMs {
			ra.maxMs = lat
		}
		ra.lats = append(ra.lats, lat)
	}

	routeStats := make([]RouteStat, 0, len(perRoute))
	for _, ra := range perRoute {
		var avg, errPct float64
		if ra.count > 0 {
			avg = round2(ra.sumMs / float64(ra.count))
			errPct = round2((float64(ra.errors) / float64(ra.count)) * 100.0)
		}
		routeStats = append(routeStats, RouteStat{
			Method:       ra.entry.method,
			Route:        ra.entry.route,
			Count:        ra.count,
			Errors:       ra.errors,
			ErrorRatePct: errPct,
			AvgMs:        avg,
			P95Ms:        percentile(ra.lats, 95),
			MaxMs:        round2(ra.maxMs),
		})
	}
	sort.Slice(routeStats, func(i, j int) bool {
		if routeStats[i].Count != routeStats[j].Count {
			return routeStats[i].Count > routeStats[j].Count
		}
		return routeStats[i].Route < routeStats[j].Route
	})
	if len(routeStats) > maxTopRoutes {
		routeStats = routeStats[:maxTopRoutes]
	}

	totErr := err4xx + err5xx
	var avgLat, errRate float64
	if totReq > 0 {
		avgLat = round2(sumLat / float64(totReq))
		errRate = round2((float64(totErr) / float64(totReq)) * 100.0)
	}

	return LatencyWindowSnapshot{
		Window:        winLabel,
		AppEnv:        appEnv,
		TotalRequests: totReq,
		TotalErrors:   totErr,
		Errors4xx:     err4xx,
		Errors5xx:     err5xx,
		ErrorRatePct:  errRate,
		AvgLatencyMs:  avgLat,
		P95LatencyMs:  percentile(allLats, 95),
		MaxLatencyMs:  round2(maxLat),
		TopRoutes:     routeStats,
		Runtime:       rt,
		GeneratedAt:   now,
	}
}

// SystemHealthSnapshot implements contracts.SystemHealthProvider.
func (c *Collector) SystemHealthSnapshot(ctx context.Context, window string) (any, error) {
	c.mu.Lock()
	db := c.pgDB
	pool := c.pgPool
	c.mu.Unlock()
	return BuildSystemHealthReport(ctx, c, db, pool, window), nil
}
