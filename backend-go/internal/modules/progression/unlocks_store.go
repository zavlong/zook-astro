package progression

import (
	"context"
	"errors"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/zookastro/backend-go/internal/platform/db"
)

func unlockCompositeKey(unlockType, unlockKey string) string {
	return unlockType + ":" + unlockKey
}

// ListUnlocks returns all unlocked entries for userID in MemoryStore.
func (m *MemoryStore) ListUnlocks(_ context.Context, _ TenantScope, userID string) ([]ExplorerUnlock, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	byKey := m.unlocks[userID]
	out := make([]ExplorerUnlock, 0, len(byKey))
	for _, u := range byKey {
		cp := u
		HydrateUnlockMeta(&cp)
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UnlockedAt.Equal(out[j].UnlockedAt) {
			if out[i].UnlockType != out[j].UnlockType {
				return out[i].UnlockType < out[j].UnlockType
			}
			return out[i].UnlockKey < out[j].UnlockKey
		}
		return out[i].UnlockedAt.After(out[j].UnlockedAt)
	})
	return out, nil
}

// GrantUnlock atomically inserts a new unlock in MemoryStore, returning (unlock, false, nil) if already granted.
func (m *MemoryStore) GrantUnlock(_ context.Context, _ TenantScope, u ExplorerUnlock) (ExplorerUnlock, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.unlocks[u.UserID] == nil {
		m.unlocks[u.UserID] = make(map[string]ExplorerUnlock)
	}
	k := unlockCompositeKey(u.UnlockType, u.UnlockKey)
	if existing, ok := m.unlocks[u.UserID][k]; ok {
		HydrateUnlockMeta(&existing)
		return existing, false, nil
	}
	if u.ID == "" {
		u.ID = uuid.NewString()
	}
	if u.UnlockedAt.IsZero() {
		u.UnlockedAt = time.Now().UTC()
	}
	HydrateUnlockMeta(&u)
	m.unlocks[u.UserID][k] = u
	return u, true, nil
}

// ListUnlocks returns all unlocked entries for userID under FORCE RLS in PostgreSQL.
func (p *PGStore) ListUnlocks(ctx context.Context, scope TenantScope, userID string) ([]ExplorerUnlock, error) {
	var out []ExplorerUnlock
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id::text, user_id::text, unlock_type, unlock_key, COALESCE(source_codex_entry_id::text, ''), unlocked_at
			FROM explorer_unlocks
			WHERE user_id = $1
			ORDER BY unlocked_at DESC, unlock_type ASC, unlock_key ASC
		`, userID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var u ExplorerUnlock
			if err := rows.Scan(&u.ID, &u.UserID, &u.UnlockType, &u.UnlockKey, &u.SourceCodexEntryID, &u.UnlockedAt); err != nil {
				return err
			}
			HydrateUnlockMeta(&u)
			out = append(out, u)
		}
		return rows.Err()
	})
	return out, err
}

// GrantUnlock atomically inserts a new explorer_unlocks row via ON CONFLICT DO NOTHING.
func (p *PGStore) GrantUnlock(ctx context.Context, scope TenantScope, u ExplorerUnlock) (ExplorerUnlock, bool, error) {
	if u.ID == "" {
		u.ID = uuid.NewString()
	}
	var out ExplorerUnlock
	var granted bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			INSERT INTO explorer_unlocks (id, user_id, unlock_type, unlock_key, source_codex_entry_id)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (user_id, unlock_type, unlock_key) DO NOTHING
			RETURNING id::text, user_id::text, unlock_type, unlock_key, COALESCE(source_codex_entry_id::text, ''), unlocked_at
		`, u.ID, u.UserID, u.UnlockType, u.UnlockKey, nullableUUID(u.SourceCodexEntryID)).Scan(
			&out.ID, &out.UserID, &out.UnlockType, &out.UnlockKey, &out.SourceCodexEntryID, &out.UnlockedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		HydrateUnlockMeta(&out)
		granted = true
		return nil
	})
	return out, granted, err
}
