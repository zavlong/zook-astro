package empires

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// DiplomacyIntelOptions carries optional star-chart & active sensor sharing toggles.
type DiplomacyIntelOptions struct {
	ShareStarCharts *bool `json:"shareStarCharts,omitempty"`
	ShareSensors    *bool `json:"shareSensors,omitempty"`
}

// ProposeDiplomacy declares unilateral status (war/rival/neutral) or opens a
// pending proposal for cooperative treaties (nap/defensive_pact/federation).
func (s *Service) ProposeDiplomacy(ctx context.Context, actor contracts.Principal, galaxyID, fromEmpireID, toEmpireID, status string) (DiplomacyTreaty, error) {
	return s.ProposeDiplomacyWithIntel(ctx, actor, galaxyID, fromEmpireID, toEmpireID, status, DiplomacyIntelOptions{})
}

// ProposeDiplomacyWithIntel opens or updates a treaty with optional intel sharing flags.
func (s *Service) ProposeDiplomacyWithIntel(ctx context.Context, actor contracts.Principal, galaxyID, fromEmpireID, toEmpireID, status string, intel DiplomacyIntelOptions) (DiplomacyTreaty, error) {
	if !actor.IsAuthenticated() {
		return DiplomacyTreaty{}, ErrUnauthorized
	}
	normStatus, ok := NormalizeDiplomacyStatus(status)
	if !ok {
		return DiplomacyTreaty{}, fmt.Errorf("%w: invalid diplomacy status %q", ErrBadRequest, status)
	}
	empA, empB, err := CanonicalEmpirePair(fromEmpireID, toEmpireID)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	fromEmp, found, err := s.store.GetEmpire(ctx, scope, fromEmpireID)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	if !found || fromEmp.GalaxyID != galaxyID {
		return DiplomacyTreaty{}, ErrNotFound
	}
	if !canMutateEmpire(actor, fromEmp) {
		return DiplomacyTreaty{}, ErrForbidden
	}
	if toEmp, toFound, err := s.store.GetEmpire(ctx, scope, toEmpireID); err != nil {
		return DiplomacyTreaty{}, err
	} else if !toFound || toEmp.GalaxyID != galaxyID {
		return DiplomacyTreaty{}, ErrNotFound
	}

	existing, hasExisting, err := s.store.GetDiplomacy(ctx, scope, galaxyID, empA, empB)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	curStatus := DiplomacyNeutral
	if hasExisting && existing.Status != "" {
		curStatus = existing.Status
	}

	treaty := DiplomacyTreaty{
		GalaxyID:           galaxyID,
		EmpireAID:          empA,
		EmpireBID:          empB,
		ProposedByEmpireID: fromEmpireID,
		ShareStarCharts:    existing.ShareStarCharts,
		ShareSensors:       existing.ShareSensors,
	}
	if RequiresMutualConsent(normStatus) {
		treaty.Status = curStatus
		treaty.ProposalStatus = ProposalPending
		treaty.ProposedStatus = normStatus
		if intel.ShareStarCharts != nil {
			treaty.ShareStarCharts = *intel.ShareStarCharts
		}
		if intel.ShareSensors != nil {
			treaty.ShareSensors = *intel.ShareSensors
		}
	} else {
		treaty.Status = normStatus
		treaty.ProposalStatus = ProposalActive
		treaty.ProposedStatus = ""
		if normStatus == DiplomacyWar || normStatus == DiplomacyRival {
			treaty.ShareStarCharts = false
			treaty.ShareSensors = false
		} else {
			if intel.ShareStarCharts != nil {
				treaty.ShareStarCharts = *intel.ShareStarCharts
			}
			if intel.ShareSensors != nil {
				treaty.ShareSensors = *intel.ShareSensors
			}
		}
	}

	saved, err := s.store.UpsertDiplomacy(ctx, scope, treaty)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	s.publish(ctx, EventDiplomacyUpdated, galaxyID, fromEmp.OrgID, actor.UserID, saved)
	return saved, nil
}

// RespondDiplomacy accepts or rejects a pending treaty proposal as the counterparty.
func (s *Service) RespondDiplomacy(ctx context.Context, actor contracts.Principal, galaxyID, responderEmpireID, otherEmpireID string, accept bool) (DiplomacyTreaty, error) {
	return s.RespondDiplomacyWithIntel(ctx, actor, galaxyID, responderEmpireID, otherEmpireID, accept, DiplomacyIntelOptions{})
}

// RespondDiplomacyWithIntel accepts or rejects a pending treaty with optional intel toggles.
func (s *Service) RespondDiplomacyWithIntel(ctx context.Context, actor contracts.Principal, galaxyID, responderEmpireID, otherEmpireID string, accept bool, intel DiplomacyIntelOptions) (DiplomacyTreaty, error) {
	if !actor.IsAuthenticated() {
		return DiplomacyTreaty{}, ErrUnauthorized
	}
	empA, empB, err := CanonicalEmpirePair(responderEmpireID, otherEmpireID)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	respEmp, found, err := s.store.GetEmpire(ctx, scope, responderEmpireID)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	if !found || respEmp.GalaxyID != galaxyID {
		return DiplomacyTreaty{}, ErrNotFound
	}
	if !canMutateEmpire(actor, respEmp) {
		return DiplomacyTreaty{}, ErrForbidden
	}
	cur, exists, err := s.store.GetDiplomacy(ctx, scope, galaxyID, empA, empB)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	if !exists || cur.ProposalStatus != ProposalPending || cur.ProposedStatus == "" {
		return DiplomacyTreaty{}, fmt.Errorf("%w: no pending diplomacy proposal found", ErrNotFound)
	}
	if cur.ProposedByEmpireID == responderEmpireID && !actor.IsPlatformAdmin() {
		return DiplomacyTreaty{}, fmt.Errorf("%w: proposing empire cannot accept its own treaty", ErrForbidden)
	}

	if accept {
		cur.Status = cur.ProposedStatus
		cur.ProposalStatus = ProposalActive
		cur.ProposedStatus = ""
		if intel.ShareStarCharts != nil {
			cur.ShareStarCharts = *intel.ShareStarCharts
		}
		if intel.ShareSensors != nil {
			cur.ShareSensors = *intel.ShareSensors
		}
		if cur.Status == DiplomacyFederation {
			cur.ShareSensors = true
		}
	} else {
		cur.ProposalStatus = ProposalRejected
		cur.ProposedStatus = ""
	}
	saved, err := s.store.UpsertDiplomacy(ctx, scope, cur)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	s.publish(ctx, EventDiplomacyUpdated, galaxyID, respEmp.OrgID, actor.UserID, saved)
	return saved, nil
}

// UpdateDiplomacyIntel toggles star-chart and active sensor sharing between two empires.
func (s *Service) UpdateDiplomacyIntel(ctx context.Context, actor contracts.Principal, galaxyID, fromEmpireID, toEmpireID string, intel DiplomacyIntelOptions) (DiplomacyTreaty, error) {
	if !actor.IsAuthenticated() {
		return DiplomacyTreaty{}, ErrUnauthorized
	}
	if intel.ShareStarCharts == nil && intel.ShareSensors == nil {
		return DiplomacyTreaty{}, fmt.Errorf("%w: shareStarCharts or shareSensors is required", ErrBadRequest)
	}
	empA, empB, err := CanonicalEmpirePair(fromEmpireID, toEmpireID)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	fromEmp, found, err := s.store.GetEmpire(ctx, scope, fromEmpireID)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	if !found || fromEmp.GalaxyID != galaxyID {
		return DiplomacyTreaty{}, ErrNotFound
	}
	if !canMutateEmpire(actor, fromEmp) {
		return DiplomacyTreaty{}, ErrForbidden
	}
	if toEmp, toFound, err := s.store.GetEmpire(ctx, scope, toEmpireID); err != nil {
		return DiplomacyTreaty{}, err
	} else if !toFound || toEmp.GalaxyID != galaxyID {
		return DiplomacyTreaty{}, ErrNotFound
	}

	cur, exists, err := s.store.GetDiplomacy(ctx, scope, galaxyID, empA, empB)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	if !exists {
		cur = DiplomacyTreaty{
			GalaxyID:           galaxyID,
			EmpireAID:          empA,
			EmpireBID:          empB,
			Status:             DiplomacyNeutral,
			ProposedByEmpireID: fromEmpireID,
			ProposalStatus:     ProposalActive,
		}
	}
	if cur.Status == DiplomacyWar && ((intel.ShareStarCharts != nil && *intel.ShareStarCharts) || (intel.ShareSensors != nil && *intel.ShareSensors)) {
		return DiplomacyTreaty{}, fmt.Errorf("%w: cannot enable intel sharing while at war", ErrConflict)
	}
	if intel.ShareStarCharts != nil {
		cur.ShareStarCharts = *intel.ShareStarCharts
	}
	if intel.ShareSensors != nil {
		cur.ShareSensors = *intel.ShareSensors
	}
	if cur.Status == DiplomacyFederation {
		cur.ShareSensors = true
	}

	saved, err := s.store.UpsertDiplomacy(ctx, scope, cur)
	if err != nil {
		return DiplomacyTreaty{}, err
	}
	s.publish(ctx, EventDiplomacyUpdated, galaxyID, fromEmp.OrgID, actor.UserID, saved)
	return saved, nil
}

// ListIntelPartners returns sorted partner empire IDs sharing star charts and/or
// live sensors with empireID in galaxyID. Active federations imply effective sensor sharing.
func (s *Service) ListIntelPartners(ctx context.Context, galaxyID, empireID string) (starChartPartnerEmpireIDs []string, sensorPartnerEmpireIDs []string, err error) {
	galaxyID = strings.TrimSpace(galaxyID)
	empireID = strings.TrimSpace(empireID)
	if galaxyID == "" || empireID == "" {
		return []string{}, []string{}, nil
	}
	treaties, err := s.store.ListDiplomacy(ctx, TenantScope{GalaxyID: galaxyID, IsAdmin: true}, galaxyID)
	if err != nil {
		return nil, nil, err
	}

	chartSet := make(map[string]struct{})
	sensorSet := make(map[string]struct{})
	for _, t := range treaties {
		if t.Status == DiplomacyWar {
			continue
		}
		var other string
		if t.EmpireAID == empireID {
			other = t.EmpireBID
		} else if t.EmpireBID == empireID {
			other = t.EmpireAID
		} else {
			continue
		}
		isFed := t.Status == DiplomacyFederation && t.ProposalStatus == ProposalActive
		if t.ShareStarCharts || isFed {
			chartSet[other] = struct{}{}
		}
		if t.ShareSensors || isFed {
			sensorSet[other] = struct{}{}
		}
	}

	return sortedSetKeys(chartSet), sortedSetKeys(sensorSet), nil
}

// ListIntelPartnersForUser resolves star-chart partner user IDs and active sensor
// partner empire IDs for all empires owned by userID in galaxyID (Fog-of-War bridge).
func (s *Service) ListIntelPartnersForUser(ctx context.Context, galaxyID, userID string) (chartPartnerUserIDs []string, sensorPartnerEmpireIDs []string, err error) {
	galaxyID = strings.TrimSpace(galaxyID)
	userID = strings.TrimSpace(userID)
	if galaxyID == "" || userID == "" {
		return []string{}, []string{}, nil
	}
	scope := TenantScope{UserID: userID, GalaxyID: galaxyID, IsAdmin: true}
	allEmpires, err := s.store.ListEmpires(ctx, scope, galaxyID)
	if err != nil {
		return nil, nil, err
	}
	empireByID := make(map[string]Empire, len(allEmpires))
	ownEmpireIDs := make([]string, 0)
	for _, e := range allEmpires {
		empireByID[e.ID] = e
		if e.OwnerUserID == userID {
			ownEmpireIDs = append(ownEmpireIDs, e.ID)
		}
	}
	if len(ownEmpireIDs) == 0 {
		return []string{}, []string{}, nil
	}

	chartUserSet := make(map[string]struct{})
	sensorEmpSet := make(map[string]struct{})
	for _, eid := range ownEmpireIDs {
		chartEmps, sensorEmps, err := s.ListIntelPartners(ctx, galaxyID, eid)
		if err != nil {
			return nil, nil, err
		}
		for _, partnerEmpID := range chartEmps {
			if partner, ok := empireByID[partnerEmpID]; ok && partner.OwnerUserID != "" && partner.OwnerUserID != userID {
				chartUserSet[partner.OwnerUserID] = struct{}{}
			}
		}
		for _, partnerEmpID := range sensorEmps {
			sensorEmpSet[partnerEmpID] = struct{}{}
		}
	}
	return sortedSetKeys(chartUserSet), sortedSetKeys(sensorEmpSet), nil
}

func sortedSetKeys(set map[string]struct{}) []string {
	if len(set) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// ListDiplomacy returns all bilateral treaties for a galaxy.
func (s *Service) ListDiplomacy(ctx context.Context, actor contracts.Principal, galaxyID string) ([]DiplomacyTreaty, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListDiplomacy(ctx, scopeFromPrincipal(actor, galaxyID), strings.TrimSpace(galaxyID))
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []DiplomacyTreaty{}, nil
	}
	return list, nil
}

// ExportBackup builds a JSON backup compatible with frontend empireExporter.ts.
func (s *Service) ExportBackup(ctx context.Context, actor contracts.Principal, galaxyID string) (ExportBackup, error) {
	list, err := s.ListEmpires(ctx, actor, galaxyID)
	if err != nil {
		return ExportBackup{}, err
	}
	backup := ExportBackup{
		Version:                  1,
		Sectors:                  make(map[string][]ExportEmpire),
		LastActiveEmpireBySector: make(map[string]string),
		AutoSeededSectors:        make(map[string]bool),
		ExportedAt:               time.Now().UTC(),
	}
	for _, emp := range list {
		exp := ExportEmpire{
			ID:                 emp.ID,
			Name:               emp.Name,
			Color:              emp.ColorHex,
			Phenotype:          emp.Phenotype,
			Government:         emp.GovernmentType,
			Ethics:             emp.Ethics,
			HomeworldSystemID:  emp.HomeworldSystemID,
			HomeworldName:      emp.HomeworldName,
			HomeworldCoord:     emp.HomeworldCoord,
			HomeworldPlanetKey: emp.HomeworldPlanetKey,
			ClaimedSystemIDs:   emp.ClaimedSystemIDs,
			ClaimedPlanetKeys:  emp.ClaimedPlanetKeys,
			PlanetDesignations: emp.PlanetDesignations,
			IsAI:               emp.IsAI,
			CreatedAt:          emp.CreatedAt.UnixMilli(),
		}
		backup.Sectors[emp.GalaxyID] = append(backup.Sectors[emp.GalaxyID], exp)
		if _, ok := backup.LastActiveEmpireBySector[emp.GalaxyID]; !ok {
			backup.LastActiveEmpireBySector[emp.GalaxyID] = emp.ID
		}
		backup.AutoSeededSectors[emp.GalaxyID] = true
	}
	return backup, nil
}

// ImportBackup imports an empireExporter.ts JSON backup into the caller's tenant.
func (s *Service) ImportBackup(ctx context.Context, actor contracts.Principal, backup ExportBackup) ([]Empire, []string, error) {
	if !actor.IsAuthenticated() {
		return nil, nil, ErrUnauthorized
	}
	if len(backup.Sectors) == 0 {
		return nil, nil, fmt.Errorf("%w: backup sectors map is empty", ErrBadRequest)
	}
	imported := make([]Empire, 0)
	warnings := make([]string, 0)

	for galaxyID, sectorEmpires := range backup.Sectors {
		for _, item := range sectorEmpires {
			govType := "democracy"
			switch g := item.Government.(type) {
			case string:
				if strings.TrimSpace(g) != "" {
					govType = strings.TrimSpace(g)
				}
			case map[string]any:
				if idStr, ok := g["id"].(string); ok && strings.TrimSpace(idStr) != "" {
					govType = strings.TrimSpace(idStr)
				}
			}
			emp, err := s.CreateEmpire(ctx, actor, CreateEmpireInput{
				GalaxyID:           galaxyID,
				Name:               item.Name,
				ColorHex:           item.Color,
				Phenotype:          item.Phenotype,
				GovernmentType:     govType,
				Ethics:             item.Ethics,
				HomeworldSystemID:  item.HomeworldSystemID,
				HomeworldName:      item.HomeworldName,
				HomeworldCoord:     item.HomeworldCoord,
				HomeworldPlanetKey: item.HomeworldPlanetKey,
				IsAI:               item.IsAI,
			})
			if err != nil {
				warnings = append(warnings, fmt.Sprintf("empire %q skipped: %v", item.Name, err))
				continue
			}
			for _, sysID := range item.ClaimedSystemIDs {
				if _, cErr := s.ClaimSystem(ctx, actor, galaxyID, emp.ID, sysID, ""); cErr != nil {
					var conflict *ClaimConflictError
					if errors.As(cErr, &conflict) {
						warnings = append(warnings, fmt.Sprintf("system %s already claimed by %s", sysID, conflict.CurrentEmpireID))
					}
				}
			}
			for _, pk := range item.ClaimedPlanetKeys {
				des := item.PlanetDesignations[pk]
				if _, cErr := s.ClaimPlanet(ctx, actor, galaxyID, emp.ID, "", pk, des); cErr != nil {
					var conflict *ClaimConflictError
					if errors.As(cErr, &conflict) {
						warnings = append(warnings, fmt.Sprintf("planet %s already claimed by %s", pk, conflict.CurrentEmpireID))
					}
				}
			}
			hydrated, _ := s.GetEmpire(ctx, actor, galaxyID, emp.ID)
			imported = append(imported, hydrated)
		}
	}
	return imported, warnings, nil
}
