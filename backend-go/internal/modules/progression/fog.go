package progression

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// IsFogEnabled implements contracts.FogResolver by querying the injected galaxy ruleset lookup.
func (s *Service) IsFogEnabled(ctx context.Context, galaxyID string) bool {
	galID := strings.TrimSpace(galaxyID)
	if galID == "" {
		return false
	}
	s.mu.RLock()
	fn := s.fogEnabledLookup
	s.mu.RUnlock()
	if fn == nil {
		return false
	}
	return fn(ctx, galID)
}

func (s *Service) getIntelPartners(ctx context.Context, galaxyID, userID string) ([]string, []string) {
	s.mu.RLock()
	provider := s.intelPartners
	s.mu.RUnlock()
	if provider == nil || strings.TrimSpace(userID) == "" {
		return nil, nil
	}
	charts, sensors, err := provider.ListIntelPartners(ctx, galaxyID, userID)
	if err != nil {
		return nil, nil
	}
	return charts, sensors
}

func (s *Service) ownedEmpireSet(ctx context.Context, galaxyID, userID string) map[string]bool {
	s.mu.RLock()
	fn := s.empireOwnerLookup
	s.mu.RUnlock()
	out := make(map[string]bool)
	if fn == nil || strings.TrimSpace(userID) == "" {
		return out
	}
	for _, eid := range fn(ctx, galaxyID, userID) {
		if trimmed := strings.TrimSpace(eid); trimmed != "" {
			out[trimmed] = true
		}
	}
	return out
}

func (s *Service) sensorEmpireSet(ctx context.Context, galaxyID, userID string) map[string]bool {
	out := s.ownedEmpireSet(ctx, galaxyID, userID)
	_, sensorPartners := s.getIntelPartners(ctx, galaxyID, userID)
	for _, eid := range sensorPartners {
		if trimmed := strings.TrimSpace(eid); trimmed != "" {
			out[trimmed] = true
		}
	}
	return out
}

// ResolveVisibility implements contracts.FogResolver.
// Resolution hierarchy:
//  1. Fog disabled on galaxy -> FogVisibilityLive
//  2. Own empire or active share_sensors / federation partner -> FogVisibilityLive
//  3. Explored by caller or active share_star_charts partner -> FogVisibilityExplored
//  4. Otherwise -> FogVisibilityFogged
func (s *Service) ResolveVisibility(ctx context.Context, galaxyID, userID, empireID, scopeType, scopeKey, sectorCoord string) contracts.FogVisibility {
	galID := strings.TrimSpace(galaxyID)
	if !s.IsFogEnabled(ctx, galID) {
		return contracts.FogVisibilityLive
	}
	uid := strings.TrimSpace(userID)
	if uid == "" {
		return contracts.FogVisibilityFogged
	}

	targetEmpire := strings.TrimSpace(empireID)
	if targetEmpire != "" {
		if s.sensorEmpireSet(ctx, galID, uid)[targetEmpire] {
			return contracts.FogVisibilityLive
		}
	}

	cleanScopeType := strings.ToLower(strings.TrimSpace(scopeType))
	cleanScopeKey := strings.TrimSpace(scopeKey)
	cleanSector := strings.TrimSpace(sectorCoord)

	if cleanScopeType == "empire" && cleanScopeKey != "" {
		if s.sensorEmpireSet(ctx, galID, uid)[cleanScopeKey] {
			return contracts.FogVisibilityLive
		}
		return contracts.FogVisibilityFogged
	}

	chartPartners, _ := s.getIntelPartners(ctx, galID, uid)
	userIDs := make([]string, 0, 1+len(chartPartners))
	userIDs = append(userIDs, uid)
	for _, p := range chartPartners {
		if trimmed := strings.TrimSpace(p); trimmed != "" && trimmed != uid {
			userIDs = append(userIDs, trimmed)
		}
	}

	records, err := s.store.ListExplorationProgressInternal(ctx, galID, userIDs)
	if err != nil {
		return contracts.FogVisibilityFogged
	}

	// Derive system ID from planet key when checking planet scope.
	parentSystem := ""
	if cleanScopeType == ScopePlanet && cleanScopeKey != "" {
		parentSystem = deriveSystemIDFromPlanetKey(cleanScopeKey)
	}

	for _, rec := range records {
		if cleanScopeType != "" && cleanScopeKey != "" && rec.ScopeType == cleanScopeType && rec.ScopeKey == cleanScopeKey {
			return contracts.FogVisibilityExplored
		}
		if cleanScopeType == ScopeSystem && cleanScopeKey != "" {
			if rec.ScopeType == ScopePlanet && deriveSystemIDFromPlanetKey(rec.ScopeKey) == cleanScopeKey {
				return contracts.FogVisibilityExplored
			}
			if cleanSector != "" && rec.ScopeType == ScopeSector && rec.ScopeKey == cleanSector {
				return contracts.FogVisibilityExplored
			}
		}
		if cleanScopeType == ScopePlanet && parentSystem != "" {
			if rec.ScopeType == ScopeSystem && rec.ScopeKey == parentSystem {
				return contracts.FogVisibilityExplored
			}
			if cleanSector != "" && rec.ScopeType == ScopeSector && rec.ScopeKey == cleanSector {
				return contracts.FogVisibilityExplored
			}
		}
	}

	// Also allow live visibility on systems claimed by own or sensor-linked empires.
	if cleanScopeType == ScopeSystem && cleanScopeKey != "" {
		if s.VisibleSystemIDs(ctx, galID, uid)[cleanScopeKey] {
			return contracts.FogVisibilityLive
		}
	}
	if cleanScopeType == ScopePlanet && parentSystem != "" {
		if s.VisibleSystemIDs(ctx, galID, uid)[parentSystem] {
			return contracts.FogVisibilityLive
		}
	}

	return contracts.FogVisibilityFogged
}

// VisibleSystemIDs implements contracts.FogResolver, returning all system IDs
// scouted by userID or star-chart partners, plus systems claimed by own/sensor empires.
func (s *Service) VisibleSystemIDs(ctx context.Context, galaxyID, userID string) map[string]bool {
	out := make(map[string]bool)
	galID := strings.TrimSpace(galaxyID)
	uid := strings.TrimSpace(userID)
	if galID == "" || uid == "" {
		return out
	}

	chartPartners, _ := s.getIntelPartners(ctx, galID, uid)
	userIDs := make([]string, 0, 1+len(chartPartners))
	userIDs = append(userIDs, uid)
	for _, p := range chartPartners {
		if trimmed := strings.TrimSpace(p); trimmed != "" && trimmed != uid {
			userIDs = append(userIDs, trimmed)
		}
	}

	if records, err := s.store.ListExplorationProgressInternal(ctx, galID, userIDs); err == nil {
		for _, rec := range records {
			switch rec.ScopeType {
			case ScopeSystem:
				out[rec.ScopeKey] = true
			case ScopePlanet:
				if sid := deriveSystemIDFromPlanetKey(rec.ScopeKey); sid != "" {
					out[sid] = true
				}
			}
		}
	}

	s.mu.RLock()
	sysLookup := s.empireSysLookup
	s.mu.RUnlock()
	if sysLookup != nil {
		for eid := range s.sensorEmpireSet(ctx, galID, uid) {
			for _, sid := range sysLookup(ctx, galID, eid) {
				if trimmed := strings.TrimSpace(sid); trimmed != "" {
					out[trimmed] = true
				}
			}
		}
	}
	return out
}

// ShouldDeliverEvent implements contracts.FogResolver for realtime event gating.
func (s *Service) ShouldDeliverEvent(ctx context.Context, galaxyID, userID, targetEmpireID, systemID, sectorCoord string) bool {
	galID := strings.TrimSpace(galaxyID)
	if !s.IsFogEnabled(ctx, galID) {
		return true
	}
	uid := strings.TrimSpace(userID)
	if uid == "" {
		return false
	}

	empID := strings.TrimSpace(targetEmpireID)
	if empID != "" && s.sensorEmpireSet(ctx, galID, uid)[empID] {
		return true
	}

	sysID := strings.TrimSpace(systemID)
	secCoord := strings.TrimSpace(sectorCoord)
	if sysID != "" {
		if s.ResolveVisibility(ctx, galID, uid, empID, ScopeSystem, sysID, secCoord) != contracts.FogVisibilityFogged {
			return true
		}
	}
	if secCoord != "" {
		if s.ResolveVisibility(ctx, galID, uid, empID, ScopeSector, secCoord, secCoord) != contracts.FogVisibilityFogged {
			return true
		}
	}
	return false
}

// RealtimeFogFilter adapts FogResolver directly to realtime.FogFilterFunc so
// both live galaxy broadcasts and Last-Event-ID replays enforce competitive fog.
func (s *Service) RealtimeFogFilter(ctx context.Context, galaxyID, userID string, msg contracts.RealtimeMessage) bool {
	galID := strings.TrimSpace(galaxyID)
	if !s.IsFogEnabled(ctx, galID) {
		return true
	}
	uid := strings.TrimSpace(userID)
	if uid == "" {
		return false
	}
	if strings.TrimSpace(msg.ActorID) != "" && strings.TrimSpace(msg.ActorID) == uid {
		return true
	}
	if !isFogSensitiveEvent(msg.Event) {
		return true
	}
	meta := extractEventFogMeta(msg.Event, msg.Payload)
	return s.ShouldDeliverEvent(ctx, galID, uid, meta.EmpireID, meta.SystemID, meta.SectorCoord)
}

func isFogSensitiveEvent(eventName string) bool {
	ev := strings.ToLower(strings.TrimSpace(eventName))
	switch {
	case strings.HasPrefix(ev, "empire."):
		return true
	case strings.HasPrefix(ev, "sector."):
		return true
	case strings.HasPrefix(ev, "stargen."):
		return true
	case strings.HasPrefix(ev, "surface."):
		return true
	case strings.HasPrefix(ev, "progression."):
		return true
	default:
		return false
	}
}

type eventFogMeta struct {
	EmpireID    string
	SystemID    string
	SectorCoord string
}

func extractEventFogMeta(eventName string, payload any) eventFogMeta {
	var raw struct {
		ID                string `json:"id"`
		EmpireID          string `json:"empireId"`
		SystemID          string `json:"systemId"`
		SystemKey         string `json:"systemKey"`
		PlanetKey         string `json:"planetKey"`
		SectorCoord       string `json:"sectorCoord"`
		Coord             string `json:"coord"`
		HomeworldSystemID string `json:"homeworldSystemId"`
		HomeworldCoord    string `json:"homeworldCoord"`
		TargetKey         string `json:"targetKey"`
		ScopeType         string `json:"scopeType"`
		ScopeKey          string `json:"scopeKey"`
	}
	if payload != nil {
		if b, err := json.Marshal(payload); err == nil {
			_ = json.Unmarshal(b, &raw)
		}
	}

	out := eventFogMeta{
		EmpireID:    strings.TrimSpace(raw.EmpireID),
		SystemID:    firstNonEmptyStr(raw.SystemID, raw.SystemKey, raw.HomeworldSystemID),
		SectorCoord: firstNonEmptyStr(raw.SectorCoord, raw.Coord, raw.HomeworldCoord),
	}
	if out.EmpireID == "" && (eventName == "empire.created" || eventName == "empire.updated" || eventName == "empire.deleted") {
		out.EmpireID = strings.TrimSpace(raw.ID)
	}
	if out.SystemID == "" && strings.TrimSpace(raw.PlanetKey) != "" {
		out.SystemID = deriveSystemIDFromPlanetKey(raw.PlanetKey)
	}
	if out.SystemID == "" && strings.HasPrefix(strings.ToLower(eventName), "sector.") {
		out.SystemID = strings.TrimSpace(raw.TargetKey)
	}
	if out.SystemID == "" && strings.EqualFold(raw.ScopeType, ScopeSystem) {
		out.SystemID = strings.TrimSpace(raw.ScopeKey)
	}
	if out.SectorCoord == "" && strings.EqualFold(raw.ScopeType, ScopeSector) {
		out.SectorCoord = strings.TrimSpace(raw.ScopeKey)
	}
	return out
}

func deriveSystemIDFromPlanetKey(planetKey string) string {
	trimmed := strings.TrimSpace(planetKey)
	if idx := strings.IndexByte(trimmed, ':'); idx > 0 {
		return trimmed[:idx]
	}
	if idx := strings.IndexByte(trimmed, '_'); idx > 0 {
		return trimmed[:idx]
	}
	return trimmed
}

func firstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return ""
}
