package empires

import (
	"context"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// SetFogResolver attaches an optional competitive FogResolver used to redact
// unscouted rival claims, homeworlds, and colony designations on read paths.
func (s *Service) SetFogResolver(resolver contracts.FogResolver) {
	s.mu.Lock()
	s.fogResolver = resolver
	s.mu.Unlock()
}

func (s *Service) getFogResolver() contracts.FogResolver {
	s.mu.RLock()
	r := s.fogResolver
	s.mu.RUnlock()
	return r
}

func (s *Service) redactEmpiresForActor(ctx context.Context, actor contracts.Principal, list []Empire) []Empire {
	resolver := s.getFogResolver()
	if resolver == nil || len(list) == 0 || actor.IsPlatformAdmin() {
		return list
	}
	out := make([]Empire, len(list))
	for i, emp := range list {
		out[i] = redactSingleEmpire(ctx, resolver, actor, emp)
	}
	return out
}

func (s *Service) redactEmpireForActor(ctx context.Context, actor contracts.Principal, emp Empire) Empire {
	resolver := s.getFogResolver()
	if resolver == nil || actor.IsPlatformAdmin() {
		return emp
	}
	return redactSingleEmpire(ctx, resolver, actor, emp)
}

func redactSingleEmpire(ctx context.Context, resolver contracts.FogResolver, actor contracts.Principal, emp Empire) Empire {
	galID := strings.TrimSpace(emp.GalaxyID)
	if galID == "" || !resolver.IsFogEnabled(ctx, galID) {
		return emp
	}
	// Own empire always has full live visibility.
	if emp.OwnerUserID != "" && emp.OwnerUserID == actor.UserID {
		return emp
	}
	// Active share_sensors / federation ally grants live telemetry.
	if resolver.ResolveVisibility(ctx, galID, actor.UserID, emp.ID, "empire", emp.ID, "") == contracts.FogVisibilityLive {
		return emp
	}

	redacted := emp
	visibleSystems := make([]string, 0, len(emp.ClaimedSystemIDs))
	visibleSystemSet := make(map[string]bool)
	for _, sid := range emp.ClaimedSystemIDs {
		if resolver.ResolveVisibility(ctx, galID, actor.UserID, emp.ID, "system", sid, "") != contracts.FogVisibilityFogged {
			visibleSystems = append(visibleSystems, sid)
			visibleSystemSet[sid] = true
		}
	}
	redacted.ClaimedSystemIDs = visibleSystems

	visiblePlanets := make([]string, 0, len(emp.ClaimedPlanetKeys))
	visiblePlanetSet := make(map[string]bool)
	for _, pKey := range emp.ClaimedPlanetKeys {
		sysID := ParseSystemIDFromPlanetKey(pKey)
		if visibleSystemSet[sysID] ||
			resolver.ResolveVisibility(ctx, galID, actor.UserID, emp.ID, "planet", pKey, "") != contracts.FogVisibilityFogged {
			visiblePlanets = append(visiblePlanets, pKey)
			visiblePlanetSet[pKey] = true
		}
	}
	redacted.ClaimedPlanetKeys = visiblePlanets

	visibleDesignations := make(map[string]string, len(visiblePlanetSet))
	for pKey, des := range emp.PlanetDesignations {
		if visiblePlanetSet[pKey] {
			visibleDesignations[pKey] = des
		}
	}
	redacted.PlanetDesignations = visibleDesignations

	homeVisible := false
	if emp.HomeworldSystemID != "" {
		if visibleSystemSet[emp.HomeworldSystemID] ||
			resolver.ResolveVisibility(ctx, galID, actor.UserID, emp.ID, "system", emp.HomeworldSystemID, emp.HomeworldCoord) != contracts.FogVisibilityFogged {
			homeVisible = true
		}
	} else if emp.HomeworldCoord != "" {
		if resolver.ResolveVisibility(ctx, galID, actor.UserID, emp.ID, "sector", emp.HomeworldCoord, emp.HomeworldCoord) != contracts.FogVisibilityFogged {
			homeVisible = true
		}
	}
	if !homeVisible {
		redacted.HomeworldSystemID = ""
		redacted.HomeworldName = ""
		redacted.HomeworldCoord = ""
		redacted.HomeworldPlanetKey = ""
	}

	vis := contracts.FogVisibilityFogged
	if homeVisible || len(visibleSystems) > 0 || len(visiblePlanets) > 0 {
		vis = contracts.FogVisibilityExplored
	}
	redacted.Metadata = map[string]any{
		"visibility": string(vis),
		"fogged":     vis == contracts.FogVisibilityFogged,
	}
	return redacted
}
