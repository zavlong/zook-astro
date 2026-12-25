package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	// Pin Phase 1 core dependencies so `go mod tidy` preserves them in go.mod/go.sum.
	_ "github.com/google/uuid"
	_ "github.com/jackc/pgx/v5"
	_ "golang.org/x/crypto/bcrypt"

	"github.com/zookastro/backend-go/internal/config"
	"github.com/zookastro/backend-go/internal/httpapi"
)

func TestHealthEndpoint(t *testing.T) {
	cfg, err := config.LoadFromLookup(func(string) string { return "" })
	if err != nil {
		t.Fatalf("config load failed: %v", err)
	}
	apiSrv, err := httpapi.New(context.Background(), cfg, httpapi.WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer apiSrv.Close()

	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()

	apiSrv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}

	var got httpapi.HealthResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("failed to decode health json: %v", err)
	}
	if got.Status != "ok" || got.Service != "zookastro-backend" {
		t.Fatalf("unexpected health payload: %+v", got)
	}
}
