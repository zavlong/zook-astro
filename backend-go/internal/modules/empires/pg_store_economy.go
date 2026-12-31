package empires

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/zookastro/backend-go/internal/engines/economy"
)

var _ EconomyStore = (*PGStore)(nil)

const treasuryCols = `empire_id::text, galaxy_id, energy::double precision, minerals::double precision,
	food::double precision, alloys::double precision, consumer_goods::double precision,
	research::double precision, tech_level::double precision, score_total::double precision,
	last_tick_stardate, updated_at`

func scanTreasury(row pgx.Row) (EmpireTreasury, error) {
	var t EmpireTreasury
	err := row.Scan(
		&t.EmpireID, &t.GalaxyID,
		&t.Energy, &t.Minerals, &t.Food, &t.Alloys, &t.ConsumerGoods, &t.Research,
		&t.TechLevel, &t.ScoreTotal, &t.LastTickStardate, &t.UpdatedAt,
	)
	return t, err
}

func (p *PGStore) GetTreasury(ctx context.Context, scope TenantScope, empireID string) (EmpireTreasury, bool, error) {
	var out EmpireTreasury
	var found bool
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		t, err := scanTreasury(tx.QueryRow(ctx, `SELECT `+treasuryCols+` FROM empire_treasuries WHERE empire_id = $1`, empireID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = t
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) UpsertTreasury(ctx context.Context, scope TenantScope, t EmpireTreasury) (EmpireTreasury, error) {
	scope.GalaxyID = t.GalaxyID
	if t.TechLevel < 1.0 {
		t.TechLevel = 1.0
	} else if t.TechLevel > 10.0 {
		t.TechLevel = 10.0
	}
	var out EmpireTreasury
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = scanTreasury(tx.QueryRow(ctx, `
			INSERT INTO empire_treasuries (
				empire_id, galaxy_id, energy, minerals, food, alloys,
				consumer_goods, research, tech_level, score_total, last_tick_stardate
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
			ON CONFLICT (empire_id) DO UPDATE SET
				energy = EXCLUDED.energy,
				minerals = EXCLUDED.minerals,
				food = EXCLUDED.food,
				alloys = EXCLUDED.alloys,
				consumer_goods = EXCLUDED.consumer_goods,
				research = EXCLUDED.research,
				tech_level = EXCLUDED.tech_level,
				score_total = EXCLUDED.score_total,
				last_tick_stardate = EXCLUDED.last_tick_stardate,
				updated_at = now()
			RETURNING `+treasuryCols,
			t.EmpireID, t.GalaxyID, t.Energy, t.Minerals, t.Food, t.Alloys,
			t.ConsumerGoods, t.Research, t.TechLevel, t.ScoreTotal, t.LastTickStardate,
		))
		return err
	})
	return out, err
}

func (p *PGStore) ListTreasuries(ctx context.Context, scope TenantScope, galaxyID string) ([]EmpireTreasury, error) {
	scope.GalaxyID = galaxyID
	var out []EmpireTreasury
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+treasuryCols+`
			FROM empire_treasuries
			WHERE galaxy_id = $1
			ORDER BY score_total DESC, empire_id ASC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			t, err := scanTreasury(rows)
			if err != nil {
				return err
			}
			out = append(out, t)
		}
		return rows.Err()
	})
	return out, err
}

const colonyLedgerCols = `id::text, galaxy_id, empire_id::text, system_id, planet_key,
	role, habitability, population_billions, prospecting_bonus_json, cached_economy_json, updated_at`

func scanColonyLedger(row pgx.Row) (ColonyLedgerEntry, error) {
	var c ColonyLedgerEntry
	var roleStr string
	var prospRaw, econRaw []byte
	err := row.Scan(
		&c.ID, &c.GalaxyID, &c.EmpireID, &c.SystemID, &c.PlanetKey,
		&roleStr, &c.Habitability, &c.PopulationBillions, &prospRaw, &econRaw, &c.UpdatedAt,
	)
	if err != nil {
		return ColonyLedgerEntry{}, err
	}
	c.Role = economy.ColonyRole(roleStr)
	if len(prospRaw) > 0 {
		_ = json.Unmarshal(prospRaw, &c.ProspectingBonus)
	}
	if len(econRaw) > 0 {
		_ = json.Unmarshal(econRaw, &c.CachedEconomy)
	}
	return c, nil
}

func (p *PGStore) UpsertColonyLedger(ctx context.Context, scope TenantScope, entry ColonyLedgerEntry) (ColonyLedgerEntry, error) {
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	scope.GalaxyID = entry.GalaxyID
	var out ColonyLedgerEntry
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = scanColonyLedger(tx.QueryRow(ctx, `
			INSERT INTO empire_colony_ledger (
				id, galaxy_id, empire_id, system_id, planet_key, role,
				habitability, population_billions, prospecting_bonus_json, cached_economy_json
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			ON CONFLICT (galaxy_id, planet_key) DO UPDATE SET
				empire_id = EXCLUDED.empire_id,
				system_id = EXCLUDED.system_id,
				role = EXCLUDED.role,
				habitability = EXCLUDED.habitability,
				population_billions = EXCLUDED.population_billions,
				prospecting_bonus_json = EXCLUDED.prospecting_bonus_json,
				cached_economy_json = EXCLUDED.cached_economy_json,
				updated_at = now()
			RETURNING `+colonyLedgerCols,
			entry.ID, entry.GalaxyID, entry.EmpireID, entry.SystemID, entry.PlanetKey, string(entry.Role),
			entry.Habitability, entry.PopulationBillions,
			marshalJSONOrDefault(entry.ProspectingBonus, "{}"),
			marshalJSONOrDefault(entry.CachedEconomy, "{}"),
		))
		return err
	})
	return out, err
}

func (p *PGStore) ListColonyLedger(ctx context.Context, scope TenantScope, galaxyID, empireID string) ([]ColonyLedgerEntry, error) {
	scope.GalaxyID = galaxyID
	var out []ColonyLedgerEntry
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var rows pgx.Rows
		var err error
		if strings.TrimSpace(empireID) != "" {
			rows, err = tx.Query(ctx, `
				SELECT `+colonyLedgerCols+`
				FROM empire_colony_ledger
				WHERE galaxy_id = $1 AND empire_id = $2
				ORDER BY planet_key ASC
			`, galaxyID, empireID)
		} else {
			rows, err = tx.Query(ctx, `
				SELECT `+colonyLedgerCols+`
				FROM empire_colony_ledger
				WHERE galaxy_id = $1
				ORDER BY planet_key ASC
			`, galaxyID)
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			c, err := scanColonyLedger(rows)
			if err != nil {
				return err
			}
			out = append(out, c)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) InsertTurnHistory(ctx context.Context, scope TenantScope, entry GalaxyTurnHistoryEntry) (GalaxyTurnHistoryEntry, error) {
	if _, err := uuid.Parse(strings.TrimSpace(entry.GalaxyID)); err != nil {
		return GalaxyTurnHistoryEntry{}, fmt.Errorf("%w: galaxy_turn_history requires a valid UUID galaxyId", ErrBadRequest)
	}
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	scope.GalaxyID = entry.GalaxyID
	var out GalaxyTurnHistoryEntry
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var scoresRaw []byte
		err := tx.QueryRow(ctx, `
			INSERT INTO galaxy_turn_history (id, galaxy_id, stardate, advanced_by_user_id, trigger_kind, scores_json)
			VALUES ($1,$2,$3,$4,$5,$6)
			RETURNING id::text, galaxy_id::text, stardate, COALESCE(advanced_by_user_id::text, ''), trigger_kind, scores_json, created_at
		`, entry.ID, entry.GalaxyID, entry.Stardate, nullableUUID(entry.AdvancedByUserID),
			entry.TriggerKind, marshalJSONOrDefault(entry.Scores, "[]"),
		).Scan(&out.ID, &out.GalaxyID, &out.Stardate, &out.AdvancedByUserID, &out.TriggerKind, &scoresRaw, &out.CreatedAt)
		if err != nil {
			return err
		}
		out.Scores = []EmpireScoreSnapshot{}
		if len(scoresRaw) > 0 {
			_ = json.Unmarshal(scoresRaw, &out.Scores)
		}
		return nil
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return GalaxyTurnHistoryEntry{}, fmt.Errorf("%w: stardate %d already recorded", ErrConflict, entry.Stardate)
		}
		return GalaxyTurnHistoryEntry{}, err
	}
	return out, nil
}

func (p *PGStore) ListTurnHistory(ctx context.Context, scope TenantScope, galaxyID string, limit int) ([]GalaxyTurnHistoryEntry, error) {
	if _, err := uuid.Parse(strings.TrimSpace(galaxyID)); err != nil {
		return []GalaxyTurnHistoryEntry{}, nil
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	scope.GalaxyID = galaxyID
	var out []GalaxyTurnHistoryEntry
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id::text, galaxy_id::text, stardate, COALESCE(advanced_by_user_id::text, ''), trigger_kind, scores_json, created_at
			FROM galaxy_turn_history
			WHERE galaxy_id = $1
			ORDER BY stardate DESC
			LIMIT $2
		`, galaxyID, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var h GalaxyTurnHistoryEntry
			var scoresRaw []byte
			if err := rows.Scan(&h.ID, &h.GalaxyID, &h.Stardate, &h.AdvancedByUserID, &h.TriggerKind, &scoresRaw, &h.CreatedAt); err != nil {
				return err
			}
			h.Scores = []EmpireScoreSnapshot{}
			if len(scoresRaw) > 0 {
				_ = json.Unmarshal(scoresRaw, &h.Scores)
			}
			out = append(out, h)
		}
		return rows.Err()
	})
	return out, err
}
