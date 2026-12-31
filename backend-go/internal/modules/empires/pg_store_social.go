package empires

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const allianceCols = `id, galaxy_id, COALESCE(org_id::text, ''), tag, name, leader_empire_id, banner_color, created_at, updated_at`

func scanAlliance(row pgx.Row) (Alliance, error) {
	var a Alliance
	err := row.Scan(&a.ID, &a.GalaxyID, &a.OrgID, &a.Tag, &a.Name, &a.LeaderEmpireID, &a.BannerColor, &a.CreatedAt, &a.UpdatedAt)
	return a, err
}

func hydrateAllianceMembersPG(ctx context.Context, tx pgx.Tx, a *Alliance) error {
	rows, err := tx.Query(ctx, `
		SELECT alliance_id, empire_id, rank, joined_at, updated_at
		FROM empire_alliance_members
		WHERE alliance_id = $1
		ORDER BY CASE rank WHEN 'leader' THEN 1 WHEN 'officer' THEN 2 ELSE 3 END, joined_at ASC
	`, a.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	a.Members = []AllianceMember{}
	for rows.Next() {
		var mem AllianceMember
		if err := rows.Scan(&mem.AllianceID, &mem.EmpireID, &mem.Rank, &mem.JoinedAt, &mem.UpdatedAt); err != nil {
			return err
		}
		a.Members = append(a.Members, mem)
	}
	return rows.Err()
}

func (p *PGStore) CreateAlliance(ctx context.Context, scope TenantScope, alliance Alliance, leader AllianceMember) (Alliance, error) {
	if alliance.ID == "" {
		alliance.ID = uuid.NewString()
	}
	scope.GalaxyID = alliance.GalaxyID
	var out Alliance
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		a, err := scanAlliance(tx.QueryRow(ctx, `
			INSERT INTO empire_alliances (id, galaxy_id, org_id, tag, name, leader_empire_id, banner_color)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
			RETURNING `+allianceCols,
			alliance.ID, alliance.GalaxyID, nullableUUID(alliance.OrgID), alliance.Tag, alliance.Name, alliance.LeaderEmpireID, alliance.BannerColor,
		))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO empire_alliance_members (alliance_id, empire_id, rank)
			VALUES ($1, $2, $3)
		`, a.ID, leader.EmpireID, RankLeader); err != nil {
			return err
		}
		if err := hydrateAllianceMembersPG(ctx, tx, &a); err != nil {
			return err
		}
		out = a
		return nil
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Alliance{}, ErrConflict
		}
		return Alliance{}, err
	}
	return out, nil
}

func (p *PGStore) GetAlliance(ctx context.Context, scope TenantScope, galaxyID, allianceID string) (Alliance, bool, error) {
	scope.GalaxyID = galaxyID
	var out Alliance
	var found bool
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		a, err := scanAlliance(tx.QueryRow(ctx, `SELECT `+allianceCols+` FROM empire_alliances WHERE id = $1 AND ($2 = '' OR galaxy_id = $2)`, allianceID, galaxyID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := hydrateAllianceMembersPG(ctx, tx, &a); err != nil {
			return err
		}
		out = a
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListAlliances(ctx context.Context, scope TenantScope, galaxyID string) ([]Alliance, error) {
	scope.GalaxyID = galaxyID
	var out []Alliance
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT `+allianceCols+` FROM empire_alliances WHERE galaxy_id = $1 ORDER BY created_at ASC`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			a, err := scanAlliance(rows)
			if err != nil {
				return err
			}
			out = append(out, a)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for i := range out {
			if err := hydrateAllianceMembersPG(ctx, tx, &out[i]); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

func (p *PGStore) UpdateAlliance(ctx context.Context, scope TenantScope, alliance Alliance) (Alliance, error) {
	scope.GalaxyID = alliance.GalaxyID
	var out Alliance
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		a, err := scanAlliance(tx.QueryRow(ctx, `
			UPDATE empire_alliances SET tag = $2, name = $3, leader_empire_id = $4, banner_color = $5, updated_at = now()
			WHERE id = $1
			RETURNING `+allianceCols,
			alliance.ID, alliance.Tag, alliance.Name, alliance.LeaderEmpireID, alliance.BannerColor,
		))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if err := hydrateAllianceMembersPG(ctx, tx, &a); err != nil {
			return err
		}
		out = a
		return nil
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Alliance{}, ErrConflict
		}
		return Alliance{}, err
	}
	return out, nil
}

func (p *PGStore) DeleteAlliance(ctx context.Context, scope TenantScope, galaxyID, allianceID string) error {
	scope.GalaxyID = galaxyID
	return p.withScope(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM empire_alliances WHERE id = $1 AND ($2 = '' OR galaxy_id = $2)`, allianceID, galaxyID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) UpsertAllianceMember(ctx context.Context, scope TenantScope, galaxyID string, member AllianceMember) (AllianceMember, error) {
	scope.GalaxyID = galaxyID
	var out AllianceMember
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO empire_alliance_members (alliance_id, empire_id, rank)
			VALUES ($1, $2, $3)
			ON CONFLICT (alliance_id, empire_id) DO UPDATE SET rank = EXCLUDED.rank, updated_at = now()
			RETURNING alliance_id, empire_id, rank, joined_at, updated_at
		`, member.AllianceID, member.EmpireID, member.Rank).Scan(
			&out.AllianceID, &out.EmpireID, &out.Rank, &out.JoinedAt, &out.UpdatedAt,
		)
	})
	return out, err
}

func (p *PGStore) DeleteAllianceMember(ctx context.Context, scope TenantScope, galaxyID, allianceID, empireID string) error {
	scope.GalaxyID = galaxyID
	return p.withScope(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM empire_alliance_members WHERE alliance_id = $1 AND empire_id = $2`, allianceID, empireID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) GetEmpireAlliance(ctx context.Context, scope TenantScope, galaxyID, empireID string) (Alliance, AllianceMember, bool, error) {
	scope.GalaxyID = galaxyID
	var outA Alliance
	var outM AllianceMember
	var found bool
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT m.alliance_id, m.empire_id, m.rank, m.joined_at, m.updated_at,
			       a.id, a.galaxy_id, COALESCE(a.org_id::text, ''), a.tag, a.name, a.leader_empire_id, a.banner_color, a.created_at, a.updated_at
			FROM empire_alliance_members m
			INNER JOIN empire_alliances a ON a.id = m.alliance_id
			WHERE m.empire_id = $1 AND ($2 = '' OR a.galaxy_id = $2)
		`, empireID, galaxyID).Scan(
			&outM.AllianceID, &outM.EmpireID, &outM.Rank, &outM.JoinedAt, &outM.UpdatedAt,
			&outA.ID, &outA.GalaxyID, &outA.OrgID, &outA.Tag, &outA.Name, &outA.LeaderEmpireID, &outA.BannerColor, &outA.CreatedAt, &outA.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := hydrateAllianceMembersPG(ctx, tx, &outA); err != nil {
			return err
		}
		found = true
		return nil
	})
	return outA, outM, found, err
}

func (p *PGStore) UpsertDiplomacy(ctx context.Context, scope TenantScope, treaty DiplomacyTreaty) (DiplomacyTreaty, error) {
	if treaty.ID == "" {
		treaty.ID = uuid.NewString()
	}
	scope.GalaxyID = treaty.GalaxyID
	var out DiplomacyTreaty
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO empire_diplomacy (id, galaxy_id, empire_a_id, empire_b_id, status, proposed_by_empire_id, proposal_status, proposed_status, share_star_charts, share_sensors)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			ON CONFLICT (galaxy_id, empire_a_id, empire_b_id) DO UPDATE SET
				status = EXCLUDED.status,
				proposed_by_empire_id = EXCLUDED.proposed_by_empire_id,
				proposal_status = EXCLUDED.proposal_status,
				proposed_status = EXCLUDED.proposed_status,
				share_star_charts = EXCLUDED.share_star_charts,
				share_sensors = EXCLUDED.share_sensors,
				updated_at = now()
			RETURNING id, galaxy_id, empire_a_id, empire_b_id, status, COALESCE(proposed_by_empire_id::text, ''), proposal_status, proposed_status, share_star_charts, share_sensors, updated_at
		`, treaty.ID, treaty.GalaxyID, treaty.EmpireAID, treaty.EmpireBID, treaty.Status,
			nullableUUID(treaty.ProposedByEmpireID), treaty.ProposalStatus, treaty.ProposedStatus,
			treaty.ShareStarCharts, treaty.ShareSensors,
		).Scan(&out.ID, &out.GalaxyID, &out.EmpireAID, &out.EmpireBID, &out.Status, &out.ProposedByEmpireID, &out.ProposalStatus, &out.ProposedStatus, &out.ShareStarCharts, &out.ShareSensors, &out.UpdatedAt)
	})
	return out, err
}

func (p *PGStore) GetDiplomacy(ctx context.Context, scope TenantScope, galaxyID, empireAID, empireBID string) (DiplomacyTreaty, bool, error) {
	scope.GalaxyID = galaxyID
	var out DiplomacyTreaty
	var found bool
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, galaxy_id, empire_a_id, empire_b_id, status, COALESCE(proposed_by_empire_id::text, ''), proposal_status, proposed_status, share_star_charts, share_sensors, updated_at
			FROM empire_diplomacy
			WHERE galaxy_id = $1 AND empire_a_id = $2 AND empire_b_id = $3
		`, galaxyID, empireAID, empireBID).Scan(
			&out.ID, &out.GalaxyID, &out.EmpireAID, &out.EmpireBID, &out.Status, &out.ProposedByEmpireID, &out.ProposalStatus, &out.ProposedStatus, &out.ShareStarCharts, &out.ShareSensors, &out.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListDiplomacy(ctx context.Context, scope TenantScope, galaxyID string) ([]DiplomacyTreaty, error) {
	scope.GalaxyID = galaxyID
	var out []DiplomacyTreaty
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, galaxy_id, empire_a_id, empire_b_id, status, COALESCE(proposed_by_empire_id::text, ''), proposal_status, proposed_status, share_star_charts, share_sensors, updated_at
			FROM empire_diplomacy
			WHERE galaxy_id = $1
			ORDER BY updated_at DESC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d DiplomacyTreaty
			if err := rows.Scan(&d.ID, &d.GalaxyID, &d.EmpireAID, &d.EmpireBID, &d.Status, &d.ProposedByEmpireID, &d.ProposalStatus, &d.ProposedStatus, &d.ShareStarCharts, &d.ShareSensors, &d.UpdatedAt); err != nil {
				return err
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}
