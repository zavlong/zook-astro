package surface

import (
	"context"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Service orchestrates canonical planetary surface modeling, lat/lon sampling,
// xenobiology ecosystem synthesis, and tenant-scoped survey/colony/discovery CRUD.
type Service struct {
	store     Store
	mu        sync.RWMutex
	publisher contracts.EventPublisher
}

// NewService constructs a surface Service.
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

// --- Bookmarks CRUD ---

func (s *Service) CreateBookmark(ctx context.Context, actor contracts.Principal, in BookmarkInput) (BookmarkRecord, error) {
	if !actor.IsAuthenticated() {
		return BookmarkRecord{}, ErrUnauthorized
	}
	planetKey := strings.TrimSpace(in.PlanetKey)
	label := strings.TrimSpace(in.Label)
	if planetKey == "" || label == "" {
		return BookmarkRecord{}, fmt.Errorf("%w: planetKey and label are required", ErrBadRequest)
	}
	if math.IsNaN(in.Lat) || in.Lat < -90 || in.Lat > 90 || math.IsNaN(in.Lon) || in.Lon < -180 || in.Lon > 180 {
		return BookmarkRecord{}, fmt.Errorf("%w: lat must be [-90,90] and lon must be [-180,180]", ErrBadRequest)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	rec, err := s.store.CreateBookmark(ctx, scopeFromPrincipal(actor), BookmarkRecord{
		ID:          uuid.NewString(),
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		GalaxyID:    strings.TrimSpace(in.GalaxyID),
		PlanetKey:   planetKey,
		Lat:         in.Lat,
		Lon:         in.Lon,
		Label:       label,
		Notes:       strings.TrimSpace(in.Notes),
	})
	if err != nil {
		return BookmarkRecord{}, err
	}
	s.publish(ctx, EventBookmarkCreated, rec.OrgID, actor.UserID, rec)
	return rec, nil
}

func (s *Service) GetBookmark(ctx context.Context, actor contracts.Principal, id string) (BookmarkRecord, error) {
	if !actor.IsAuthenticated() {
		return BookmarkRecord{}, ErrUnauthorized
	}
	rec, ok, err := s.store.GetBookmark(ctx, scopeFromPrincipal(actor), strings.TrimSpace(id))
	if err != nil {
		return BookmarkRecord{}, err
	}
	if !ok {
		return BookmarkRecord{}, ErrNotFound
	}
	return rec, nil
}

func (s *Service) ListBookmarks(ctx context.Context, actor contracts.Principal, filter ListFilter) ([]BookmarkRecord, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListBookmarks(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []BookmarkRecord{}, nil
	}
	return list, nil
}

func (s *Service) DeleteBookmark(ctx context.Context, actor contracts.Principal, id string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetBookmark(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ErrForbidden
	}
	if err := s.store.DeleteBookmark(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventBookmarkDeleted, cur.OrgID, actor.UserID, map[string]any{"bookmarkId": cur.ID})
	return nil
}

// --- Colonies CRUD ---

func (s *Service) CreateColony(ctx context.Context, actor contracts.Principal, in ColonyInput) (ColonyRecord, error) {
	if !actor.IsAuthenticated() {
		return ColonyRecord{}, ErrUnauthorized
	}
	planetKey := strings.TrimSpace(in.PlanetKey)
	cityName := strings.TrimSpace(in.CityName)
	if planetKey == "" || cityName == "" {
		return ColonyRecord{}, fmt.Errorf("%w: planetKey and cityName are required", ErrBadRequest)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	rec, err := s.store.CreateColony(ctx, scopeFromPrincipal(actor), ColonyRecord{
		ID:          uuid.NewString(),
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		GalaxyID:    strings.TrimSpace(in.GalaxyID),
		PlanetKey:   planetKey,
		CityName:    cityName,
		Designation: strings.TrimSpace(in.Designation),
		Coords:      in.Coords,
		Metrics:     in.Metrics,
	})
	if err != nil {
		return ColonyRecord{}, err
	}
	s.publish(ctx, EventColonyCreated, rec.OrgID, actor.UserID, rec)
	return rec, nil
}

func (s *Service) GetColony(ctx context.Context, actor contracts.Principal, id string) (ColonyRecord, error) {
	if !actor.IsAuthenticated() {
		return ColonyRecord{}, ErrUnauthorized
	}
	rec, ok, err := s.store.GetColony(ctx, scopeFromPrincipal(actor), strings.TrimSpace(id))
	if err != nil {
		return ColonyRecord{}, err
	}
	if !ok {
		return ColonyRecord{}, ErrNotFound
	}
	return rec, nil
}

func (s *Service) ListColonies(ctx context.Context, actor contracts.Principal, filter ListFilter) ([]ColonyRecord, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListColonies(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []ColonyRecord{}, nil
	}
	return list, nil
}

func (s *Service) UpdateColony(ctx context.Context, actor contracts.Principal, id string, in ColonyInput) (ColonyRecord, error) {
	if !actor.IsAuthenticated() {
		return ColonyRecord{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetColony(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return ColonyRecord{}, err
	}
	if !ok {
		return ColonyRecord{}, ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ColonyRecord{}, ErrForbidden
	}
	if strings.TrimSpace(in.PlanetKey) != "" {
		cur.PlanetKey = strings.TrimSpace(in.PlanetKey)
	}
	if strings.TrimSpace(in.GalaxyID) != "" {
		cur.GalaxyID = strings.TrimSpace(in.GalaxyID)
	}
	cityName := strings.TrimSpace(in.CityName)
	if cityName == "" {
		return ColonyRecord{}, fmt.Errorf("%w: cityName is required", ErrBadRequest)
	}
	cur.CityName = cityName
	cur.Designation = strings.TrimSpace(in.Designation)
	if in.Coords != nil {
		cur.Coords = in.Coords
	}
	if in.Metrics != nil {
		cur.Metrics = in.Metrics
	}
	updated, err := s.store.UpdateColony(ctx, scope, cur)
	if err != nil {
		return ColonyRecord{}, err
	}
	s.publish(ctx, EventColonyUpdated, updated.OrgID, actor.UserID, updated)
	return updated, nil
}

func (s *Service) DeleteColony(ctx context.Context, actor contracts.Principal, id string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetColony(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ErrForbidden
	}
	if err := s.store.DeleteColony(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventColonyDeleted, cur.OrgID, actor.UserID, map[string]any{"colonyId": cur.ID})
	return nil
}

// --- Xenobiology Discoveries CRUD ---

func (s *Service) CreateDiscovery(ctx context.Context, actor contracts.Principal, in DiscoveryInput) (DiscoveryRecord, error) {
	if !actor.IsAuthenticated() {
		return DiscoveryRecord{}, ErrUnauthorized
	}
	planetKey := strings.TrimSpace(in.PlanetKey)
	speciesKey := strings.TrimSpace(in.SpeciesKey)
	binomial := strings.TrimSpace(in.BinomialName)
	common := strings.TrimSpace(in.CommonName)
	kingdom := strings.TrimSpace(in.Kingdom)
	if strings.EqualFold(kingdom, "flora") {
		kingdom = "Flora"
	} else if strings.EqualFold(kingdom, "fungi") {
		kingdom = "Fungi"
	} else {
		return DiscoveryRecord{}, fmt.Errorf("%w: kingdom must be Flora or Fungi", ErrBadRequest)
	}
	if planetKey == "" || speciesKey == "" || binomial == "" || common == "" {
		return DiscoveryRecord{}, fmt.Errorf("%w: planetKey, speciesKey, binomialName, and commonName are required", ErrBadRequest)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	rec, err := s.store.CreateDiscovery(ctx, scopeFromPrincipal(actor), DiscoveryRecord{
		ID:           uuid.NewString(),
		OwnerUserID:  actor.UserID,
		OrgID:        orgID,
		GalaxyID:     strings.TrimSpace(in.GalaxyID),
		PlanetKey:    planetKey,
		SpeciesKey:   speciesKey,
		Kingdom:      kingdom,
		BinomialName: binomial,
		CommonName:   common,
		Species:      in.Species,
		IsPublic:     in.IsPublic,
	})
	if err != nil {
		return DiscoveryRecord{}, err
	}
	s.publish(ctx, EventDiscoveryCreated, rec.OrgID, actor.UserID, rec)
	return rec, nil
}

func (s *Service) GetDiscovery(ctx context.Context, actor contracts.Principal, id string) (DiscoveryRecord, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return DiscoveryRecord{}, ErrUnauthorized
	}
	rec, ok, err := s.store.GetDiscovery(ctx, scopeFromPrincipal(actor), strings.TrimSpace(id))
	if err != nil {
		return DiscoveryRecord{}, err
	}
	if !ok {
		return DiscoveryRecord{}, ErrNotFound
	}
	return rec, nil
}

func (s *Service) ListDiscoveries(ctx context.Context, actor contracts.Principal, filter ListFilter) ([]DiscoveryRecord, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListDiscoveries(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []DiscoveryRecord{}, nil
	}
	return list, nil
}

func (s *Service) DeleteDiscovery(ctx context.Context, actor contracts.Principal, id string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetDiscovery(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ErrForbidden
	}
	if err := s.store.DeleteDiscovery(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventDiscoveryDeleted, cur.OrgID, actor.UserID, map[string]any{"discoveryId": cur.ID})
	return nil
}
