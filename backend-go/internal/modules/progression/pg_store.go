package progression

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/platform/db"
)

// PGStore is the PostgreSQL 16 + FORCE ROW LEVEL SECURITY implementation of Store.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore constructs a PostgreSQL-backed progression Store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

func (p *PGStore) RememberUserDisplay(_, _, _ string) {}

func nullableUUID(val string) any {
	s := strings.TrimSpace(val)
	if s == "" {
		return nil
	}
	if _, err := uuid.Parse(s); err != nil {
		return nil
	}
	return s
}

func marshalOrDefault(v any, def string) []byte {
	if v == nil {
		return []byte(def)
	}
	b, err := json.Marshal(v)
	if err != nil || len(b) == 0 || string(b) == "null" {
		return []byte(def)
	}
	return b
}

func scanProfile(row pgx.Row) (ExplorerProfile, error) {
	var prof ExplorerProfile
	var statsRaw []byte
	if err := row.Scan(&prof.UserID, &prof.XPTotal, &prof.ExplorerRank, &prof.RankTitle, &statsRaw, &prof.UpdatedAt); err != nil {
		return ExplorerProfile{}, err
	}
	if len(statsRaw) > 0 {
		_ = json.Unmarshal(statsRaw, &prof.Stats)
	}
	return hydrateProfileCurve(prof), nil
}

func (p *PGStore) GetOrInitProfile(ctx context.Context, scope TenantScope, userID string) (ExplorerProfile, error) {
	var out ExplorerProfile
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO explorer_profiles (user_id, xp_total, explorer_rank, rank_title, stats_json)
			VALUES ($1, 0, 1, 'Cadet', '{}'::jsonb)
			ON CONFLICT (user_id) DO NOTHING
		`, userID)
		if err != nil {
			return err
		}
		out, err = scanProfile(tx.QueryRow(ctx, `
			SELECT user_id::text, xp_total, explorer_rank, rank_title, stats_json, updated_at
			FROM explorer_profiles
			WHERE user_id = $1
		`, userID))
		return err
	})
	return out, err
}

func (p *PGStore) SaveProfile(ctx context.Context, scope TenantScope, profile ExplorerProfile) (ExplorerProfile, error) {
	profile = hydrateProfileCurve(profile)
	var out ExplorerProfile
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanProfile(tx.QueryRow(ctx, `
			INSERT INTO explorer_profiles (user_id, xp_total, explorer_rank, rank_title, stats_json, updated_at)
			VALUES ($1, $2, $3, $4, $5, now())
			ON CONFLICT (user_id) DO UPDATE SET
				xp_total = EXCLUDED.xp_total,
				explorer_rank = EXCLUDED.explorer_rank,
				rank_title = EXCLUDED.rank_title,
				stats_json = EXCLUDED.stats_json,
				updated_at = now()
			RETURNING user_id::text, xp_total, explorer_rank, rank_title, stats_json, updated_at
		`, profile.UserID, profile.XPTotal, profile.ExplorerRank, profile.RankTitle, marshalOrDefault(profile.Stats, "{}")))
		return err
	})
	return out, err
}

func (p *PGStore) ListAchievements(ctx context.Context, scope TenantScope, userID string) ([]ExplorerAchievement, error) {
	var out []ExplorerAchievement
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id::text, user_id::text, achievement_key, galaxy_id, metadata_json, unlocked_at
			FROM explorer_achievements
			WHERE user_id = $1
			ORDER BY unlocked_at DESC, achievement_key ASC
		`, userID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a ExplorerAchievement
			var metaRaw []byte
			if err := rows.Scan(&a.ID, &a.UserID, &a.AchievementKey, &a.GalaxyID, &metaRaw, &a.UnlockedAt); err != nil {
				return err
			}
			a.Metadata = map[string]any{}
			if len(metaRaw) > 0 {
				_ = json.Unmarshal(metaRaw, &a.Metadata)
			}
			HydrateAchievementMeta(&a)
			out = append(out, a)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UnlockAchievement(ctx context.Context, scope TenantScope, ach ExplorerAchievement) (ExplorerAchievement, bool, error) {
	if ach.ID == "" {
		ach.ID = uuid.NewString()
	}
	var out ExplorerAchievement
	var unlocked bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var metaRaw []byte
		err := tx.QueryRow(ctx, `
			INSERT INTO explorer_achievements (id, user_id, achievement_key, galaxy_id, metadata_json)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (user_id, achievement_key) DO NOTHING
			RETURNING id::text, user_id::text, achievement_key, galaxy_id, metadata_json, unlocked_at
		`, ach.ID, ach.UserID, ach.AchievementKey, ach.GalaxyID, marshalOrDefault(ach.Metadata, "{}")).Scan(
			&out.ID, &out.UserID, &out.AchievementKey, &out.GalaxyID, &metaRaw, &out.UnlockedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out.Metadata = map[string]any{}
		if len(metaRaw) > 0 {
			_ = json.Unmarshal(metaRaw, &out.Metadata)
		}
		HydrateAchievementMeta(&out)
		unlocked = true
		return nil
	})
	return out, unlocked, err
}

const codexCols = `id::text, owner_user_id::text, entry_type, entry_key, origin_galaxy_id, title, subtitle, rarity, is_first_discoverer, summary_json, is_public, discovered_at`

func scanCodexEntry(row pgx.Row) (CodexEntry, error) {
	var e CodexEntry
	var sumRaw []byte
	if err := row.Scan(
		&e.ID, &e.OwnerUserID, &e.EntryType, &e.EntryKey, &e.OriginGalaxyID,
		&e.Title, &e.Subtitle, &e.Rarity, &e.IsFirstDiscoverer, &sumRaw, &e.IsPublic, &e.DiscoveredAt,
	); err != nil {
		return CodexEntry{}, err
	}
	e.Summary = map[string]any{}
	if len(sumRaw) > 0 {
		_ = json.Unmarshal(sumRaw, &e.Summary)
	}
	return e, nil
}

func (p *PGStore) GetCodexEntry(ctx context.Context, scope TenantScope, ownerUserID, entryType, entryKey string) (CodexEntry, bool, error) {
	var out CodexEntry
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		e, err := scanCodexEntry(tx.QueryRow(ctx, `
			SELECT `+codexCols+` FROM codex_entries
			WHERE owner_user_id = $1 AND entry_type = $2 AND entry_key = $3
		`, ownerUserID, entryType, entryKey))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = e
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) UpsertCodexEntry(ctx context.Context, scope TenantScope, entry CodexEntry) (CodexEntry, bool, error) {
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	var out CodexEntry
	var created bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var existed bool
		_ = tx.QueryRow(ctx, `
			SELECT EXISTS(SELECT 1 FROM codex_entries WHERE owner_user_id = $1 AND entry_type = $2 AND entry_key = $3)
		`, entry.OwnerUserID, entry.EntryType, entry.EntryKey).Scan(&existed)

		var err error
		out, err = scanCodexEntry(tx.QueryRow(ctx, `
			INSERT INTO codex_entries (
				id, owner_user_id, entry_type, entry_key, origin_galaxy_id,
				title, subtitle, rarity, is_first_discoverer, summary_json, is_public
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
			ON CONFLICT (owner_user_id, entry_type, entry_key) DO UPDATE SET
				title = EXCLUDED.title,
				subtitle = EXCLUDED.subtitle,
				rarity = EXCLUDED.rarity,
				is_first_discoverer = codex_entries.is_first_discoverer OR EXCLUDED.is_first_discoverer,
				summary_json = CASE
					WHEN EXCLUDED.summary_json = '{}'::jsonb THEN codex_entries.summary_json
					ELSE EXCLUDED.summary_json
				END,
				is_public = EXCLUDED.is_public
			RETURNING `+codexCols,
			entry.ID, entry.OwnerUserID, entry.EntryType, entry.EntryKey, entry.OriginGalaxyID,
			entry.Title, entry.Subtitle, entry.Rarity, entry.IsFirstDiscoverer,
			marshalOrDefault(entry.Summary, "{}"), entry.IsPublic,
		))
		if err != nil {
			return err
		}
		created = !existed
		return nil
	})
	return out, created, err
}

func (p *PGStore) ListCodexEntries(ctx context.Context, scope TenantScope, filter CodexFilter) ([]CodexEntry, error) {
	eType := strings.ToLower(strings.TrimSpace(filter.EntryType))
	rar := strings.ToLower(strings.TrimSpace(filter.Rarity))
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	if listScope == "" {
		listScope = "mine"
	}

	var out []CodexEntry
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+codexCols+`
			FROM codex_entries
			WHERE (($1 = 'public' AND is_public = true) OR ($1 <> 'public' AND owner_user_id = $2))
			  AND ($3 = '' OR entry_type = $3)
			  AND ($4 = '' OR rarity = $4)
			  AND ($5 = '' OR LOWER(title) LIKE '%' || $5 || '%' OR LOWER(subtitle) LIKE '%' || $5 || '%' OR LOWER(entry_key) LIKE '%' || $5 || '%')
			ORDER BY discovered_at DESC
		`, listScope, scope.UserID, eType, rar, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			e, err := scanCodexEntry(rows)
			if err != nil {
				return err
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) GetUserDisplayName(ctx context.Context, scope TenantScope, userID string) (string, error) {
	if _, err := uuid.Parse(strings.TrimSpace(userID)); err != nil {
		return "", nil
	}
	var name string
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT public.user_display_name($1)`, userID).Scan(&name)
	})
	return name, err
}

func (p *PGStore) ListLeaderboard(ctx context.Context, scope TenantScope, limit int) ([]LeaderboardEntry, error) {
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	var out []LeaderboardEntry
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT user_id::text, display_name, avatar_url, explorer_rank, rank_title, xp_total, first_discoveries
			FROM public.list_explorer_leaderboard($1)
		`, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var e LeaderboardEntry
			if err := rows.Scan(
				&e.UserID, &e.DisplayName, &e.AvatarURL, &e.ExplorerRank,
				&e.RankTitle, &e.XPTotal, &e.FirstDiscoveries,
			); err != nil {
				return err
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}
