package galaxies

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/galaxy"
)

func TestGenerateGalaxyRoutes(t *testing.T) {
	mux := http.NewServeMux()
	svc := NewService(NewMemoryStore(), nil)
	RegisterRoutes(mux, svc, nil)

	// 1. Stateless POST /api/galaxies/generate (unauthenticated)
	body := `{"seed":4289,"name":"Orion-Perseus Spiral","morphology":"spiral","columns":20,"rows":20}`
	req := httptest.NewRequest(http.MethodPost, "/api/galaxies/generate", bytes.NewBufferString(body))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/galaxies/generate status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var grid galaxy.GalaxyGridData
	if err := json.Unmarshal(rec.Body.Bytes(), &grid); err != nil {
		t.Fatalf("unmarshal galaxy grid: %v", err)
	}
	if grid.Stats.TotalSectors != 400 || grid.Stats.ActiveSectors != 181 || grid.Stats.NebulaCount != 38 {
		t.Fatalf("unexpected generated galaxy stats: %+v", grid.Stats)
	}

	// 2. Invalid bounds -> 400
	badReq := httptest.NewRequest(http.MethodPost, "/api/galaxies/generate", bytes.NewBufferString(`{"columns":999}`))
	badRec := httptest.NewRecorder()
	mux.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid columns, got %d", badRec.Code)
	}

	// 3. Stateless POST /api/galaxies/generate-compact
	cBody := `{"seed":4289,"columns":20,"rows":20,"overallDensityScale":0.25}`
	cReq := httptest.NewRequest(http.MethodPost, "/api/galaxies/generate-compact", bytes.NewBufferString(cBody))
	cRec := httptest.NewRecorder()
	mux.ServeHTTP(cRec, cReq)
	if cRec.Code != http.StatusOK {
		t.Fatalf("POST /api/galaxies/generate-compact status = %d, body = %s", cRec.Code, cRec.Body.String())
	}
	var cResp struct {
		GridData     map[string]any             `json:"gridData"`
		SceneSummary galaxy.CompactSceneSummary `json:"sceneSummary"`
	}
	if err := json.Unmarshal(cRec.Body.Bytes(), &cResp); err != nil {
		t.Fatalf("unmarshal compact response: %v", err)
	}
	if cResp.SceneSummary.WorldRadius <= 0 || len(cResp.SceneSummary.Nodes3D) == 0 {
		t.Fatalf("unexpected compact sceneSummary: %+v", cResp.SceneSummary)
	}
}
