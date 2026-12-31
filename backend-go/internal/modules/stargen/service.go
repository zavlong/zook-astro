package stargen

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
	engine "github.com/zookastro/backend-go/internal/engines/stargen"
)

// Service orchestrates authoritative StarGen generation, Seed + Override resolution,
// optimistic-concurrency persistence, and physics helpers.
type Service struct {
	store       Store
	publisher   contracts.EventPublisher
	fogResolver contracts.FogResolver
}

// NewService creates a new stargen domain service.
func NewService(store Store, pub contracts.EventPublisher) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{
		store:     store,
		publisher: pub,
	}
}

// SetPublisher attaches or replaces the EventBus publisher.
func (s *Service) SetPublisher(pub contracts.EventPublisher) {
	s.publisher = pub
}

// SetFogResolver attaches an optional competitive FogResolver to redact
// unscouted system overrides in fog-of-war enabled galaxies.
func (s *Service) SetFogResolver(r contracts.FogResolver) {
	s.fogResolver = r
}

// Generate runs Steps 1–6 deterministically from StarGenParams (optionally rolling Step 1).
func (s *Service) Generate(req GenerateRequest) (engine.StarSystemResult, error) {
	params := req.StarGenParams
	if params.ForcedMult == "" {
		params.ForcedMult = "auto"
	}
	switch params.ForcedMult {
	case "auto", "1", "2", "3", "4":
	default:
		return engine.StarSystemResult{}, fmt.Errorf("%w: forcedMult must be one of auto, 1, 2, 3, 4", ErrInvalidInput)
	}

	if req.RollStep1 {
		var seed int64 = 4289
		if params.Seed != nil {
			seed = engine.SeedFromNumber(float64(*params.Seed))
		} else if params.ID != "" {
			seed = engine.SeedFromString(params.ID)
		}
		rng := engine.NewPRNG(seed)
		m, age, feh := engine.RollStep1(rng)
		params.SysMass = m
		params.Age = age
		params.FeH = feh
		params.Seed = &seed
		return engine.Generate(params), nil
	}

	if params.SysMass <= 0 && (params.CustomStellarConfig == nil || !params.CustomStellarConfig.Enabled) {
		return engine.StarSystemResult{}, fmt.Errorf("%w: sysMass must be > 0", ErrInvalidInput)
	}
	if params.Age < 0 {
		return engine.StarSystemResult{}, fmt.Errorf("%w: age must be >= 0", ErrInvalidInput)
	}
	return engine.Generate(params), nil
}

// ListPresets returns the StarGen calibration benchmark presets.
func (s *Service) ListPresets() map[string]any {
	return map[string]any{
		"presets":    engine.BenchmarkPresets,
		"presetsMap": engine.BenchmarkPresetsMap(),
	}
}

// ListOverrides lists persisted system overrides visible to actor.
func (s *Service) ListOverrides(ctx context.Context, actor contracts.Principal, galaxyID string, includePublic bool) ([]SystemOverride, error) {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return nil, ErrForbidden
	}
	items, err := s.store.List(ctx, actor, galaxyID, includePublic)
	if err != nil {
		return nil, err
	}
	if s.fogResolver == nil || actor.IsPlatformAdmin() {
		return items, nil
	}
	filtered := make([]SystemOverride, 0, len(items))
	for _, rec := range items {
		if rec.GalaxyID != "" && rec.OwnerUserID != actor.UserID && s.fogResolver.IsFogEnabled(ctx, rec.GalaxyID) {
			if s.fogResolver.ResolveVisibility(ctx, rec.GalaxyID, actor.UserID, "", "system", rec.SystemKey, "") == contracts.FogVisibilityFogged {
				continue
			}
		}
		filtered = append(filtered, rec)
	}
	return filtered, nil
}

// CreateOverride saves a new Seed + Override record with version = 1.
func (s *Service) CreateOverride(ctx context.Context, actor contracts.Principal, in CreateOverrideInput) (SystemOverride, error) {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return SystemOverride{}, ErrForbidden
	}
	key := strings.TrimSpace(in.SystemKey)
	if key == "" {
		return SystemOverride{}, fmt.Errorf("%w: systemKey is required", ErrInvalidInput)
	}

	seed := in.Seed
	if seed == 0 {
		seed = engine.SeedFromString(key)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}

	rec := SystemOverride{
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		GalaxyID:    strings.TrimSpace(in.GalaxyID),
		SystemKey:   key,
		Seed:        seed,
		Params:      in.Params,
		Override:    in.Override,
		IsPublic:    in.IsPublic,
	}
	created, err := s.store.Create(ctx, actor, rec)
	if err != nil {
		return SystemOverride{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventOverrideCreated,
		GalaxyID: created.GalaxyID,
		OrgID:    created.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"id": created.ID, "systemKey": created.SystemKey, "version": created.Version, "ownerUserId": created.OwnerUserID,
		},
	})
	return created, nil
}

// GetResolvedSystem loads a saved override, regenerates the base system from seed + params,
// and deep-merges the saved override delta on top. When galaxyID is non-empty, lookup
// is strictly scoped to (galaxy_id, system_key).
func (s *Service) GetResolvedSystem(ctx context.Context, actor contracts.Principal, systemKey, galaxyID string) (ResolvedSystemResponse, error) {
	key := strings.TrimSpace(systemKey)
	if key == "" {
		return ResolvedSystemResponse{}, fmt.Errorf("%w: system key is required", ErrInvalidInput)
	}
	rec, found, err := s.store.GetByKey(ctx, actor, key, strings.TrimSpace(galaxyID))
	if err != nil {
		return ResolvedSystemResponse{}, err
	}
	if !found {
		return ResolvedSystemResponse{}, ErrNotFound
	}

	params := buildParamsFromOverride(rec)
	base := engine.Generate(params)

	effGalaxyID := strings.TrimSpace(rec.GalaxyID)
	if effGalaxyID == "" {
		effGalaxyID = strings.TrimSpace(galaxyID)
	}
	if s.fogResolver != nil && effGalaxyID != "" && !actor.IsPlatformAdmin() && rec.OwnerUserID != actor.UserID && s.fogResolver.IsFogEnabled(ctx, effGalaxyID) {
		vis := s.fogResolver.ResolveVisibility(ctx, effGalaxyID, actor.UserID, "", "system", rec.SystemKey, "")
		if vis == contracts.FogVisibilityFogged {
			stub := rec
			stub.OwnerUserID = ""
			stub.Override = map[string]any{}
			return ResolvedSystemResponse{
				Visibility: string(contracts.FogVisibilityFogged),
				Override:   stub,
				BaseSystem: base,
				System: map[string]any{
					"visibility": string(contracts.FogVisibilityFogged),
					"fogged":     true,
					"systemKey":  rec.SystemKey,
					"seed":       rec.Seed,
				},
			}, nil
		}
	}

	merged := applyOverrideDelta(base, rec.Override)

	return ResolvedSystemResponse{
		Override:   rec,
		BaseSystem: base,
		System:     merged,
	}, nil
}

// UpdateOverride applies an optimistic-concurrency update (409 Conflict on version mismatch).
func (s *Service) UpdateOverride(ctx context.Context, actor contracts.Principal, systemKey, scopeGalaxyID string, in UpdateOverrideInput) (SystemOverride, error) {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return SystemOverride{}, ErrForbidden
	}
	key := strings.TrimSpace(systemKey)
	if key == "" {
		return SystemOverride{}, fmt.Errorf("%w: system key is required", ErrInvalidInput)
	}

	var expVer int
	if in.ExpectedVersion != nil {
		expVer = *in.ExpectedVersion
	} else if in.Version != nil {
		expVer = *in.Version
	}
	if expVer < 1 {
		return SystemOverride{}, fmt.Errorf("%w: expectedVersion (or version) >= 1 is required for optimistic locking", ErrInvalidInput)
	}

	patch := SystemOverride{}
	updateGalaxy := in.GalaxyID != nil
	if updateGalaxy {
		patch.GalaxyID = strings.TrimSpace(*in.GalaxyID)
	}
	updateSeed := in.Seed != nil
	if updateSeed {
		patch.Seed = *in.Seed
	}
	updateParams := in.Params != nil
	if updateParams {
		patch.Params = in.Params
	}
	updateOverride := in.Override != nil
	if updateOverride {
		patch.Override = in.Override
	}
	updatePublic := in.IsPublic != nil
	if updatePublic {
		patch.IsPublic = *in.IsPublic
	}

	updated, err := s.store.Update(ctx, actor, key, strings.TrimSpace(scopeGalaxyID), expVer, patch, updateGalaxy, updateSeed, updateParams, updateOverride, updatePublic)
	if err != nil {
		return SystemOverride{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventOverrideUpdated,
		GalaxyID: updated.GalaxyID,
		OrgID:    updated.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"id": updated.ID, "systemKey": updated.SystemKey, "version": updated.Version,
		},
	})
	return updated, nil
}

// DeleteOverride removes a saved override, optionally enforcing expectedVersion and galaxyId scope.
func (s *Service) DeleteOverride(ctx context.Context, actor contracts.Principal, systemKey, galaxyID string, expectedVersion *int) error {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return ErrForbidden
	}
	key := strings.TrimSpace(systemKey)
	if key == "" {
		return fmt.Errorf("%w: system key is required", ErrInvalidInput)
	}
	deleted, err := s.store.Delete(ctx, actor, key, strings.TrimSpace(galaxyID), expectedVersion)
	if err != nil {
		return err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventOverrideDeleted,
		GalaxyID: deleted.GalaxyID,
		OrgID:    deleted.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"id": deleted.ID, "systemKey": deleted.SystemKey, "version": deleted.Version,
		},
	})
	return nil
}

// ComputeKepler evaluates 2D system layout and/or 3D Keplerian orbital coordinates.
func (s *Service) ComputeKepler(req KeplerRequest) (KeplerResponse, error) {
	if req.System == nil && req.Params == nil && req.Eval3D == nil {
		return KeplerResponse{}, fmt.Errorf("%w: provide system, params, or eval3d", ErrInvalidInput)
	}
	var resp KeplerResponse
	if req.System != nil {
		layout := engine.ComputeSystem2DLayout(*req.System, req.TimeYr)
		resp.Layout = &layout
	} else if req.Params != nil {
		gen, err := s.Generate(GenerateRequest{StarGenParams: *req.Params})
		if err != nil {
			return KeplerResponse{}, err
		}
		layout := engine.ComputeSystem2DLayout(gen, req.TimeYr)
		resp.Layout = &layout
	}
	if req.Eval3D != nil {
		e := req.Eval3D
		pos := engine.EvalKepler3D(e.CenterAU, e.A, e.E, e.IncRad, e.OmegaNode, e.ArgPeri, e.TrueAnomaly)
		resp.Eval3D = &pos
	}
	return resp, nil
}

// ComputeBlackHole computes Schwarzschild gravitational time dilation telemetry.
func (s *Service) ComputeBlackHole(req BlackHoleRequest) (BlackHoleResponse, error) {
	if req.VisualRadius <= 0 {
		return BlackHoleResponse{}, fmt.Errorf("%w: visualRadius must be > 0", ErrInvalidInput)
	}
	label := strings.TrimSpace(req.BHLabel)
	if label == "" {
		label = "Singularity"
	}
	state := engine.ComputeBlackHoleTimeDilation(req.DistScene, req.VisualRadius, req.IsSMBH, label)
	baseSpeed := req.BaseSpeedDaysPerSec
	if baseSpeed <= 0 {
		baseSpeed = engine.DefaultOrrerySpeedDS
	}
	effSpeed := baseSpeed * state.Factor
	return BlackHoleResponse{
		Dilation:                 state,
		FormattedFactor:          engine.FormatDilationFactor(state.Factor),
		EffectiveSpeedDaysPerSec: effSpeed,
		FormattedEffectiveSpeed:  engine.FormatEffectiveSpeedDaysPerSec(effSpeed),
	}, nil
}

func (s *Service) publish(ctx context.Context, evt contracts.Event) {
	if s.publisher == nil {
		return
	}
	evt.Timestamp = time.Now().UTC()
	s.publisher.Publish(ctx, evt)
}

func buildParamsFromOverride(rec SystemOverride) engine.StarGenParams {
	params := engine.StarGenParams{
		SysMass:    1.0,
		Age:        4.6,
		FeH:        0.0,
		ForcedMult: "auto",
		ID:         rec.SystemKey,
	}
	if len(rec.Params) > 0 {
		if raw, err := json.Marshal(rec.Params); err == nil {
			_ = json.Unmarshal(raw, &params)
		}
	}
	if params.SysMass <= 0 && (params.CustomStellarConfig == nil || !params.CustomStellarConfig.Enabled) {
		params.SysMass = 1.0
	}
	if params.ForcedMult == "" {
		params.ForcedMult = "auto"
	}
	seed := rec.Seed
	params.Seed = &seed
	if params.ID == "" {
		params.ID = rec.SystemKey
	}
	return params
}

func applyOverrideDelta(base engine.StarSystemResult, delta map[string]any) map[string]any {
	out := map[string]any{}
	if raw, err := json.Marshal(base); err == nil {
		_ = json.Unmarshal(raw, &out)
	}
	if len(delta) == 0 {
		return out
	}
	return deepMergeMaps(out, delta)
}

func deepMergeMaps(dst, src map[string]any) map[string]any {
	res := make(map[string]any, len(dst)+len(src))
	for k, v := range dst {
		res[k] = v
	}
	for k, sv := range src {
		if sm, ok := sv.(map[string]any); ok {
			if dm, ok2 := res[k].(map[string]any); ok2 {
				res[k] = deepMergeMaps(dm, sm)
				continue
			}
		}
		res[k] = sv
	}
	return res
}
