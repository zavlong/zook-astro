package billing

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// Store abstracts persistence for `billing_plans`, `user_subscriptions`, and
// idempotent Stripe webhook event deduplication.
type Store interface {
	ListPlans(ctx context.Context, includeInactive bool) ([]Plan, error)
	GetPlan(ctx context.Context, planID string) (Plan, bool, error)
	UpsertPlan(ctx context.Context, plan Plan) (Plan, error)
	ArchivePlan(ctx context.Context, planID, actor string) (bool, error)

	GetSubscription(ctx context.Context, userID, orgID string) (UserSubscription, bool, error)
	UpsertSubscription(ctx context.Context, sub UserSubscription) (UserSubscription, error)

	RecordWebhookEvent(ctx context.Context, eventID, eventType string) (alreadyProcessed bool, err error)
}

// MemoryStore is an offline-testable in-memory billing Store pre-seeded with
// Zook Astro's 4 authoritative plans (`free`, `pro`, `multiplayer_host`, `payg`).
type MemoryStore struct {
	mu      sync.RWMutex
	plans   map[string]Plan
	subs    map[string]UserSubscription
	events  map[string]time.Time
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore initializes a MemoryStore seeded with DefaultPlans.
func NewMemoryStore() *MemoryStore {
	now := time.Now().UTC()
	plans := make(map[string]Plan, 4)
	for _, p := range DefaultPlans(now) {
		plans[p.ID] = clonePlan(p)
	}
	return &MemoryStore{
		plans:  plans,
		subs:   make(map[string]UserSubscription),
		events: make(map[string]time.Time),
	}
}

func subKey(userID, orgID string) string {
	if org := strings.TrimSpace(orgID); org != "" {
		return "org:" + org
	}
	return "usr:" + strings.TrimSpace(userID)
}

// ListPlans returns active public plans or all plans (sorted by SortOrder, ID).
func (m *MemoryStore) ListPlans(_ context.Context, includeInactive bool) ([]Plan, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Plan, 0, len(m.plans))
	for _, p := range m.plans {
		if !includeInactive && (!p.Active || p.Archived) {
			continue
		}
		out = append(out, clonePlan(p))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].SortOrder != out[j].SortOrder {
			return out[i].SortOrder < out[j].SortOrder
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

// GetPlan looks up a plan by ID.
func (m *MemoryStore) GetPlan(_ context.Context, planID string) (Plan, bool, error) {
	id := strings.ToLower(strings.TrimSpace(planID))
	m.mu.RLock()
	p, ok := m.plans[id]
	m.mu.RUnlock()
	if !ok {
		return Plan{}, false, nil
	}
	return clonePlan(p), true, nil
}

// UpsertPlan inserts or updates a Plan in memory.
func (m *MemoryStore) UpsertPlan(_ context.Context, plan Plan) (Plan, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if existing, ok := m.plans[plan.ID]; ok && existing.IsSystem {
		plan.IsSystem = true
	}
	if plan.UpdatedAt.IsZero() {
		plan.UpdatedAt = time.Now().UTC()
	}
	m.plans[plan.ID] = clonePlan(plan)
	return clonePlan(plan), nil
}

// ArchivePlan soft-archives a plan (`active=false, archived=true`).
func (m *MemoryStore) ArchivePlan(_ context.Context, planID, actor string) (bool, error) {
	id := strings.ToLower(strings.TrimSpace(planID))
	if id == TierFree {
		return false, ErrSystemPlanProtected
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	p, ok := m.plans[id]
	if !ok {
		return false, ErrPlanNotFound
	}
	p.Active = false
	p.Archived = true
	p.UpdatedBy = strings.TrimSpace(actor)
	p.UpdatedAt = time.Now().UTC()
	m.plans[id] = p
	return true, nil
}

// GetSubscription looks up the current subscription for an org or user.
func (m *MemoryStore) GetSubscription(_ context.Context, userID, orgID string) (UserSubscription, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if org := strings.TrimSpace(orgID); org != "" {
		if sub, ok := m.subs[subKey("", org)]; ok {
			return sub, true, nil
		}
	}
	if usr := strings.TrimSpace(userID); usr != "" {
		if sub, ok := m.subs[subKey(usr, "")]; ok {
			return sub, true, nil
		}
	}
	return UserSubscription{}, false, nil
}

// UpsertSubscription inserts or updates a user/org subscription.
func (m *MemoryStore) UpsertSubscription(_ context.Context, sub UserSubscription) (UserSubscription, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if sub.ID == "" {
		sub.ID = "sub-" + uuid.NewString()
	}
	if sub.UpdatedAt.IsZero() {
		sub.UpdatedAt = time.Now().UTC()
	}
	key := subKey(sub.UserID, sub.OrgID)
	if existing, ok := m.subs[key]; ok {
		sub.ID = existing.ID
	}
	m.subs[key] = sub
	return sub, nil
}

// RecordWebhookEvent marks eventID as processed and reports whether it was already seen.
func (m *MemoryStore) RecordWebhookEvent(_ context.Context, eventID, _ string) (bool, error) {
	id := strings.TrimSpace(eventID)
	if id == "" {
		return false, nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, seen := m.events[id]; seen {
		return true, nil
	}
	m.events[id] = time.Now().UTC()
	return false, nil
}
