package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	// Pin Phase 1 core dependencies so `go mod tidy` preserves them in go.mod/go.sum.
	_ "github.com/google/uuid"
	_ "github.com/jackc/pgx/v5"
	_ "golang.org/x/crypto/bcrypt"
)

func TestHealthEndpoint(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()

	newMux().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}

	var got healthResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("failed to decode health json: %v", err)
	}
	if got.Status != "ok" || got.Service != "zookastro-backend" {
		t.Fatalf("unexpected health payload: %+v", got)
	}
}
