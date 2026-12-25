package tickets

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

func TestTicketsLifecycleCategoriesAndStrictInternalNoteStripping(t *testing.T) {
	svc := NewService(NewMemoryStore(), nil)
	mux := http.NewServeMux()
	RegisterRoutes(mux, svc, nil)

	alice := contracts.Principal{UserID: "usr-alice", Email: "alice@zook.astro", DisplayName: "Alice"}
	bob := contracts.Principal{UserID: "usr-bob", Email: "bob@zook.astro", DisplayName: "Bob"}
	admin := contracts.Principal{UserID: "usr-admin", Email: "ops@zook.astro", PlatformRole: contracts.RoleOpsSupport}

	// 1. Validate all 6 allowed categories.
	allCategories := []string{
		CategoryGalaxyBug,
		CategoryMultiplayer,
		CategoryBilling,
		CategoryAIMedia,
		CategoryAccount,
		CategoryFeatureIdea,
	}
	for _, cat := range allCategories {
		if !IsValidCategory(cat) {
			t.Fatalf("expected category %q to be valid", cat)
		}
	}

	// Reject unknown category with 400.
	badReq := httptest.NewRequest(http.MethodPost, "/api/tickets", strings.NewReader(`{"category":"invalid_cat","subject":"Broken star"}`))
	badReq = badReq.WithContext(contracts.WithPrincipal(badReq.Context(), alice))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, badReq)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid category, got %d", rec.Code)
	}

	// 2. Create a valid galaxy_bug ticket via HTTP.
	createBody := `{"category":"galaxy_bug","priority":"high","subject":"Binary Roche lobe overflow NaN","description":"Seed 4242 produces NaN eccentricity."}`
	req := httptest.NewRequest(http.MethodPost, "/api/tickets", strings.NewReader(createBody))
	req = req.WithContext(contracts.WithPrincipal(req.Context(), alice))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/tickets failed: %d %s", rec.Code, rec.Body.String())
	}

	var createdResp struct {
		Ticket Ticket `json:"ticket"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createdResp)
	tktID := createdResp.Ticket.ID
	if createdResp.Ticket.Status != StatusOpen || createdResp.Ticket.Priority != PriorityHigh {
		t.Fatalf("unexpected created ticket: %+v", createdResp.Ticket)
	}

	// 3. Cross-tenant isolation: Bob cannot read Alice's ticket (403 Forbidden).
	bobReq := httptest.NewRequest(http.MethodGet, "/api/tickets/"+tktID, nil)
	bobReq = bobReq.WithContext(contracts.WithPrincipal(bobReq.Context(), bob))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, bobReq)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-user access, got %d", rec.Code)
	}

	// 4. Admin posts BOTH an internal note (`is_internal_note=true`) AND a public reply!
	secretInternalText := "INTERNAL_OPS_SECRET_NOTE_DO_NOT_LEAK_TO_USER_9911"
	_, _, err := svc.AdminReplyTicket(context.Background(), admin, tktID, secretInternalText, true)
	if err != nil {
		t.Fatalf("AdminReplyTicket internal: %v", err)
	}
	_, _, err = svc.AdminReplyTicket(context.Background(), admin, tktID, "We reproduced seed 4242 and patched the solver!", false)
	if err != nil {
		t.Fatalf("AdminReplyTicket public: %v", err)
	}

	// Admin view MUST include all 3 messages (opening + internal note + public reply).
	adminTkt, adminMsgs, err := svc.AdminGetTicket(context.Background(), tktID)
	if err != nil || len(adminMsgs) != 3 || adminTkt.Status != StatusInProgress {
		t.Fatalf("expected 3 admin messages & in_progress status, got len=%d status=%s err=%v", len(adminMsgs), adminTkt.Status, err)
	}

	// 5. CRITICAL SECURITY CHECK: User HTTP GET /api/tickets/{id} and GET /api/tickets
	// MUST strictly strip `is_internal_note=true` and hide internal message counts!
	getReq := httptest.NewRequest(http.MethodGet, "/api/tickets/"+tktID, nil)
	getReq = getReq.WithContext(contracts.WithPrincipal(getReq.Context(), alice))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, getReq)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/tickets/{id} failed: %d", rec.Code)
	}
	rawBody := rec.Body.String()
	if strings.Contains(rawBody, secretInternalText) || strings.Contains(rawBody, "isInternalNote") {
		t.Fatalf("SECURITY VIOLATION: user ticket serializer leaked internal note or field! Body: %s", rawBody)
	}
	var detailResp struct {
		Ticket   Ticket            `json:"ticket"`
		Messages []UserMessageView `json:"messages"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &detailResp)
	if len(detailResp.Messages) != 2 || detailResp.Ticket.MessageCount != 2 {
		t.Fatalf("expected exactly 2 public messages, got len=%d count=%d", len(detailResp.Messages), detailResp.Ticket.MessageCount)
	}

	// 6. Malicious user tries to inject `"isInternalNote": true` via POST /api/tickets/{id}/messages.
	wsStatus := StatusWaitingOnUser
	_, _ = svc.AdminUpdateTicket(context.Background(), admin, tktID, contracts.TicketPatch{Status: &wsStatus})

	replyReq := httptest.NewRequest(http.MethodPost, "/api/tickets/"+tktID+"/messages",
		strings.NewReader(`{"body":"Confirmed fixed on my galaxy!","isInternalNote":true}`))
	replyReq = replyReq.WithContext(contracts.WithPrincipal(replyReq.Context(), alice))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, replyReq)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/tickets/{id}/messages failed: %d %s", rec.Code, rec.Body.String())
	}

	// Verify user reply reopened waiting_on_user -> open and was stored with IsInternalNote=false.
	afterTkt, afterMsgs, _ := svc.AdminGetTicket(context.Background(), tktID)
	if afterTkt.Status != StatusOpen || afterMsgs[len(afterMsgs)-1].IsInternalNote {
		t.Fatalf("expected status=open and IsInternalNote=false on user reply, got status=%s internal=%v",
			afterTkt.Status, afterMsgs[len(afterMsgs)-1].IsInternalNote)
	}
}
