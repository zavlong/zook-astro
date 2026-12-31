package galaxies

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// PGStore is the PostgreSQL 16 + FORCE RLS twin of MemoryStore.
type PGStore struct {
	pool *pgxpool.Pool
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed galaxies store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

const galaxyCols = `id, owner_user_id, COALESCE(org_id::text, ''), name, seed, mode,
	campaign_stage, is_multiplayer, current_stardate, turn_config_json, last_played_at,
	config_json, quantizer_map_json, is_public, visibility, invite_code,
	max_players, ruleset_json, snapshot_meta_json, created_at, updated_at`

const memberCols = `galaxy_id, user_id, role, COALESCE(empire_id::text, ''),
	last_scale, last_sector_coord, last_system_key, last_planet_key,
	last_surface_pose_json, ready_for_turn, joined_at, last_seen_at`

func scanGalaxy(row pgx.Row) (Galaxy, error) {
	var g Galaxy
	var turnRaw, cfgRaw, quantRaw, rulesRaw, snapRaw []byte
	err := row.Scan(
		&g.ID, &g.OwnerUserID, &g.OrgID, &g.Name, &g.Seed, &g.Mode,
		&g.CampaignStage, &g.IsMultiplayer, &g.CurrentStardate, &turnRaw, &g.LastPlayedAt,
		&cfgRaw, &quantRaw, &g.IsPublic, &g.Visibility, &g.InviteCode,
		&g.MaxPlayers, &rulesRaw, &snapRaw, &g.CreatedAt, &g.UpdatedAt,
	)
	if err != nil {
		return Galaxy{}, err
	}
	g.TurnConfig = decodeTurnConfigJSON(turnRaw)
	g.Config = decodeMapJSON(cfgRaw)
	g.QuantizerMap = decodeMapJSON(quantRaw)
	g.Ruleset = decodeMapJSON(rulesRaw)
	g.SnapshotMeta = decodeMapJSON(snapRaw)
	return g, nil
}

func scanGalaxyWithMemberCount(row pgx.Row) (Galaxy, error) {
	var g Galaxy
	var turnRaw, cfgRaw, quantRaw, rulesRaw, snapRaw []byte
	err := row.Scan(
		&g.ID, &g.OwnerUserID, &g.OrgID, &g.Name, &g.Seed, &g.Mode,
		&g.CampaignStage, &g.IsMultiplayer, &g.CurrentStardate, &turnRaw, &g.LastPlayedAt,
		&cfgRaw, &quantRaw, &g.IsPublic, &g.Visibility, &g.InviteCode,
		&g.MaxPlayers, &rulesRaw, &snapRaw, &g.CreatedAt, &g.UpdatedAt,
		&g.MemberCount,
	)
	if err != nil {
		return Galaxy{}, err
	}
	g.TurnConfig = decodeTurnConfigJSON(turnRaw)
	g.Config = decodeMapJSON(cfgRaw)
	g.QuantizerMap = decodeMapJSON(quantRaw)
	g.Ruleset = decodeMapJSON(rulesRaw)
	g.SnapshotMeta = decodeMapJSON(snapRaw)
	return g, nil
}

func scanMember(row pgx.Row) (GalaxyMember, error) {
	var m GalaxyMember
	var poseRaw []byte
	err := row.Scan(
		&m.GalaxyID, &m.UserID, &m.Role, &m.EmpireID,
		&m.LastScale, &m.LastSectorCoord, &m.LastSystemKey, &m.LastPlanetKey,
		&poseRaw, &m.ReadyForTurn, &m.JoinedAt, &m.LastSeenAt,
	)
	if err != nil {
		return GalaxyMember{}, err
	}
	m.LastSurfacePose = decodeMapJSON(poseRaw)
	return m, nil
}

func (p *PGStore) CreateGalaxy(ctx context.Context, actor contracts.Principal, g Galaxy, owner GalaxyMember) (Galaxy, error) {
	if g.ID == "" {
		g.ID = uuid.NewString()
	}
	if g.CampaignStage == "" {
		g.CampaignStage = StageSpace
	}
	if g.TurnConfig.Mode == "" {
		g.TurnConfig = DefaultTurnConfig()
	}
	var out Galaxy
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO galaxies (
				id, owner_user_id, org_id, name, seed, mode,
				campaign_stage, is_multiplayer, current_stardate, turn_config_json,
				config_json, quantizer_map_json, is_public, visibility,
				invite_code, max_players, ruleset_json, snapshot_meta_json
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
			RETURNING `+galaxyCols,
			g.ID, g.OwnerUserID, nullableUUID(g.OrgID), g.Name, g.Seed, g.Mode,
			g.CampaignStage, g.IsMultiplayer, g.CurrentStardate, encodeTurnConfigJSON(g.TurnConfig),
			encodeMapJSON(g.Config), encodeMapJSON(g.QuantizerMap), g.IsPublic, g.Visibility,
			g.InviteCode, g.MaxPlayers, encodeMapJSON(g.Ruleset), encodeMapJSON(g.SnapshotMeta),
		)
		var err error
		out, err = scanGalaxy(row)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO galaxy_members (galaxy_id, user_id, role, empire_id)
			VALUES ($1, $2, $3, $4)
		`, out.ID, owner.UserID, RoleOwner, nullableUUID(owner.EmpireID))
		return err
	})
	if err != nil {
		return Galaxy{}, translatePGErr(err)
	}
	out.MemberCount = 1
	return out, nil
}

func (p *PGStore) GetGalaxyByID(ctx context.Context, actor contracts.Principal, galaxyID string) (Galaxy, bool, error) {
	var out Galaxy
	var found bool
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		g, err := scanGalaxy(tx.QueryRow(ctx, `SELECT `+galaxyCols+` FROM galaxies WHERE id = $1`, galaxyID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM galaxy_members WHERE galaxy_id = $1`, g.ID).Scan(&g.MemberCount)
		out = g
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListGalaxies(ctx context.Context, actor contracts.Principal, includePublic bool) ([]Galaxy, error) {
	var out []Galaxy
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		query := `SELECT ` + galaxyCols + `, (SELECT COUNT(*) FROM galaxy_members gm WHERE gm.galaxy_id = galaxies.id) AS member_count FROM galaxies`
		if !includePublic {
			query += ` WHERE owner_user_id = $1 OR (org_id IS NOT NULL AND org_id = public.app_current_org_id()) OR public.is_galaxy_member(id, $1)`
		}
		query += ` ORDER BY updated_at DESC`

		var (
			rows pgx.Rows
			err  error
		)
		if !includePublic {
			rows, err = tx.Query(ctx, query, actor.UserID)
		} else {
			rows, err = tx.Query(ctx, query)
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			g, err := scanGalaxyWithMemberCount(rows)
			if err != nil {
				return err
			}
			out = append(out, g)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpdateGalaxy(ctx context.Context, actor contracts.Principal, g Galaxy) (Galaxy, error) {
	if g.CampaignStage == "" {
		g.CampaignStage = StageSpace
	}
	if g.TurnConfig.Mode == "" {
		g.TurnConfig = DefaultTurnConfig()
	}
	var out Galaxy
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE galaxies SET
				name = $2, seed = $3, mode = $4,
				campaign_stage = $5, is_multiplayer = $6, current_stardate = $7,
				turn_config_json = $8, config_json = $9, quantizer_map_json = $10,
				is_public = $11, visibility = $12, invite_code = COALESCE(NULLIF($13, ''), invite_code),
				max_players = $14, ruleset_json = $15, snapshot_meta_json = $16,
				last_played_at = now(), updated_at = now()
			WHERE id = $1
			RETURNING `+galaxyCols,
			g.ID, g.Name, g.Seed, g.Mode,
			g.CampaignStage, g.IsMultiplayer, g.CurrentStardate,
			encodeTurnConfigJSON(g.TurnConfig), encodeMapJSON(g.Config), encodeMapJSON(g.QuantizerMap),
			g.IsPublic, g.Visibility, strings.TrimSpace(g.InviteCode),
			g.MaxPlayers, encodeMapJSON(g.Ruleset), encodeMapJSON(g.SnapshotMeta),
		)
		var err error
		out, err = scanGalaxy(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) DeleteGalaxy(ctx context.Context, actor contracts.Principal, galaxyID string) error {
	return db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM galaxies WHERE id = $1`, galaxyID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) GetMember(ctx context.Context, actor contracts.Principal, galaxyID, userID string) (GalaxyMember, bool, error) {
	var out GalaxyMember
	var found bool
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		m, err := scanMember(tx.QueryRow(ctx, `
			SELECT `+memberCols+`
			FROM galaxy_members WHERE galaxy_id = $1 AND user_id = $2
		`, galaxyID, userID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = m
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListMembers(ctx context.Context, actor contracts.Principal, galaxyID string) ([]GalaxyMember, error) {
	var out []GalaxyMember
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+memberCols+`
			FROM galaxy_members WHERE galaxy_id = $1 ORDER BY joined_at ASC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			m, err := scanMember(rows)
			if err != nil {
				return err
			}
			out = append(out, m)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) JoinByInviteCode(ctx context.Context, actor contracts.Principal, inviteCode, role, empireID string) (Galaxy, GalaxyMember, bool, error) {
	adminFlag := "false"
	if actor.IsPlatformAdmin() {
		adminFlag = "true"
	}
	var (
		outGalaxy Galaxy
		outMember GalaxyMember
		newlyJoin bool
	)
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.current_user_id":           actor.UserID,
		"app.current_org_id":            actor.OrgID,
		"app.is_admin":                  adminFlag,
		"app.galaxy_lookup_invite_code": inviteCode,
	}, func(tx pgx.Tx) error {
		g, err := scanGalaxy(tx.QueryRow(ctx, `
			SELECT `+galaxyCols+` FROM galaxies WHERE invite_code = $1
		`, inviteCode))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		// Serialize concurrent lobby joins for max_players enforcement without
		// invoking galaxies' UPDATE RLS policy (joining users only have SELECT).
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, g.ID); err != nil {
			return err
		}

		existing, err := scanMember(tx.QueryRow(ctx, `
			SELECT `+memberCols+`
			FROM galaxy_members WHERE galaxy_id = $1 AND user_id = $2
		`, g.ID, actor.UserID))
		if err == nil {
			_, _ = tx.Exec(ctx, `
				UPDATE galaxy_members SET last_seen_at = now(), empire_id = COALESCE($3, empire_id)
				WHERE galaxy_id = $1 AND user_id = $2
			`, g.ID, actor.UserID, nullableUUID(empireID))
			_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM galaxy_members WHERE galaxy_id = $1`, g.ID).Scan(&g.MemberCount)
			outGalaxy = g
			outMember = existing
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		var count int
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM galaxy_members WHERE galaxy_id = $1`, g.ID).Scan(&count); err != nil {
			return err
		}
		if count >= g.MaxPlayers {
			return ErrLobbyFull
		}

		mem, err := scanMember(tx.QueryRow(ctx, `
			INSERT INTO galaxy_members (galaxy_id, user_id, role, empire_id)
			VALUES ($1, $2, $3, $4)
			RETURNING `+memberCols,
			g.ID, actor.UserID, role, nullableUUID(empireID),
		))
		if err != nil {
			return err
		}
		g.MemberCount = count + 1
		outGalaxy = g
		outMember = mem
		newlyJoin = true
		return nil
	})
	return outGalaxy, outMember, newlyJoin, translatePGErr(err)
}

func (p *PGStore) RotateInviteCode(ctx context.Context, actor contracts.Principal, galaxyID, newCode string) (Galaxy, error) {
	var out Galaxy
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE galaxies SET invite_code = $2, updated_at = now()
			WHERE id = $1
			RETURNING `+galaxyCols,
			galaxyID, newCode,
		)
		var err error
		out, err = scanGalaxy(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) UpdateSnapshot(ctx context.Context, actor contracts.Principal, galaxyID string, config, quantizerMap, snapshotMeta map[string]any) (Galaxy, error) {
	var out Galaxy
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE galaxies SET
				config_json = COALESCE($2, config_json),
				quantizer_map_json = COALESCE($3, quantizer_map_json),
				snapshot_meta_json = COALESCE($4, snapshot_meta_json),
				last_played_at = now(),
				updated_at = now()
			WHERE id = $1
			RETURNING `+galaxyCols,
			galaxyID,
			nullableJSON(config),
			nullableJSON(quantizerMap),
			nullableJSON(snapshotMeta),
		)
		var err error
		out, err = scanGalaxy(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) UpdateRuleset(ctx context.Context, actor contracts.Principal, galaxyID string, ruleset map[string]any, maxPlayers *int, visibility *string, isPublic *bool) (Galaxy, error) {
	var out Galaxy
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE galaxies SET
				ruleset_json = COALESCE($2, ruleset_json),
				max_players = COALESCE($3, max_players),
				visibility = COALESCE($4, visibility),
				is_public = COALESCE($5, is_public),
				updated_at = now()
			WHERE id = $1
			RETURNING `+galaxyCols,
			galaxyID, nullableJSON(ruleset), maxPlayers, visibility, isPublic,
		)
		var err error
		out, err = scanGalaxy(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, translatePGErr(err)
}

func nullableUUID(val string) any {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return nil
	}
	return trimmed
}

func encodeMapJSON(m map[string]any) []byte {
	if len(m) == 0 {
		return []byte("{}")
	}
	raw, err := json.Marshal(m)
	if err != nil || len(raw) == 0 || string(raw) == "null" {
		return []byte("{}")
	}
	return raw
}

func encodeSliceJSON(v any) []byte {
	if v == nil {
		return []byte("[]")
	}
	raw, err := json.Marshal(v)
	if err != nil || len(raw) == 0 || string(raw) == "null" {
		return []byte("[]")
	}
	return raw
}

func encodeTurnConfigJSON(tc TurnConfig) []byte {
	if tc.Mode == "" {
		tc = DefaultTurnConfig()
	}
	raw, err := json.Marshal(tc)
	if err != nil || len(raw) == 0 {
		return []byte(`{"mode":"manual","intervalSeconds":0,"autoAdvanceAllReady":false}`)
	}
	return raw
}

func decodeTurnConfigJSON(raw []byte) TurnConfig {
	tc := DefaultTurnConfig()
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &tc)
	}
	if tc.Mode == "" {
		tc.Mode = TurnModeManual
	}
	return tc
}

func nullableJSON(m map[string]any) any {
	if m == nil {
		return nil
	}
	return encodeMapJSON(m)
}

func decodeMapJSON(raw []byte) map[string]any {
	out := map[string]any{}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	return out
}

func translatePGErr(err error) error {
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return ErrConflict
	}
	return err
}
