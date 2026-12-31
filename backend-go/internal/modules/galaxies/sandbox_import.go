package galaxies

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// ImportSandboxInput holds the full Local Sandbox -> Solo Cloud Save payload.
type ImportSandboxInput struct {
	Name            string                 `json:"name"`
	Seed            int64                  `json:"seed"`
	Mode            string                 `json:"mode,omitempty"`
	OrgID           string                 `json:"orgId,omitempty"`
	CampaignStage   string                 `json:"campaignStage,omitempty"`
	CurrentStardate *int                   `json:"currentStardate,omitempty"`
	TurnConfig      *TurnConfig            `json:"turnConfig,omitempty"`
	Config          map[string]any         `json:"config,omitempty"`
	QuantizerMap    map[string]any         `json:"quantizerMap,omitempty"`
	Ruleset         map[string]any         `json:"ruleset,omitempty"`
	SnapshotMeta    map[string]any         `json:"snapshotMeta,omitempty"`
	SectorConfigs   []ImportSectorConfig   `json:"sectorConfigs,omitempty"`
	SectorDeltas    []ImportSectorDelta    `json:"sectorDeltas,omitempty"`
	SystemOverrides []ImportSystemOverride `json:"systemOverrides,omitempty"`
	Empires         []ImportEmpire         `json:"empires,omitempty"`
	Molecules       []ImportMolecule       `json:"molecules,omitempty"`
	Loadouts        []ImportLoadout        `json:"loadouts,omitempty"`
}

// ImportSectorConfig describes a local sector config to persist under the new galaxy.
type ImportSectorConfig struct {
	ID         string         `json:"id,omitempty"`
	Coord      string         `json:"coord"`
	Seed       int64          `json:"seed"`
	Config     map[string]any `json:"config,omitempty"`
	CustomName string         `json:"customName,omitempty"`
}

// ImportSectorDelta describes a sparse sector delta linked by sectorCoord or sectorId.
type ImportSectorDelta struct {
	SectorID    string         `json:"sectorId,omitempty"`
	SectorCoord string         `json:"sectorCoord,omitempty"`
	DeltaType   string         `json:"deltaType"`
	TargetKey   string         `json:"targetKey"`
	Payload     map[string]any `json:"payload,omitempty"`
}

// ImportSystemOverride describes a StarGen Seed + Delta system override to import.
type ImportSystemOverride struct {
	SystemKey string         `json:"systemKey"`
	Seed      int64          `json:"seed"`
	Params    map[string]any `json:"params,omitempty"`
	Override  map[string]any `json:"override,omitempty"`
	IsPublic  bool           `json:"isPublic,omitempty"`
}

// ImportEmpire describes a local empire and its claimed systems/planets.
type ImportEmpire struct {
	Name               string            `json:"name"`
	ColorHex           string            `json:"colorHex,omitempty"`
	Color              string            `json:"color,omitempty"`
	Phenotype          map[string]any    `json:"phenotype,omitempty"`
	GovernmentType     string            `json:"governmentType,omitempty"`
	Government         any               `json:"government,omitempty"`
	Ethics             []any             `json:"ethics,omitempty"`
	HomeworldSystemID  string            `json:"homeworldSystemId,omitempty"`
	HomeworldName      string            `json:"homeworldName,omitempty"`
	HomeworldCoord     string            `json:"homeworldCoord,omitempty"`
	HomeworldPlanetKey string            `json:"homeworldPlanetKey,omitempty"`
	IsAI               bool              `json:"isAi,omitempty"`
	Metadata           map[string]any    `json:"metadata,omitempty"`
	ClaimedSystemIDs   []string          `json:"claimedSystemIds,omitempty"`
	ClaimedPlanetKeys  []string          `json:"claimedPlanetKeys,omitempty"`
	PlanetDesignations map[string]string `json:"planetDesignations,omitempty"`
}

// ImportMolecule describes a custom CellDesigner molecule to import.
type ImportMolecule struct {
	Name     string         `json:"name"`
	Role     string         `json:"role,omitempty"`
	Formula  string         `json:"formula,omitempty"`
	Atoms    []any          `json:"atoms,omitempty"`
	Bonds    []any          `json:"bonds,omitempty"`
	IsPublic bool           `json:"isPublic,omitempty"`
	Metadata map[string]any `json:"metadata,omitempty"`
}

// ImportLoadout describes a custom CellDesigner cell loadout to import.
type ImportLoadout struct {
	Name       string         `json:"name"`
	Solvent    string         `json:"solvent,omitempty"`
	Config     map[string]any `json:"config,omitempty"`
	Organelles []any          `json:"organelles,omitempty"`
	IsPublic   bool           `json:"isPublic,omitempty"`
}

// ImportSandboxCounts reports how many records of each entity type were persisted.
type ImportSandboxCounts struct {
	Sectors         int `json:"sectors"`
	Deltas          int `json:"deltas"`
	SystemOverrides int `json:"systemOverrides"`
	Empires         int `json:"empires"`
	Molecules       int `json:"molecules"`
	Loadouts        int `json:"loadouts"`
}

// SandboxImportBundle carries validated normalized entities into Store.ImportSandbox.
type SandboxImportBundle struct {
	SectorConfigs   []ImportSectorConfig
	SectorDeltas    []ImportSectorDelta
	SystemOverrides []ImportSystemOverride
	Empires         []ImportEmpire
	Molecules       []ImportMolecule
	Loadouts        []ImportLoadout
}

var validImportDeltaTypes = map[string]bool{
	"system_add":       true,
	"system_edit":      true,
	"system_delete":    true,
	"hyperlane_add":    true,
	"hyperlane_delete": true,
	"wormhole_edit":    true,
	"nebula_edit":      true,
	"sector_rename":    true,
}

var validImportDesignations = map[string]string{
	"capital":          "Capital",
	"colony":           "Colony",
	"mining":           "Mining",
	"mining outpost":   "Mining Outpost",
	"research":         "Research",
	"research station": "Research Station",
	"fortress":         "Fortress",
	"ecumenopolis":     "Ecumenopolis",
	"industrial hub":   "Industrial Hub",
	"agri-world":       "Agri-World",
	"tourism":          "Tourism Station",
	"tourism station":  "Tourism Station",
	"trade":            "Trade Station",
	"trade station":    "Trade Station",
	"energy":           "Energy Station",
	"energy station":   "Energy Station",
}

var validImportMoleculeRoles = map[string]bool{
	"backbone":   true,
	"sugar":      true,
	"nucleobase": true,
	"amino_acid": true,
	"signaling":  true,
}

var validImportSolvents = map[string]bool{
	"water":   true,
	"ammonia": true,
}

// ImportSandbox atomically imports a Local Sandbox session into a new Solo Cloud Save.
func (s *Service) ImportSandbox(ctx context.Context, actor contracts.Principal, in ImportSandboxInput) (Galaxy, ImportSandboxCounts, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, ImportSandboxCounts{}, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return Galaxy{}, ImportSandboxCounts{}, fmt.Errorf("%w: name is required", ErrInvalidInput)
	}
	mode, ok := NormalizeMode(in.Mode)
	if !ok {
		return Galaxy{}, ImportSandboxCounts{}, fmt.Errorf("%w: mode must be 'sectors' or 'compact'", ErrInvalidInput)
	}
	stage, ok := NormalizeCampaignStage(in.CampaignStage)
	if !ok {
		return Galaxy{}, ImportSandboxCounts{}, fmt.Errorf("%w: invalid campaignStage", ErrInvalidInput)
	}
	stardate := DefaultStardate
	if in.CurrentStardate != nil {
		if *in.CurrentStardate < 0 {
			return Galaxy{}, ImportSandboxCounts{}, fmt.Errorf("%w: currentStardate must be >= 0", ErrInvalidInput)
		}
		stardate = *in.CurrentStardate
	}
	turnCfg := DefaultTurnConfig()
	if in.TurnConfig != nil {
		var err error
		turnCfg, err = NormalizeTurnConfig(*in.TurnConfig)
		if err != nil {
			return Galaxy{}, ImportSandboxCounts{}, err
		}
	}

	bundle, err := validateSandboxBundle(in)
	if err != nil {
		return Galaxy{}, ImportSandboxCounts{}, err
	}

	code, err := generateInviteCode()
	if err != nil {
		return Galaxy{}, ImportSandboxCounts{}, err
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}

	gal := Galaxy{
		ID:              uuid.NewString(),
		OwnerUserID:     actor.UserID,
		OrgID:           orgID,
		Name:            name,
		Seed:            in.Seed,
		Mode:            mode,
		CampaignStage:   stage,
		IsMultiplayer:   false,
		CurrentStardate: stardate,
		TurnConfig:      turnCfg,
		Config:          cloneMap(in.Config),
		QuantizerMap:    cloneMap(in.QuantizerMap),
		IsPublic:        false,
		Visibility:      VisibilityPrivate,
		InviteCode:      code,
		MaxPlayers:      DefaultMaxPlayers,
		Ruleset:         cloneMap(in.Ruleset),
		SnapshotMeta:    cloneMap(in.SnapshotMeta),
	}

	created, counts, err := s.store.ImportSandbox(ctx, actor, gal, GalaxyMember{
		GalaxyID: gal.ID,
		UserID:   actor.UserID,
		Role:     RoleOwner,
	}, bundle)
	if err != nil {
		return Galaxy{}, ImportSandboxCounts{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventSandboxImported,
		GalaxyID: created.ID,
		OrgID:    created.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId": created.ID,
			"name":     created.Name,
			"imported": counts,
		},
	})
	return created, counts, nil
}

func validateSandboxBundle(in ImportSandboxInput) (SandboxImportBundle, error) {
	b := SandboxImportBundle{
		SectorConfigs:   make([]ImportSectorConfig, 0, len(in.SectorConfigs)),
		SectorDeltas:    make([]ImportSectorDelta, 0, len(in.SectorDeltas)),
		SystemOverrides: make([]ImportSystemOverride, 0, len(in.SystemOverrides)),
		Empires:         make([]ImportEmpire, 0, len(in.Empires)),
		Molecules:       make([]ImportMolecule, 0, len(in.Molecules)),
		Loadouts:        make([]ImportLoadout, 0, len(in.Loadouts)),
	}

	sectorClientIDs := map[string]bool{}
	for _, sc := range in.SectorConfigs {
		sc.ID = strings.TrimSpace(sc.ID)
		sc.Coord = strings.TrimSpace(sc.Coord)
		sc.CustomName = strings.TrimSpace(sc.CustomName)
		sc.Config = cloneMap(sc.Config)
		if sc.Seed == 0 {
			sc.Seed = in.Seed
		}
		if sc.ID != "" {
			sectorClientIDs[sc.ID] = true
		}
		b.SectorConfigs = append(b.SectorConfigs, sc)
	}

	for i, d := range in.SectorDeltas {
		d.SectorID = strings.TrimSpace(d.SectorID)
		d.SectorCoord = strings.TrimSpace(d.SectorCoord)
		d.DeltaType = strings.TrimSpace(d.DeltaType)
		d.TargetKey = strings.TrimSpace(d.TargetKey)
		if !validImportDeltaTypes[d.DeltaType] {
			return SandboxImportBundle{}, fmt.Errorf("%w: sectorDeltas[%d].deltaType %q is invalid", ErrInvalidInput, i, d.DeltaType)
		}
		if d.TargetKey == "" {
			return SandboxImportBundle{}, fmt.Errorf("%w: sectorDeltas[%d].targetKey is required", ErrInvalidInput, i)
		}
		if d.SectorCoord == "" && (d.SectorID == "" || !sectorClientIDs[d.SectorID]) {
			return SandboxImportBundle{}, fmt.Errorf("%w: sectorDeltas[%d] must reference a sectorCoord or imported sectorId", ErrInvalidInput, i)
		}
		d.Payload = cloneMap(d.Payload)
		b.SectorDeltas = append(b.SectorDeltas, d)
	}

	for i, ov := range in.SystemOverrides {
		ov.SystemKey = strings.TrimSpace(ov.SystemKey)
		if ov.SystemKey == "" {
			return SandboxImportBundle{}, fmt.Errorf("%w: systemOverrides[%d].systemKey is required", ErrInvalidInput, i)
		}
		if ov.Seed == 0 {
			ov.Seed = in.Seed
		}
		ov.Params = cloneMap(ov.Params)
		ov.Override = cloneMap(ov.Override)
		b.SystemOverrides = append(b.SystemOverrides, ov)
	}

	for i, emp := range in.Empires {
		emp.Name = strings.TrimSpace(emp.Name)
		if emp.Name == "" {
			return SandboxImportBundle{}, fmt.Errorf("%w: empires[%d].name is required", ErrInvalidInput, i)
		}
		color := strings.TrimSpace(emp.ColorHex)
		if color == "" {
			color = strings.TrimSpace(emp.Color)
		}
		if color == "" {
			color = "#10b981"
		}
		emp.ColorHex = color
		emp.GovernmentType = resolveImportGovType(emp.GovernmentType, emp.Government)
		emp.Phenotype = cloneMap(emp.Phenotype)
		emp.Metadata = cloneMap(emp.Metadata)
		normDes := make(map[string]string, len(emp.PlanetDesignations))
		for pk, rawDes := range emp.PlanetDesignations {
			cleanPK := strings.TrimSpace(pk)
			if cleanPK == "" {
				continue
			}
			canon, ok := normalizeImportDesignation(rawDes)
			if !ok {
				return SandboxImportBundle{}, fmt.Errorf("%w: empires[%d] invalid designation %q", ErrInvalidInput, i, rawDes)
			}
			normDes[cleanPK] = canon
		}
		emp.PlanetDesignations = normDes
		b.Empires = append(b.Empires, emp)
	}

	for i, mol := range in.Molecules {
		mol.Name = strings.TrimSpace(mol.Name)
		if mol.Name == "" {
			return SandboxImportBundle{}, fmt.Errorf("%w: molecules[%d].name is required", ErrInvalidInput, i)
		}
		role := strings.ToLower(strings.TrimSpace(mol.Role))
		if role == "" {
			role = "nucleobase"
		}
		if !validImportMoleculeRoles[role] {
			return SandboxImportBundle{}, fmt.Errorf("%w: molecules[%d].role %q is invalid", ErrInvalidInput, i, mol.Role)
		}
		mol.Role = role
		mol.Metadata = cloneMap(mol.Metadata)
		b.Molecules = append(b.Molecules, mol)
	}

	for i, lo := range in.Loadouts {
		lo.Name = strings.TrimSpace(lo.Name)
		if lo.Name == "" {
			return SandboxImportBundle{}, fmt.Errorf("%w: loadouts[%d].name is required", ErrInvalidInput, i)
		}
		solvent := strings.ToLower(strings.TrimSpace(lo.Solvent))
		if solvent == "" {
			solvent = "water"
		}
		if !validImportSolvents[solvent] {
			return SandboxImportBundle{}, fmt.Errorf("%w: loadouts[%d].solvent %q is invalid", ErrInvalidInput, i, lo.Solvent)
		}
		lo.Solvent = solvent
		lo.Config = cloneMap(lo.Config)
		b.Loadouts = append(b.Loadouts, lo)
	}
	return b, nil
}

func normalizeImportDesignation(raw string) (string, bool) {
	key := strings.ToLower(strings.TrimSpace(raw))
	if key == "" {
		return "Colony", true
	}
	canon, ok := validImportDesignations[key]
	return canon, ok
}

func resolveImportGovType(govType string, govAny any) string {
	if t := strings.TrimSpace(govType); t != "" {
		return t
	}
	switch v := govAny.(type) {
	case string:
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	case map[string]any:
		for _, k := range []string{"type", "name", "id"} {
			if s, ok := v[k].(string); ok && strings.TrimSpace(s) != "" {
				return strings.TrimSpace(s)
			}
		}
	}
	return "democracy"
}

func parseSystemIDFromPlanetKey(planetKey string) string {
	trimmed := strings.TrimSpace(planetKey)
	if idx := strings.IndexByte(trimmed, '_'); idx > 0 {
		return trimmed[:idx]
	}
	return trimmed
}
