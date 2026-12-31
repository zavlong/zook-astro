package celldesigner

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// SetPublicCodexProvider attaches an optional callback supplied by the progression
// module to include public Codex planets, flora, and fungi in Community Showcase.
func (s *Service) SetPublicCodexProvider(fn PublicCodexShowcaseFunc) {
	s.mu.Lock()
	s.publicCodexFn = fn
	s.mu.Unlock()
}

// ListShowcase aggregates public Cell Designer loadouts, public custom molecules,
// and optional public Codex entries (planet/flora/fungi) with safe non-PII creator
// display names (NEVER exposing users.email).
func (s *Service) ListShowcase(ctx context.Context, actor contracts.Principal, filter ShowcaseFilter) ([]ShowcaseItem, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)

	kind, ok := NormalizeShowcaseKind(filter.Kind)
	if !ok {
		return nil, fmt.Errorf("%w: invalid showcase kind %q", ErrBadRequest, filter.Kind)
	}
	rarityFilter := strings.ToLower(strings.TrimSpace(filter.Rarity))
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	scope := scopeFromPrincipal(actor)

	nameCache := make(map[string]string)
	resolveCreator := func(ownerUserID string) string {
		uid := strings.TrimSpace(ownerUserID)
		if uid == "" {
			return "Explorer"
		}
		if cached, found := nameCache[uid]; found {
			return cached
		}
		name, err := s.store.GetUserDisplayName(ctx, scope, uid)
		if err != nil || strings.TrimSpace(name) == "" {
			name = "Explorer"
		}
		nameCache[uid] = name
		return name
	}

	items := make([]ShowcaseItem, 0)

	// 1. Public Cell Loadouts
	if kind == "all" || kind == "cell_design" {
		loadouts, err := s.store.ListLoadouts(ctx, scope, ListFilter{Scope: "public"})
		if err != nil {
			return nil, err
		}
		for _, l := range loadouts {
			if !l.IsPublic {
				continue
			}
			rarity := "uncommon"
			if l.Solvent != "water" || len(l.Organelles) >= 6 {
				rarity = "rare"
			}
			subtitle := fmt.Sprintf("%s · %d organelles", l.Solvent, len(l.Organelles))
			summary := map[string]any{
				"loadoutId":      l.ID,
				"solvent":        l.Solvent,
				"organelleCount": len(l.Organelles),
			}
			if remixed, ok := l.Config["remixedFrom"]; ok {
				summary["remixedFrom"] = remixed
			}
			items = append(items, ShowcaseItem{
				ID:                 l.ID,
				ItemType:           "cell_design",
				Title:              l.Name,
				Subtitle:           subtitle,
				CreatorDisplayName: resolveCreator(l.OwnerUserID),
				Rarity:             rarity,
				RemixCount:         l.RemixCount,
				IsPublic:           true,
				PublishedAt:        l.UpdatedAt,
				Summary:            summary,
			})
		}
	}

	// 2. Public Custom Molecules
	if kind == "all" || kind == "molecule" {
		mols, err := s.store.ListMolecules(ctx, scope, ListFilter{Scope: "public"})
		if err != nil {
			return nil, err
		}
		for _, m := range mols {
			if !m.IsPublic {
				continue
			}
			rarity := "common"
			if len(m.Atoms) >= 24 {
				rarity = "rare"
			} else if len(m.Atoms) >= 12 {
				rarity = "uncommon"
			}
			subtitle := m.Formula
			if subtitle == "" {
				subtitle = m.Role
			}
			items = append(items, ShowcaseItem{
				ID:                 m.ID,
				ItemType:           "molecule",
				Title:              m.Name,
				Subtitle:           subtitle,
				CreatorDisplayName: resolveCreator(m.OwnerUserID),
				Rarity:             rarity,
				RemixCount:         0,
				IsPublic:           true,
				PublishedAt:        m.UpdatedAt,
				Summary: map[string]any{
					"moleculeId": m.ID,
					"role":       m.Role,
					"formula":    m.Formula,
					"atomCount":  len(m.Atoms),
					"bondCount":  len(m.Bonds),
				},
			})
		}
	}

	// 3. Optional Public Codex Discoveries (planet, flora, fungi)
	if kind == "all" || kind == "planet" || kind == "flora" || kind == "fungi" {
		s.mu.RLock()
		codexFn := s.publicCodexFn
		s.mu.RUnlock()
		if codexFn != nil {
			codexItems, err := codexFn(ctx, actor, kind, q)
			if err != nil {
				return nil, err
			}
			for _, ci := range codexItems {
				if !ci.IsPublic {
					continue
				}
				if strings.TrimSpace(ci.CreatorDisplayName) == "" {
					ci.CreatorDisplayName = "Explorer"
				}
				items = append(items, ci)
			}
		}
	}

	// Apply unified query & rarity filtering
	filtered := make([]ShowcaseItem, 0, len(items))
	for _, it := range items {
		if kind != "all" && it.ItemType != kind {
			continue
		}
		if rarityFilter != "" && rarityFilter != "all" && strings.ToLower(it.Rarity) != rarityFilter {
			continue
		}
		if q != "" &&
			!strings.Contains(strings.ToLower(it.Title), q) &&
			!strings.Contains(strings.ToLower(it.Subtitle), q) &&
			!strings.Contains(strings.ToLower(it.CreatorDisplayName), q) {
			continue
		}
		filtered = append(filtered, it)
	}

	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].PublishedAt.Equal(filtered[j].PublishedAt) {
			return filtered[i].ID < filtered[j].ID
		}
		return filtered[i].PublishedAt.After(filtered[j].PublishedAt)
	})
	return filtered, nil
}

// RemixLoadout clones a public (or caller-owned) loadout into the caller's account
// with `config.remixedFrom` creator attribution and increments source `remix_count`.
func (s *Service) RemixLoadout(ctx context.Context, actor contracts.Principal, sourceID string, in RemixLoadoutInput) (LoadoutRecord, int, error) {
	if !actor.IsAuthenticated() {
		return LoadoutRecord{}, 0, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)

	scope := scopeFromPrincipal(actor)
	src, ok, err := s.store.GetLoadout(ctx, scope, strings.TrimSpace(sourceID))
	if err != nil {
		return LoadoutRecord{}, 0, err
	}
	if !ok {
		return LoadoutRecord{}, 0, ErrNotFound
	}
	if !src.IsPublic && !canWrite(actor, src.OwnerUserID) {
		return LoadoutRecord{}, 0, ErrForbidden
	}

	creatorName, err := s.store.GetUserDisplayName(ctx, scope, src.OwnerUserID)
	if err != nil || strings.TrimSpace(creatorName) == "" {
		creatorName = "Explorer"
	}

	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = src.Name + " (Remix)"
	}
	cfg := cloneAnyMap(src.Config)
	cfg["remixedFrom"] = map[string]any{
		"loadoutId":          src.ID,
		"name":               src.Name,
		"creatorDisplayName": creatorName,
	}

	orgs := make([]map[string]any, len(src.Organelles))
	for i, item := range src.Organelles {
		orgs[i] = cloneAnyMap(item)
	}

	cloned, err := s.store.CreateLoadout(ctx, scope, LoadoutRecord{
		ID:          uuid.NewString(),
		OwnerUserID: actor.UserID,
		OrgID:       strings.TrimSpace(actor.OrgID),
		Name:        name,
		Solvent:     src.Solvent,
		Config:      cfg,
		Organelles:  orgs,
		IsPublic:    in.IsPublic,
		RemixCount:  0,
	})
	if err != nil {
		return LoadoutRecord{}, 0, err
	}

	newRemixCount, err := s.store.IncrementLoadoutRemixCount(ctx, scope, src.ID)
	if err != nil {
		return LoadoutRecord{}, 0, err
	}

	s.syncLoadoutCodex(ctx, cloned)
	s.publish(ctx, EventLoadoutRemixed, cloned.OrgID, actor.UserID, map[string]any{
		"loadoutId":        cloned.ID,
		"sourceLoadoutId":  src.ID,
		"sourceRemixCount": newRemixCount,
	})
	return cloned, newRemixCount, nil
}
