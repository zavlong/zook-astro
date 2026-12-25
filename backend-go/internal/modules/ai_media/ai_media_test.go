package ai_media

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

type stubSecrets struct {
	vals map[string]string
}

func (s *stubSecrets) GetSecret(_ context.Context, key string) string {
	if s == nil {
		return ""
	}
	if v, ok := s.vals[key]; ok {
		return v
	}
	return s.vals[strings.ToUpper(key)]
}

func (s *stubSecrets) IsConfigured(key string) bool {
	return s.GetSecret(context.Background(), key) != ""
}

type stubQuota struct {
	mu           sync.Mutex
	blockReserve bool
	reserves     int
	commits      int
	refunds      int
	usage        []contracts.AIUsageRecord
}

func (q *stubQuota) GetStatus(_ context.Context, subjectID string) (contracts.QuotaStatus, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	return contracts.QuotaStatus{
		SubjectID:      subjectID,
		LimitUnits:     100,
		UsedUnits:      q.commits,
		RemainingUnits: 100 - q.commits,
		BudgetCapUSD:   25.0,
		BudgetState:    contracts.BudgetStateOK,
		UpdatedAt:      time.Now().UTC(),
	}, nil
}

func (q *stubQuota) GrantCredits(_ context.Context, subjectID, _ string, _ int, _ float64, _ string) (contracts.QuotaStatus, error) {
	return q.GetStatus(context.Background(), subjectID)
}

func (q *stubQuota) Reserve(_ context.Context, req contracts.QuotaReserveRequest) (contracts.QuotaReservation, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.blockReserve {
		return contracts.QuotaReservation{}, errors.New("budget cap reached (100%)")
	}
	q.reserves++
	return contracts.QuotaReservation{
		ReservationID: "res-" + uuid.NewString(),
		SubjectID:     req.SubjectID,
		Operation:     req.Operation,
		Model:         req.Model,
		ReservedUnits: req.Units,
		ReservedUSD:   req.EstimatedUSD,
		BudgetState:   contracts.BudgetStateOK,
		CreatedAt:     time.Now().UTC(),
	}, nil
}

func (q *stubQuota) Commit(_ context.Context, _ string, _ int, _ float64) (contracts.QuotaStatus, error) {
	q.mu.Lock()
	q.commits++
	q.mu.Unlock()
	return q.GetStatus(context.Background(), "")
}

func (q *stubQuota) Refund(_ context.Context, _ string, _ string) (contracts.QuotaStatus, error) {
	q.mu.Lock()
	q.refunds++
	q.mu.Unlock()
	return q.GetStatus(context.Background(), "")
}

func (q *stubQuota) RecordAIUsage(_ context.Context, rec contracts.AIUsageRecord) error {
	q.mu.Lock()
	q.usage = append(q.usage, rec)
	q.mu.Unlock()
	return nil
}

func TestPromptSynthesizersSpeciesAndSurface(t *testing.T) {
	pBar := 1.2
	spParams := SpeciesPromptParams{
		Species: SpeciesSpec{
			Kingdom:            "Fungi",
			CommonName:         "Amber Veilcap",
			ScientificName:     "Velumycota aurantia",
			GrowthForm:         "tiered fan-like bracket cluster",
			FormCategory:       "Saprotrophic Bracket",
			StructuralPolymer:  "chitin-melanin cross-linked matrix",
			PigmentName:        "Carotenoid Amber",
			PigmentColorHex:    "#d97706",
			ReproductionMethod: "ballistospore gill discharge",
			AverageHeightM:     0.45,
			AverageSpreadM:     0.8,
			NativeBiomeNames:   []string{"Twilight Cloud Forest", "Basalt Ravines"},
			Adaptations:        []string{"UV-reflective cap cuticle", "hygroscopic gills"},
		},
		PlanetName:  "Kepler-442b",
		StarTeff:    4400,
		GravityG:    1.3,
		PressureBar: &pBar,
		SolventKey:  "H2O",
		Style:       SpeciesStyleBotanicalPlate,
	}

	plate, style, aspect := BuildSpeciesImagePrompt(spParams)
	if style != SpeciesStyleBotanicalPlate || aspect != "3:4" {
		t.Fatalf("unexpected botanical plate meta: %q / %q", style, aspect)
	}
	if !strings.Contains(plate, "extraterrestrial fungus (Xenomycota)") || !strings.Contains(plate, "vintage aged cream parchment paper") {
		t.Fatalf("botanical plate prompt missing expected phrasing: %s", plate)
	}

	spParams.Style = SpeciesStylePhotorealisticField
	field, style, aspect := BuildSpeciesImagePrompt(spParams)
	if style != SpeciesStylePhotorealisticField || aspect != "1:1" {
		t.Fatalf("unexpected field meta: %q / %q", style, aspect)
	}
	if !strings.Contains(field, "orange K-dwarf star") || !strings.Contains(field, "National Geographic high-detail macro nature photograph") {
		t.Fatalf("field prompt missing expected phrasing: %s", field)
	}

	elev := 2450.0
	tempK := 120.0
	liq := 45.0
	cld := 60.0
	surfParams := SurfacePromptParams{
		PlanetName:        "Titan-Prime",
		PlanetClass:       "Methane World",
		BiomeName:         "Cryo-Hydrocarbon Basin",
		ElevationMeters:   &elev,
		TemperatureK:      &tempK,
		PressureBar:       &pBar,
		SolventKey:        "methane",
		LiquidCoveragePct: &liq,
		CloudCoveragePct:  &cld,
		HasBiosphere:      true,
		HostStarTeff:      3100,
		IsTidallyLocked:   true,
	}
	for _, st := range []string{SurfaceStyleLandscape16x9, SurfaceStyleFirstPerson4x3, SurfaceStyleOrbitalPanoramic} {
		surfParams.Style = st
		prompt, gotStyle, _ := BuildPlanetSurfaceImagePrompt(surfParams)
		if gotStyle != st {
			t.Fatalf("style mismatch: got %q want %q", gotStyle, st)
		}
		if !strings.Contains(prompt, "Titan-Prime") || !strings.Contains(prompt, "methane-ethane") || !strings.Contains(prompt, "Tidally locked world") {
			t.Fatalf("surface prompt (%s) missing key telemetry: %s", st, prompt)
		}
	}
}

func TestAIMediaSandboxCacheQuotaAndSecurity(t *testing.T) {
	bus := eventbus.New()
	var emitted []string
	bus.Subscribe("ai_media.*", func(_ context.Context, evt eventbus.Event) {
		emitted = append(emitted, evt.Type)
	})

	quota := &stubQuota{}
	secrets := &stubSecrets{vals: map[string]string{
		"together_api_key": "tgp" + "_v1_super_secret_should_never_leak",
	}}
	mod := NewModule(NewMemoryStore(), ServiceOptions{
		Provider: ProviderConfig{SandboxMode: true},
	})
	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register ai_media module: %v", err)
	}
	mux := http.NewServeMux()
	reg.Mount(mux, core.Deps{Bus: bus, Secrets: secrets, Quota: quota, AIUsage: quota})

	alice := contracts.Principal{UserID: uuid.NewString(), Email: "alice@zook.astro", PlatformRole: contracts.RoleUser}
	bob := contracts.Principal{UserID: uuid.NewString(), Email: "bob@zook.astro", PlatformRole: contracts.RoleUser}

	// 1. GET /api/ai-media/config exposes models + quota and ZERO secrets
	reqCfg := httptest.NewRequest(http.MethodGet, "/api/ai-media/config", nil)
	reqCfg = reqCfg.WithContext(contracts.WithPrincipal(reqCfg.Context(), alice))
	recCfg := httptest.NewRecorder()
	mux.ServeHTTP(recCfg, reqCfg)
	if recCfg.Code != http.StatusOK {
		t.Fatalf("GET config status = %d", recCfg.Code)
	}
	if strings.Contains(recCfg.Body.String(), "tgp" + "_v1_super_secret") {
		t.Fatalf("config endpoint leaked secret!")
	}
	var cfgResp ConfigResponse
	_ = json.Unmarshal(recCfg.Body.Bytes(), &cfgResp)
	if len(cfgResp.Models) != 2 || cfgResp.Quota == nil || !cfgResp.SandboxMode {
		t.Fatalf("unexpected config response: %+v", cfgResp)
	}

	// 2. Reject any client-supplied API keys
	badPayload := []byte(`{"prompt":"alien forest","apiKey":"sk-client-injected"}`)
	reqBad := httptest.NewRequest(http.MethodPost, "/api/ai-media/generate", bytes.NewReader(badPayload))
	reqBad = reqBad.WithContext(contracts.WithPrincipal(reqBad.Context(), alice))
	recBad := httptest.NewRecorder()
	mux.ServeHTTP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest || !strings.Contains(recBad.Body.String(), "client_api_keys_forbidden") {
		t.Fatalf("expected 400 client_api_keys_forbidden, got %d: %s", recBad.Code, recBad.Body.String())
	}

	// 3. First generate -> sandbox-mock SVG + Reserve & Commit + AIUsage recorded
	genBody, _ := json.Marshal(GenerateRequest{
		Prompt:      "Crystalline kelp forest beneath an orange K-dwarf sun",
		Model:       ModelFluxSchnell,
		AspectRatio: "16:9",
	})
	reqGen1 := httptest.NewRequest(http.MethodPost, "/api/ai-media/generate", bytes.NewReader(genBody))
	reqGen1 = reqGen1.WithContext(contracts.WithPrincipal(reqGen1.Context(), alice))
	recGen1 := httptest.NewRecorder()
	mux.ServeHTTP(recGen1, reqGen1)
	if recGen1.Code != http.StatusOK {
		t.Fatalf("POST generate #1 status = %d, body = %s", recGen1.Code, recGen1.Body.String())
	}
	var res1 GenerateResponse
	_ = json.Unmarshal(recGen1.Body.Bytes(), &res1)
	if res1.Cached || res1.Provider != ProviderSandboxMock || !strings.HasPrefix(res1.ImageURL, "data:image/svg+xml;base64,") {
		t.Fatalf("unexpected sandbox response: %+v", res1)
	}
	if quota.reserves != 1 || quota.commits != 1 || len(quota.usage) != 1 {
		t.Fatalf("expected 1 reserve, 1 commit, 1 usage; got %d/%d/%d", quota.reserves, quota.commits, len(quota.usage))
	}

	// 4. Repeat generate -> cache hit WITHOUT re-charging quota!
	reqGen2 := httptest.NewRequest(http.MethodPost, "/api/ai-media/generate", bytes.NewReader(genBody))
	reqGen2 = reqGen2.WithContext(contracts.WithPrincipal(reqGen2.Context(), alice))
	recGen2 := httptest.NewRecorder()
	mux.ServeHTTP(recGen2, reqGen2)
	if recGen2.Code != http.StatusOK {
		t.Fatalf("POST generate #2 status = %d", recGen2.Code)
	}
	var res2 GenerateResponse
	_ = json.Unmarshal(recGen2.Body.Bytes(), &res2)
	if !res2.Cached || res2.ImageURL != res1.ImageURL {
		t.Fatalf("expected deterministic cache hit, got cached=%v", res2.Cached)
	}
	if quota.reserves != 1 || quota.commits != 1 {
		t.Fatalf("cache hit must not re-charge quota! reserves=%d commits=%d", quota.reserves, quota.commits)
	}

	// 5. History is tenant-isolated (Alice sees 1 item, Bob sees 0)
	reqHistA := httptest.NewRequest(http.MethodGet, "/api/ai-media/history", nil)
	reqHistA = reqHistA.WithContext(contracts.WithPrincipal(reqHistA.Context(), alice))
	recHistA := httptest.NewRecorder()
	mux.ServeHTTP(recHistA, reqHistA)
	var histA HistoryResponse
	_ = json.Unmarshal(recHistA.Body.Bytes(), &histA)
	if histA.Count != 1 {
		t.Fatalf("expected Alice history count 1, got %d", histA.Count)
	}

	reqHistB := httptest.NewRequest(http.MethodGet, "/api/ai-media/history", nil)
	reqHistB = reqHistB.WithContext(contracts.WithPrincipal(reqHistB.Context(), bob))
	recHistB := httptest.NewRecorder()
	mux.ServeHTTP(recHistB, reqHistB)
	var histB HistoryResponse
	_ = json.Unmarshal(recHistB.Body.Bytes(), &histB)
	if histB.Count != 0 {
		t.Fatalf("expected Bob history count 0 (tenant isolation), got %d", histB.Count)
	}

	if len(emitted) != 1 || emitted[0] != EventImageGenerated {
		t.Fatalf("expected 1 EventImageGenerated, got %v", emitted)
	}
}

func TestAIMediaLiveProvidersAndQuotaRefundOnFailure(t *testing.T) {
	sampleB64 := base64.StdEncoding.EncodeToString([]byte("fake-jpeg-bytes"))
	var authHeaderSeen string
	failTogether := false

	togetherSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeaderSeen = r.Header.Get("Authorization")
		if failTogether {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(`{"error":{"message":"upstream GPU overloaded"}}`))
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []map[string]string{{"b64_json": sampleB64}},
		})
	}))
	defer togetherSrv.Close()

	geminiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("key") != "AIza-vault-secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"predictions": []map[string]string{{"bytesBase64Encoded": sampleB64, "mimeType": "image/png"}},
		})
	}))
	defer geminiSrv.Close()

	quota := &stubQuota{}
	secrets := &stubSecrets{vals: map[string]string{
		VaultKeyTogether: "tgp_vault_live_key",
		VaultKeyGemini:   "AIza-vault-secret",
	}}
	svc := NewService(NewMemoryStore(), core.Deps{
		Secrets: secrets, Quota: quota, AIUsage: quota,
	}, ServiceOptions{
		Provider: ProviderConfig{
			HTTPClient:       togetherSrv.Client(),
			TogetherEndpoint: togetherSrv.URL,
			GeminiEndpoint:   geminiSrv.URL,
		},
	})
	alice := contracts.Principal{UserID: uuid.NewString(), Email: "alice@zook.astro", PlatformRole: contracts.RoleUser}

	// 1. Live Together AI FLUX call
	resFlux, err := svc.Generate(context.Background(), alice, GenerateRequest{
		Prompt: "Bioluminescent methane archipelago",
		Model:  ModelFluxSchnell,
	})
	if err != nil {
		t.Fatalf("live together generate failed: %v", err)
	}
	if authHeaderSeen != "Bearer tgp_vault_live_key" || resFlux.Provider != ProviderTogether || resFlux.CostUSD != costTogetherFluxSchnellUSD {
		t.Fatalf("unexpected live together result: auth=%q res=%+v", authHeaderSeen, resFlux)
	}

	// 2. Live Gemini Imagen 3 call
	resImg, err := svc.Generate(context.Background(), alice, GenerateRequest{
		Prompt:         "Orbital view of ringworld aurora",
		Model:          ModelImagen3,
		OutputMimeType: "image/png",
	})
	if err != nil {
		t.Fatalf("live imagen-3 generate failed: %v", err)
	}
	if resImg.Provider != ProviderGeminiImagen3 || resImg.MimeType != "image/png" || resImg.CostUSD != costGeminiImagen3USD {
		t.Fatalf("unexpected live imagen-3 result: %+v", resImg)
	}

	// 3. Upstream failure triggers automatic QuotaGuard.Refund!
	failTogether = true
	_, err = svc.Generate(context.Background(), alice, GenerateRequest{
		Prompt: "Prompt that hits overloaded Together worker",
		Model:  ModelFluxSchnell,
	})
	if !errors.Is(err, ErrProviderFailed) {
		t.Fatalf("expected ErrProviderFailed, got %v", err)
	}
	if quota.refunds != 1 {
		t.Fatalf("expected 1 quota refund on upstream failure, got %d", quota.refunds)
	}

	// 4. Budget exceeded blocks generation before touching upstream provider
	quota.blockReserve = true
	_, err = svc.Generate(context.Background(), alice, GenerateRequest{
		Prompt: "Blocked prompt",
		Model:  ModelFluxSchnell,
	})
	if !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("expected ErrQuotaExceeded when reserve fails, got %v", err)
	}
}
