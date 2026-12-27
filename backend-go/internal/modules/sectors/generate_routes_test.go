package sectors

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/sector"
	"github.com/zookastro/backend-go/internal/middleware"
)

func TestGenerateSectorRoutes(t *testing.T) {
	mux := http.NewServeMux()
	svc := NewService(NewMemoryStore(), nil)
	RegisterRoutes(mux, svc, nil)

	// 1. POST /api/sectors/generate (stateless, unauthenticated)
	req := httptest.NewRequest(http.MethodPost, "/api/sectors/generate", bytes.NewBufferString(`{"seed":4289,"columns":10,"rows":10,"density":0.38}`))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/sectors/generate status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var grid sector.SectorHexGridData
	if err := json.Unmarshal(rec.Body.Bytes(), &grid); err != nil {
		t.Fatalf("unmarshal sector grid: %v", err)
	}
	if grid.Stats.TotalHexes != 100 || grid.Stats.TotalStars != 19 || grid.Stats.HyperlaneCount != 45 {
		t.Fatalf("unexpected sector stats: %+v", grid.Stats)
	}

	// 2. POST /api/sectors/generate-3d
	req3d := httptest.NewRequest(http.MethodPost, "/api/sectors/generate-3d", bytes.NewBufferString(`{"starCount":10,"morphology":"cluster","seed":4289}`))
	rec3d := httptest.NewRecorder()
	mux.ServeHTTP(rec3d, req3d)
	if rec3d.Code != http.StatusOK {
		t.Fatalf("POST /api/sectors/generate-3d status = %d, body = %s", rec3d.Code, rec3d.Body.String())
	}
	var resp3d struct {
		Stars []sector.StarSystem3D `json:"stars"`
	}
	if err := json.Unmarshal(rec3d.Body.Bytes(), &resp3d); err != nil || len(resp3d.Stars) != 10 {
		t.Fatalf("unexpected generate-3d response: err=%v len=%d", err, len(resp3d.Stars))
	}

	// 3. POST /api/sectors/generate-empires
	empBody := `{"sectorConfig":{"seed":9042,"columns":10,"rows":10,"density":0.5}}`
	reqEmp := httptest.NewRequest(http.MethodPost, "/api/sectors/generate-empires", bytes.NewBufferString(empBody))
	recEmp := httptest.NewRecorder()
	mux.ServeHTTP(recEmp, reqEmp)
	if recEmp.Code != http.StatusOK {
		t.Fatalf("POST /api/sectors/generate-empires status = %d, body = %s", recEmp.Code, recEmp.Body.String())
	}

	// 4. POST /api/sectors/recompute-system (star_calc + greenhouse + planetary_nebula + invalid mode)
	starBody := `{"mode":"star_calc","star":{"label":"A","mass":1.0},"sysAge":4.6,"sysFeh":0.0}`
	reqStar := httptest.NewRequest(http.MethodPost, "/api/sectors/recompute-system", bytes.NewBufferString(starBody))
	recStar := httptest.NewRecorder()
	mux.ServeHTTP(recStar, reqStar)
	if recStar.Code != http.StatusOK {
		t.Fatalf("recompute star_calc status = %d, body = %s", recStar.Code, recStar.Body.String())
	}

	ghBody := `{"mode":"greenhouse","pressureBar":1.013,"gases":{"N2":0.7808,"O2":0.2095,"CO2":0.0004},"teq":255,"grav":1.0}`
	reqGH := httptest.NewRequest(http.MethodPost, "/api/sectors/recompute-system", bytes.NewBufferString(ghBody))
	recGH := httptest.NewRecorder()
	mux.ServeHTTP(recGH, reqGH)
	if recGH.Code != http.StatusOK {
		t.Fatalf("recompute greenhouse status = %d, body = %s", recGH.Code, recGH.Body.String())
	}

	pnBody := `{"mode":"planetary_nebula","stars":[{"label":"A","category":"White Dwarf","spectralType":"DA3","mass":0.65}],"seedInput":"PN-TEST-WD-RING","chance":1.0}`
	reqPN := httptest.NewRequest(http.MethodPost, "/api/sectors/recompute-system", bytes.NewBufferString(pnBody))
	recPN := httptest.NewRecorder()
	mux.ServeHTTP(recPN, reqPN)
	if recPN.Code != http.StatusOK {
		t.Fatalf("recompute planetary_nebula status = %d, body = %s", recPN.Code, recPN.Body.String())
	}

	badReq := httptest.NewRequest(http.MethodPost, "/api/sectors/recompute-system", bytes.NewBufferString(`{"mode":"nope"}`))
	badRec := httptest.NewRecorder()
	mux.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid mode, got %d", badRec.Code)
	}
}

func TestGenerateSectorCacheGzipAndSingleflight(t *testing.T) {
	mux := http.NewServeMux()
	svc := NewService(NewMemoryStore(), nil)
	RegisterRoutes(mux, svc, nil)
	handler := middleware.Gzip(mux)

	body := `{"seed":4289,"columns":10,"rows":10,"density":0.38,"compact":true,"includeEmpires":true}`

	// 1. First request (gzip) -> MISS, valid single-compressed gzip payload.
	req1 := httptest.NewRequest(http.MethodPost, "/api/sectors/generate", bytes.NewBufferString(body))
	req1.Header.Set("Accept-Encoding", "gzip")
	rec1 := httptest.NewRecorder()
	handler.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("req1 status = %d", rec1.Code)
	}
	if got := rec1.Header().Get("X-Sector-Cache"); got != "MISS" {
		t.Fatalf("req1 X-Sector-Cache = %q, want MISS", got)
	}
	if got := rec1.Header().Get("Content-Encoding"); got != "gzip" {
		t.Fatalf("req1 Content-Encoding = %q, want gzip", got)
	}
	gzr, err := gzip.NewReader(bytes.NewReader(rec1.Body.Bytes()))
	if err != nil {
		t.Fatalf("gzip reader failed (possible double compression): %v", err)
	}
	unzipped, err := io.ReadAll(gzr)
	_ = gzr.Close()
	if err != nil {
		t.Fatalf("read unzipped body: %v", err)
	}
	var grid1 sector.SectorHexGridData
	if err := json.Unmarshal(unzipped, &grid1); err != nil {
		t.Fatalf("unmarshal unzipped: %v", err)
	}
	if grid1.Stats.TotalStars != 19 {
		t.Fatalf("unexpected stars: %d", grid1.Stats.TotalStars)
	}

	// 2. Second request (non-gzip) -> HIT, raw JSON matching unzipped payload.
	req2 := httptest.NewRequest(http.MethodPost, "/api/sectors/generate", bytes.NewBufferString(body))
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, req2)
	if got := rec2.Header().Get("X-Sector-Cache"); got != "HIT" {
		t.Fatalf("req2 X-Sector-Cache = %q, want HIT", got)
	}
	if got := rec2.Header().Get("Content-Encoding"); got != "" {
		t.Fatalf("req2 unexpected Content-Encoding = %q", got)
	}
	if !bytes.Equal(rec2.Body.Bytes(), unzipped) {
		t.Fatalf("cached raw JSON does not match unzipped gzip payload")
	}

	// 3. Concurrent requests for a fresh key -> singleflight safe under -race.
	coldBody := `{"seed":9042,"columns":10,"rows":10,"density":0.35,"compact":true,"fast":true}`
	var wg sync.WaitGroup
	errs := make(chan string, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r := httptest.NewRequest(http.MethodPost, "/api/sectors/generate", bytes.NewBufferString(coldBody))
			r.Header.Set("Accept-Encoding", "gzip")
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != http.StatusOK {
				errs <- "bad status"
				return
			}
			gr, err := gzip.NewReader(bytes.NewReader(w.Body.Bytes()))
			if err != nil {
				errs <- "bad gzip"
				return
			}
			_, err = io.ReadAll(gr)
			_ = gr.Close()
			if err != nil {
				errs <- "read err"
			}
		}()
	}
	wg.Wait()
	close(errs)
	for msg := range errs {
		t.Fatalf("concurrent request failed: %s", msg)
	}
}
