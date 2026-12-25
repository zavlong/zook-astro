package sectors

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/sector"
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
