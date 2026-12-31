package empires

import (
	"net/http"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

func (h *routeHandler) registerSocialRoutes(mux *http.ServeMux) {
	// Alliances CRUD + invite/join + rank management
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/alliances", h.requireAuth(h.handleListAlliances))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/alliances", h.requireAuth(h.handleCreateAlliance))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/alliances/join", h.requireAuth(h.handleJoinAlliance))
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/alliances/{allianceId}", h.requireAuth(h.handleGetAlliance))
	mux.HandleFunc("PATCH /api/galaxies/{galaxyId}/alliances/{allianceId}", h.requireAuth(h.handleUpdateAlliance))
	mux.HandleFunc("DELETE /api/galaxies/{galaxyId}/alliances/{allianceId}", h.requireAuth(h.handleDeleteAlliance))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/alliances/{allianceId}/invite", h.requireAuth(h.handleCreateAllianceInvite))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/alliances/{allianceId}/members", h.requireAuth(h.handleAddAllianceMember))
	mux.HandleFunc("PATCH /api/galaxies/{galaxyId}/alliances/{allianceId}/members/{empireId}/rank", h.requireAuth(h.handleUpdateAllianceMemberRank))
	mux.HandleFunc("DELETE /api/galaxies/{galaxyId}/alliances/{allianceId}/members/{empireId}", h.requireAuth(h.handleRemoveAllianceMember))

	// Bilateral diplomacy treaties & competitive fog intel sharing
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/diplomacy", h.requireAuth(h.handleListDiplomacy))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/diplomacy/propose", h.requireAuth(h.handleProposeDiplomacy))
	mux.HandleFunc("PUT /api/galaxies/{galaxyId}/diplomacy", h.requireAuth(h.handleProposeDiplomacy))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/diplomacy/respond", h.requireAuth(h.handleRespondDiplomacy))
	mux.HandleFunc("PATCH /api/galaxies/{galaxyId}/diplomacy/intel", h.requireAuth(h.handleUpdateDiplomacyIntel))

	// Authoritative economy & stardate turn ticker routes
	h.registerEconomyRoutes(mux)
}

func (h *routeHandler) handleListAlliances(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	list, err := h.svc.ListAlliances(r.Context(), p, r.PathValue("galaxyId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alliances": list})
}

func (h *routeHandler) handleCreateAlliance(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		Tag            string `json:"tag"`
		Name           string `json:"name"`
		LeaderEmpireID string `json:"leaderEmpireId"`
		BannerColor    string `json:"bannerColor"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	a, err := h.svc.CreateAlliance(r.Context(), p, r.PathValue("galaxyId"), body.Tag, body.Name, body.LeaderEmpireID, body.BannerColor)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"alliance": a})
}

func (h *routeHandler) handleGetAlliance(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	a, err := h.svc.GetAlliance(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alliance": a})
}

func (h *routeHandler) handleUpdateAlliance(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		ActorEmpireID string `json:"actorEmpireId"`
		Tag           string `json:"tag"`
		Name          string `json:"name"`
		BannerColor   string `json:"bannerColor"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	a, err := h.svc.UpdateAlliance(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"), body.ActorEmpireID, body.Tag, body.Name, body.BannerColor)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alliance": a})
}

func (h *routeHandler) handleDeleteAlliance(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	actorEmpireID := r.URL.Query().Get("actorEmpireId")
	if err := h.svc.DeleteAlliance(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"), actorEmpireID); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleCreateAllianceInvite(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		ActorEmpireID string `json:"actorEmpireId"`
		AssignedRank  string `json:"assignedRank"`
		TTLHours      int    `json:"ttlHours"`
	}
	_ = decodeOptionalJSON(r, &body)
	token, expiresAt, err := h.svc.CreateAllianceInvite(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"), body.ActorEmpireID, body.AssignedRank, body.TTLHours)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"inviteToken": token,
		"expiresAt":   expiresAt,
	})
}

func (h *routeHandler) handleJoinAlliance(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		EmpireID    string `json:"empireId"`
		InviteToken string `json:"inviteToken"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	a, mem, err := h.svc.JoinAllianceByInvite(r.Context(), p, r.PathValue("galaxyId"), body.EmpireID, body.InviteToken)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alliance": a, "member": mem})
}

func (h *routeHandler) handleAddAllianceMember(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		EmpireID string `json:"empireId"`
		Rank     string `json:"rank"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	a, mem, err := h.svc.AddAllianceMember(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"), body.EmpireID, body.Rank)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"alliance": a, "member": mem})
}

func (h *routeHandler) handleUpdateAllianceMemberRank(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		ActorEmpireID string `json:"actorEmpireId"`
		Rank          string `json:"rank"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	a, mem, err := h.svc.UpdateAllianceMemberRank(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"), body.ActorEmpireID, r.PathValue("empireId"), body.Rank)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alliance": a, "member": mem})
}

func (h *routeHandler) handleRemoveAllianceMember(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	actorEmpireID := r.URL.Query().Get("actorEmpireId")
	if err := h.svc.RemoveAllianceMember(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("allianceId"), actorEmpireID, r.PathValue("empireId")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleListDiplomacy(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	list, err := h.svc.ListDiplomacy(r.Context(), p, r.PathValue("galaxyId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"treaties": list})
}

func (h *routeHandler) handleProposeDiplomacy(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		FromEmpireID    string `json:"fromEmpireId"`
		ToEmpireID      string `json:"toEmpireId"`
		Status          string `json:"status"`
		ShareStarCharts *bool  `json:"shareStarCharts,omitempty"`
		ShareSensors    *bool  `json:"shareSensors,omitempty"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	treaty, err := h.svc.ProposeDiplomacyWithIntel(r.Context(), p, r.PathValue("galaxyId"), body.FromEmpireID, body.ToEmpireID, body.Status, DiplomacyIntelOptions{
		ShareStarCharts: body.ShareStarCharts,
		ShareSensors:    body.ShareSensors,
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"treaty": treaty})
}

func (h *routeHandler) handleRespondDiplomacy(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		ResponderEmpireID string `json:"responderEmpireId"`
		OtherEmpireID     string `json:"otherEmpireId"`
		Accept            bool   `json:"accept"`
		ShareStarCharts   *bool  `json:"shareStarCharts,omitempty"`
		ShareSensors      *bool  `json:"shareSensors,omitempty"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	treaty, err := h.svc.RespondDiplomacyWithIntel(r.Context(), p, r.PathValue("galaxyId"), body.ResponderEmpireID, body.OtherEmpireID, body.Accept, DiplomacyIntelOptions{
		ShareStarCharts: body.ShareStarCharts,
		ShareSensors:    body.ShareSensors,
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"treaty": treaty})
}

func (h *routeHandler) handleUpdateDiplomacyIntel(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		FromEmpireID    string `json:"fromEmpireId"`
		ToEmpireID      string `json:"toEmpireId"`
		ShareStarCharts *bool  `json:"shareStarCharts,omitempty"`
		ShareSensors    *bool  `json:"shareSensors,omitempty"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	treaty, err := h.svc.UpdateDiplomacyIntel(r.Context(), p, r.PathValue("galaxyId"), body.FromEmpireID, body.ToEmpireID, DiplomacyIntelOptions{
		ShareStarCharts: body.ShareStarCharts,
		ShareSensors:    body.ShareSensors,
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"treaty": treaty})
}
