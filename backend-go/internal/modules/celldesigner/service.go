package celldesigner

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Service orchestrates cloud molecule library and biochemistry loadout CRUD,
// chemical validation, community sharing, and EventBus publishing.
type Service struct {
	store         Store
	mu            sync.RWMutex
	publisher     contracts.EventPublisher
	codexSyncer   contracts.CodexSyncer
	publicCodexFn PublicCodexShowcaseFunc
}

// NewService constructs a celldesigner Service.
func NewService(store Store) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{store: store}
}

// ConfigureDeps injects platform contracts from core.Deps.
func (s *Service) ConfigureDeps(deps core.Deps) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.publisher = deps.EffectivePublisher()
}

// SetCodexSyncer attaches an optional CodexSyncer to automatically mirror
// custom molecules and cell loadouts into the account-wide Global Discovery Codex.
func (s *Service) SetCodexSyncer(syncer contracts.CodexSyncer) {
	s.mu.Lock()
	s.codexSyncer = syncer
	s.mu.Unlock()
}

func (s *Service) syncMoleculeCodex(ctx context.Context, rec MoleculeRecord) {
	s.mu.RLock()
	syncer := s.codexSyncer
	s.mu.RUnlock()
	if syncer == nil {
		return
	}
	rarity := "common"
	if len(rec.Atoms) >= 24 {
		rarity = "rare"
	} else if len(rec.Atoms) >= 12 {
		rarity = "uncommon"
	}
	_ = syncer.SyncCustomAsset(ctx, rec.OwnerUserID, rec.OrgID, "molecule", rec.ID, rec.Name, rec.Formula, rarity, map[string]any{
		"moleculeId": rec.ID,
		"role":       rec.Role,
		"formula":    rec.Formula,
		"atomCount":  len(rec.Atoms),
		"bondCount":  len(rec.Bonds),
	}, rec.IsPublic)
}

func (s *Service) syncLoadoutCodex(ctx context.Context, rec LoadoutRecord) {
	s.mu.RLock()
	syncer := s.codexSyncer
	s.mu.RUnlock()
	if syncer == nil {
		return
	}
	rarity := "uncommon"
	if rec.Solvent != "water" || len(rec.Organelles) >= 6 {
		rarity = "rare"
	}
	_ = syncer.SyncCustomAsset(ctx, rec.OwnerUserID, rec.OrgID, "cell_design", rec.ID, rec.Name, rec.Solvent, rarity, map[string]any{
		"loadoutId":      rec.ID,
		"solvent":        rec.Solvent,
		"organelleCount": len(rec.Organelles),
		"config":         rec.Config,
	}, rec.IsPublic)
}

func (s *Service) publish(ctx context.Context, eventType, orgID, actorID string, payload any) {
	s.mu.RLock()
	pub := s.publisher
	s.mu.RUnlock()
	if pub == nil {
		return
	}
	pub.Publish(ctx, contracts.Event{
		ID:        uuid.NewString(),
		Type:      eventType,
		OrgID:     orgID,
		ActorID:   actorID,
		Payload:   payload,
		Timestamp: time.Now().UTC(),
	})
}

func scopeFromPrincipal(p contracts.Principal) TenantScope {
	return TenantScope{
		UserID:  strings.TrimSpace(p.UserID),
		OrgID:   strings.TrimSpace(p.OrgID),
		IsAdmin: p.IsPlatformAdmin(),
	}
}

func canWrite(p contracts.Principal, ownerUserID string) bool {
	return p.IsPlatformAdmin() || (ownerUserID != "" && ownerUserID == p.UserID)
}

// CreateMolecule validates chemical structure and persists a CustomMolecule.
func (s *Service) CreateMolecule(ctx context.Context, actor contracts.Principal, in MoleculeInput) (MoleculeRecord, error) {
	if !actor.IsAuthenticated() {
		return MoleculeRecord{}, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)
	norm, formula, mw, err := ValidateAndNormalizeMolecule(in)
	if err != nil {
		return MoleculeRecord{}, err
	}
	orgID := strings.TrimSpace(norm.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	meta := map[string]any{
		"molecularWeight": mw,
		"atomCount":       len(norm.Atoms),
		"bondCount":       len(norm.Bonds),
	}
	for k, v := range norm.Metadata {
		meta[k] = v
	}

	rec, err := s.store.CreateMolecule(ctx, scopeFromPrincipal(actor), MoleculeRecord{
		ID:          uuid.NewString(),
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		Name:        norm.Name,
		Role:        norm.Role,
		Formula:     formula,
		NextID:      norm.NextID,
		Atoms:       norm.Atoms,
		Bonds:       norm.Bonds,
		IsPublic:    norm.IsPublic,
		Metadata:    meta,
	})
	if err != nil {
		return MoleculeRecord{}, err
	}
	s.syncMoleculeCodex(ctx, rec)
	s.publish(ctx, EventMoleculeCreated, rec.OrgID, actor.UserID, rec)
	return rec, nil
}

// GetMolecule returns a single molecule visible to actor (owner, org, public, or admin).
func (s *Service) GetMolecule(ctx context.Context, actor contracts.Principal, id string) (MoleculeRecord, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return MoleculeRecord{}, ErrUnauthorized
	}
	rec, ok, err := s.store.GetMolecule(ctx, scopeFromPrincipal(actor), strings.TrimSpace(id))
	if err != nil {
		return MoleculeRecord{}, err
	}
	if !ok {
		return MoleculeRecord{}, ErrNotFound
	}
	return rec, nil
}

// ListMolecules returns molecules filtered by scope (`mine`/`public`/`all`), role, and query.
func (s *Service) ListMolecules(ctx context.Context, actor contracts.Principal, filter ListFilter) ([]MoleculeRecord, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListMolecules(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []MoleculeRecord{}, nil
	}
	return list, nil
}

// UpdateMolecule validates chemical structure and updates an owned molecule.
func (s *Service) UpdateMolecule(ctx context.Context, actor contracts.Principal, id string, in MoleculeInput) (MoleculeRecord, error) {
	if !actor.IsAuthenticated() {
		return MoleculeRecord{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetMolecule(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return MoleculeRecord{}, err
	}
	if !ok {
		return MoleculeRecord{}, ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return MoleculeRecord{}, ErrForbidden
	}

	norm, formula, mw, err := ValidateAndNormalizeMolecule(in)
	if err != nil {
		return MoleculeRecord{}, err
	}
	meta := map[string]any{
		"molecularWeight": mw,
		"atomCount":       len(norm.Atoms),
		"bondCount":       len(norm.Bonds),
	}
	for k, v := range norm.Metadata {
		meta[k] = v
	}

	cur.Name = norm.Name
	cur.Role = norm.Role
	cur.Formula = formula
	cur.NextID = norm.NextID
	cur.Atoms = norm.Atoms
	cur.Bonds = norm.Bonds
	cur.IsPublic = norm.IsPublic
	cur.Metadata = meta

	updated, err := s.store.UpdateMolecule(ctx, scope, cur)
	if err != nil {
		return MoleculeRecord{}, err
	}
	s.syncMoleculeCodex(ctx, updated)
	s.publish(ctx, EventMoleculeUpdated, updated.OrgID, actor.UserID, updated)
	return updated, nil
}

// DeleteMolecule deletes an owned molecule.
func (s *Service) DeleteMolecule(ctx context.Context, actor contracts.Principal, id string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetMolecule(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ErrForbidden
	}
	if err := s.store.DeleteMolecule(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventMoleculeDeleted, cur.OrgID, actor.UserID, map[string]any{"moleculeId": cur.ID})
	return nil
}

// ImportMolecules validates and imports a batch of CustomMolecule definitions.
func (s *Service) ImportMolecules(ctx context.Context, actor contracts.Principal, items []MoleculeInput) ([]MoleculeRecord, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	if len(items) == 0 {
		return nil, fmt.Errorf("%w: molecules list cannot be empty", ErrBadRequest)
	}
	if len(items) > 100 {
		return nil, fmt.Errorf("%w: import batch exceeds maximum of 100 molecules", ErrBadRequest)
	}
	// Pre-validate every molecule atomically before persisting any item.
	for i, item := range items {
		if _, _, _, err := ValidateAndNormalizeMolecule(item); err != nil {
			return nil, fmt.Errorf("molecules[%d]: %w", i, err)
		}
	}
	out := make([]MoleculeRecord, 0, len(items))
	for _, item := range items {
		rec, err := s.CreateMolecule(ctx, actor, item)
		if err != nil {
			return nil, err
		}
		out = append(out, rec)
	}
	return out, nil
}

// ExportMolecules exports caller-owned (or filtered) molecules in CustomMolecule JSON format.
func (s *Service) ExportMolecules(ctx context.Context, actor contracts.Principal, filter ListFilter) ([]MoleculeExportItem, error) {
	if filter.Scope == "" {
		filter.Scope = "mine"
	}
	list, err := s.ListMolecules(ctx, actor, filter)
	if err != nil {
		return nil, err
	}
	out := make([]MoleculeExportItem, len(list))
	for i, m := range list {
		out[i] = MoleculeExportItem{
			ID:       m.ID,
			Role:     m.Role,
			Name:     m.Name,
			Formula:  m.Formula,
			NextID:   m.NextID,
			Atoms:    m.Atoms,
			Bonds:    m.Bonds,
			IsPublic: m.IsPublic,
		}
	}
	return out, nil
}

// CreateLoadout validates and saves a biochemistry & organelle loadout.
func (s *Service) CreateLoadout(ctx context.Context, actor contracts.Principal, in LoadoutInput) (LoadoutRecord, error) {
	if !actor.IsAuthenticated() {
		return LoadoutRecord{}, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)
	norm, err := ValidateAndNormalizeLoadout(in)
	if err != nil {
		return LoadoutRecord{}, err
	}
	orgID := strings.TrimSpace(norm.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	rec, err := s.store.CreateLoadout(ctx, scopeFromPrincipal(actor), LoadoutRecord{
		ID:          uuid.NewString(),
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		Name:        norm.Name,
		Solvent:     norm.Solvent,
		Config:      norm.Config,
		Organelles:  norm.Organelles,
		IsPublic:    norm.IsPublic,
	})
	if err != nil {
		return LoadoutRecord{}, err
	}
	s.syncLoadoutCodex(ctx, rec)
	s.publish(ctx, EventLoadoutSaved, rec.OrgID, actor.UserID, rec)
	return rec, nil
}

// GetLoadout returns a loadout visible to actor.
func (s *Service) GetLoadout(ctx context.Context, actor contracts.Principal, id string) (LoadoutRecord, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return LoadoutRecord{}, ErrUnauthorized
	}
	rec, ok, err := s.store.GetLoadout(ctx, scopeFromPrincipal(actor), strings.TrimSpace(id))
	if err != nil {
		return LoadoutRecord{}, err
	}
	if !ok {
		return LoadoutRecord{}, ErrNotFound
	}
	return rec, nil
}

// ListLoadouts lists loadouts filtered by scope, solvent, and query.
func (s *Service) ListLoadouts(ctx context.Context, actor contracts.Principal, filter ListFilter) ([]LoadoutRecord, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListLoadouts(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []LoadoutRecord{}, nil
	}
	return list, nil
}

// UpdateLoadout updates an owned biochemistry loadout.
func (s *Service) UpdateLoadout(ctx context.Context, actor contracts.Principal, id string, in LoadoutInput) (LoadoutRecord, error) {
	if !actor.IsAuthenticated() {
		return LoadoutRecord{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetLoadout(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return LoadoutRecord{}, err
	}
	if !ok {
		return LoadoutRecord{}, ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return LoadoutRecord{}, ErrForbidden
	}
	norm, err := ValidateAndNormalizeLoadout(in)
	if err != nil {
		return LoadoutRecord{}, err
	}
	cur.Name = norm.Name
	cur.Solvent = norm.Solvent
	cur.Config = norm.Config
	cur.Organelles = norm.Organelles
	cur.IsPublic = norm.IsPublic

	updated, err := s.store.UpdateLoadout(ctx, scope, cur)
	if err != nil {
		return LoadoutRecord{}, err
	}
	s.syncLoadoutCodex(ctx, updated)
	s.publish(ctx, EventLoadoutSaved, updated.OrgID, actor.UserID, updated)
	return updated, nil
}

// DeleteLoadout removes an owned biochemistry loadout.
func (s *Service) DeleteLoadout(ctx context.Context, actor contracts.Principal, id string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetLoadout(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ErrForbidden
	}
	if err := s.store.DeleteLoadout(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventLoadoutDeleted, cur.OrgID, actor.UserID, map[string]any{"loadoutId": cur.ID})
	return nil
}
