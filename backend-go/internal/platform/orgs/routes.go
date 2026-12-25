package orgs

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

// CallerIdentity is the minimal caller info extracted from an authenticated request.
type CallerIdentity struct {
	UserID       string
	PlatformRole string
}

// IdentityExtractor resolves the authenticated caller from an HTTP request.
type IdentityExtractor func(r *http.Request) (CallerIdentity, bool)

// RegisterRoutes mounts /api/orgs/* and /api/shares/* onto a stdlib http.ServeMux.
func (s *Service) RegisterRoutes(mux *http.ServeMux, extract IdentityExtractor) {
	mux.HandleFunc("POST /api/orgs", s.requireCaller(extract, s.handleCreateOrg))
	mux.HandleFunc("GET /api/orgs", s.requireCaller(extract, s.handleListOrgs))
	mux.HandleFunc("GET /api/orgs/{orgId}", s.requireCaller(extract, s.handleGetOrg))
	mux.HandleFunc("PATCH /api/orgs/{orgId}", s.requireCaller(extract, s.handleUpdateOrg))
	mux.HandleFunc("DELETE /api/orgs/{orgId}", s.requireCaller(extract, s.handleDeleteOrg))

	mux.HandleFunc("POST /api/orgs/{orgId}/invite", s.requireCaller(extract, s.handleRotateInvite))
	mux.HandleFunc("POST /api/orgs/join", s.requireCaller(extract, s.handleJoinByCode))

	mux.HandleFunc("GET /api/orgs/{orgId}/members", s.requireCaller(extract, s.handleListMembers))
	mux.HandleFunc("PATCH /api/orgs/{orgId}/members/{userId}", s.requireCaller(extract, s.handleUpdateMemberRole))
	mux.HandleFunc("DELETE /api/orgs/{orgId}/members/{userId}", s.requireCaller(extract, s.handleRemoveMember))

	mux.HandleFunc("POST /api/shares", s.requireCaller(extract, s.handleCreateShare))
	mux.HandleFunc("GET /api/shares/{token}", s.handleResolveShare)
	mux.HandleFunc("DELETE /api/shares/{shareId}", s.requireCaller(extract, s.handleRevokeShare))
}

func (s *Service) requireCaller(
	extract IdentityExtractor,
	fn func(http.ResponseWriter, *http.Request, CallerIdentity),
) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if extract == nil {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		caller, ok := extract(r)
		if !ok || strings.TrimSpace(caller.UserID) == "" {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		fn(w, r, caller)
	}
}

func (s *Service) handleCreateOrg(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	var body struct {
		Name       string `json:"name"`
		Kind       string `json:"kind"`
		MaxMembers int    `json:"maxMembers"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	org, err := s.CreateOrg(r.Context(), caller.UserID, body.Name, body.Kind, body.MaxMembers)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"org": org})
}

func (s *Service) handleListOrgs(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	list, err := s.ListOrgsForUser(r.Context(), caller.UserID)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	if list == nil {
		list = []Org{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"orgs": list})
}

func (s *Service) handleGetOrg(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	org, err := s.GetOrg(r.Context(), caller.UserID, caller.PlatformRole, r.PathValue("orgId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"org": org})
}

func (s *Service) handleUpdateOrg(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	var body struct {
		Name       string `json:"name"`
		MaxMembers int    `json:"maxMembers"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	org, err := s.UpdateOrg(r.Context(), caller.UserID, caller.PlatformRole, r.PathValue("orgId"), body.Name, body.MaxMembers)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"org": org})
}

func (s *Service) handleDeleteOrg(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	if err := s.DeleteOrg(r.Context(), caller.UserID, caller.PlatformRole, r.PathValue("orgId")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handleRotateInvite(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	code, err := s.RotateInviteCode(r.Context(), caller.UserID, caller.PlatformRole, r.PathValue("orgId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"inviteCode": code})
}

func (s *Service) handleJoinByCode(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	var body struct {
		InviteCode string `json:"inviteCode"`
		Role       string `json:"role"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	org, mem, err := s.JoinByInviteCode(r.Context(), caller.UserID, body.InviteCode, body.Role)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"org": org, "member": mem})
}

func (s *Service) handleListMembers(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	members, err := s.ListMembers(r.Context(), caller.UserID, caller.PlatformRole, r.PathValue("orgId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	if members == nil {
		members = []OrgMember{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": members})
}

func (s *Service) handleUpdateMemberRole(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	var body struct {
		Role string `json:"role"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	mem, err := s.UpdateMemberRole(
		r.Context(),
		caller.UserID,
		caller.PlatformRole,
		r.PathValue("orgId"),
		r.PathValue("userId"),
		body.Role,
	)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"member": mem})
}

func (s *Service) handleRemoveMember(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	err := s.RemoveMember(
		r.Context(),
		caller.UserID,
		caller.PlatformRole,
		r.PathValue("orgId"),
		r.PathValue("userId"),
	)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handleCreateShare(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	var body struct {
		OrgID        string `json:"orgId"`
		ResourceType string `json:"resourceType"`
		ResourceID   string `json:"resourceId"`
		Label        string `json:"label"`
		TTLHours     int    `json:"ttlHours"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	var ttl time.Duration
	if body.TTLHours > 0 {
		ttl = time.Duration(body.TTLHours) * time.Hour
	}
	created, err := s.CreateGuestShare(
		r.Context(),
		caller.UserID,
		caller.PlatformRole,
		body.OrgID,
		body.ResourceType,
		body.ResourceID,
		body.Label,
		ttl,
	)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Service) handleResolveShare(w http.ResponseWriter, r *http.Request) {
	share, err := s.ResolveGuestShare(r.Context(), r.PathValue("token"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "invalid_share", ErrInvalidShare.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"share":    share,
		"readOnly": true,
	})
}

func (s *Service) handleRevokeShare(w http.ResponseWriter, r *http.Request, caller CallerIdentity) {
	if err := s.RevokeGuestShare(r.Context(), caller.UserID, caller.PlatformRole, r.PathValue("shareId")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func writeDomainErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrConflict), errors.Is(err, ErrOrgFull), errors.Is(err, ErrLastOwner):
		writeErr(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, ErrOrgSuspended):
		writeErr(w, http.StatusForbidden, "org_suspended", err.Error())
	default:
		writeErr(w, http.StatusBadRequest, "bad_request", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("empty body")
	}
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}
