package celldesigner

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

// Domain event topics emitted by the celldesigner module.
const (
	EventMoleculeCreated = "celldesigner.molecule_created"
	EventMoleculeUpdated = "celldesigner.molecule_updated"
	EventMoleculeDeleted = "celldesigner.molecule_deleted"
	EventLoadoutSaved    = "celldesigner.loadout_saved"
	EventLoadoutDeleted  = "celldesigner.loadout_deleted"
)

// Sentinel errors returned by celldesigner service and store operations.
var (
	ErrNotFound     = errors.New("celldesigner: resource not found")
	ErrForbidden    = errors.New("celldesigner: forbidden")
	ErrUnauthorized = errors.New("celldesigner: authentication required")
	ErrBadRequest   = errors.New("celldesigner: invalid request")
)

// ElementSpec mirrors ELEMENT_CATALOG in frontend/src/core/celldesigner/customMolecule.ts.
type ElementSpec struct {
	Symbol  string
	Name    string
	Mass    float64
	Valence int
}

// AllowedElements defines the exact element palette supported by Zook Astro CellDesigner.
var AllowedElements = map[string]ElementSpec{
	"C":  {Symbol: "C", Name: "Carbon", Mass: 12.01, Valence: 4},
	"N":  {Symbol: "N", Name: "Nitrogen", Mass: 14.01, Valence: 3},
	"O":  {Symbol: "O", Name: "Oxygen", Mass: 16.0, Valence: 2},
	"H":  {Symbol: "H", Name: "Hydrogen", Mass: 1.008, Valence: 1},
	"P":  {Symbol: "P", Name: "Phosphorus", Mass: 30.97, Valence: 5},
	"S":  {Symbol: "S", Name: "Sulfur", Mass: 32.06, Valence: 2},
	"B":  {Symbol: "B", Name: "Boron", Mass: 10.81, Valence: 3},
	"Fe": {Symbol: "Fe", Name: "Iron", Mass: 55.85, Valence: 4},
	"Cu": {Symbol: "Cu", Name: "Copper", Mass: 63.55, Valence: 2},
}

var formulaElementOrder = []string{"C", "H", "N", "O", "P", "S", "B", "Fe", "Cu"}

// AllowedMoleculeRoles matches CustomMoleculeRole in customMolecule.ts.
var AllowedMoleculeRoles = map[string]bool{
	"backbone":   true,
	"sugar":      true,
	"nucleobase": true,
	"amino_acid": true,
	"signaling":  true,
}

// AllowedSolvents matches SolventType in celldesigner/types.ts.
var AllowedSolvents = map[string]bool{
	"water":   true,
	"ammonia": true,
}

// Atom mirrors CustomAtom in frontend/src/core/celldesigner/customMolecule.ts.
type Atom struct {
	ID      int     `json:"id"`
	Element string  `json:"element"`
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	Z       float64 `json:"z"`
}

// Bond mirrors CustomBond in frontend/src/core/celldesigner/customMolecule.ts.
type Bond struct {
	ID    int `json:"id"`
	A     int `json:"a"`
	B     int `json:"b"`
	Order int `json:"order"`
}

// MoleculeRecord is the persisted cloud representation of a CustomMolecule.
type MoleculeRecord struct {
	ID          string         `json:"id"`
	OwnerUserID string         `json:"ownerUserId"`
	OrgID       string         `json:"orgId,omitempty"`
	Name        string         `json:"name"`
	Role        string         `json:"role"`
	Formula     string         `json:"formula"`
	NextID      int            `json:"nextId"`
	Atoms       []Atom         `json:"atoms"`
	Bonds       []Bond         `json:"bonds"`
	IsPublic    bool           `json:"isPublic"`
	Metadata    map[string]any `json:"metadata,omitempty"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// MoleculeInput is the create/update payload for a CustomMolecule.
type MoleculeInput struct {
	Name     string         `json:"name"`
	Role     string         `json:"role"`
	NextID   int            `json:"nextId,omitempty"`
	Atoms    []Atom         `json:"atoms"`
	Bonds    []Bond         `json:"bonds"`
	IsPublic bool           `json:"isPublic"`
	OrgID    string         `json:"orgId,omitempty"`
	Metadata map[string]any `json:"metadata,omitempty"`
}

// MoleculeExportItem matches CustomMolecule in customMolecule.ts for import/export parity.
type MoleculeExportItem struct {
	ID       string `json:"id"`
	Role     string `json:"role"`
	Name     string `json:"name"`
	Formula  string `json:"formula,omitempty"`
	NextID   int    `json:"nextId"`
	Atoms    []Atom `json:"atoms"`
	Bonds    []Bond `json:"bonds"`
	IsPublic bool   `json:"isPublic,omitempty"`
}

// LoadoutRecord is a saved biochemistry & organelle configuration.
type LoadoutRecord struct {
	ID          string           `json:"id"`
	OwnerUserID string           `json:"ownerUserId"`
	OrgID       string           `json:"orgId,omitempty"`
	Name        string           `json:"name"`
	Solvent     string           `json:"solvent"`
	Config      map[string]any   `json:"config"`
	Organelles  []map[string]any `json:"organelles"`
	IsPublic    bool             `json:"isPublic"`
	RemixCount  int              `json:"remixCount"`
	CreatedAt   time.Time        `json:"createdAt"`
	UpdatedAt   time.Time        `json:"updatedAt"`
}

// LoadoutInput is the create/update payload for a biochemistry loadout.
type LoadoutInput struct {
	Name       string           `json:"name"`
	Solvent    string           `json:"solvent"`
	Config     map[string]any   `json:"config"`
	Organelles []map[string]any `json:"organelles"`
	IsPublic   bool             `json:"isPublic"`
	OrgID      string           `json:"orgId,omitempty"`
}

// ListFilter filters molecule and loadout list queries.
type ListFilter struct {
	Scope   string // "mine" | "public" | "all"
	Role    string
	Solvent string
	Query   string
}

// ValidateAndNormalizeMolecule enforces server-side chemical integrity:
//   - Non-empty name and valid role
//   - 1..512 atoms with unique positive IDs, finite 3D coordinates, and valid element symbols (C/N/O/H/P/S/B/Fe/Cu)
//   - Bonds with order 1..3, distinct valid atom IDs, and no duplicate atom pairs
//   - Derives canonical Hill-order formula and molecular weight metadata
func ValidateAndNormalizeMolecule(in MoleculeInput) (MoleculeInput, string, float64, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return in, "", 0, fmt.Errorf("%w: molecule name is required", ErrBadRequest)
	}
	in.Role = strings.ToLower(strings.TrimSpace(in.Role))
	if in.Role == "" {
		in.Role = "nucleobase"
	}
	if !AllowedMoleculeRoles[in.Role] {
		return in, "", 0, fmt.Errorf("%w: invalid molecule role %q", ErrBadRequest, in.Role)
	}
	if len(in.Atoms) == 0 {
		return in, "", 0, fmt.Errorf("%w: molecule must contain at least one atom", ErrBadRequest)
	}
	if len(in.Atoms) > 512 {
		return in, "", 0, fmt.Errorf("%w: molecule exceeds maximum of 512 atoms", ErrBadRequest)
	}
	if len(in.Bonds) > 1024 {
		return in, "", 0, fmt.Errorf("%w: molecule exceeds maximum of 1024 bonds", ErrBadRequest)
	}

	atomByID := make(map[int]Atom, len(in.Atoms))
	counts := make(map[string]int, len(formulaElementOrder))
	maxID := 0
	var mw float64

	normAtoms := make([]Atom, len(in.Atoms))
	for i, a := range in.Atoms {
		if a.ID <= 0 {
			return in, "", 0, fmt.Errorf("%w: atom[%d] must have a positive id", ErrBadRequest, i)
		}
		if _, dup := atomByID[a.ID]; dup {
			return in, "", 0, fmt.Errorf("%w: duplicate atom id %d", ErrBadRequest, a.ID)
		}
		spec, ok := AllowedElements[strings.TrimSpace(a.Element)]
		if !ok {
			return in, "", 0, fmt.Errorf("%w: invalid element symbol %q (allowed: C, N, O, H, P, S, B, Fe, Cu)", ErrBadRequest, a.Element)
		}
		if math.IsNaN(a.X) || math.IsInf(a.X, 0) || math.IsNaN(a.Y) || math.IsInf(a.Y, 0) || math.IsNaN(a.Z) || math.IsInf(a.Z, 0) {
			return in, "", 0, fmt.Errorf("%w: atom %d has non-finite coordinates", ErrBadRequest, a.ID)
		}
		a.Element = spec.Symbol
		atomByID[a.ID] = a
		normAtoms[i] = a
		counts[spec.Symbol]++
		mw += spec.Mass
		if a.ID > maxID {
			maxID = a.ID
		}
	}

	seenPairs := make(map[[2]int]bool, len(in.Bonds))
	normBonds := make([]Bond, len(in.Bonds))
	for i, b := range in.Bonds {
		if b.Order < 1 || b.Order > 3 {
			return in, "", 0, fmt.Errorf("%w: bond[%d] order must be 1, 2, or 3 (got %d)", ErrBadRequest, i, b.Order)
		}
		if b.A == b.B {
			return in, "", 0, fmt.Errorf("%w: bond[%d] cannot connect atom %d to itself", ErrBadRequest, i, b.A)
		}
		if _, ok := atomByID[b.A]; !ok {
			return in, "", 0, fmt.Errorf("%w: bond[%d] references missing atom id %d", ErrBadRequest, i, b.A)
		}
		if _, ok := atomByID[b.B]; !ok {
			return in, "", 0, fmt.Errorf("%w: bond[%d] references missing atom id %d", ErrBadRequest, i, b.B)
		}
		pair := [2]int{b.A, b.B}
		if pair[0] > pair[1] {
			pair[0], pair[1] = pair[1], pair[0]
		}
		if seenPairs[pair] {
			return in, "", 0, fmt.Errorf("%w: duplicate bond between atoms %d and %d", ErrBadRequest, pair[0], pair[1])
		}
		seenPairs[pair] = true
		if b.ID <= 0 {
			maxID++
			b.ID = maxID
		} else if b.ID > maxID {
			maxID = b.ID
		}
		normBonds[i] = b
	}

	in.Atoms = normAtoms
	in.Bonds = normBonds
	if in.NextID <= maxID {
		in.NextID = maxID + 1
	}

	var fb strings.Builder
	for _, sym := range formulaElementOrder {
		c := counts[sym]
		if c == 0 {
			continue
		}
		fb.WriteString(sym)
		if c > 1 {
			fmt.Fprintf(&fb, "%d", c)
		}
	}
	formula := fb.String()
	mwRounded := math.Round(mw*10) / 10
	return in, formula, mwRounded, nil
}

// ValidateAndNormalizeLoadout validates biochemistry & organelle loadout input.
func ValidateAndNormalizeLoadout(in LoadoutInput) (LoadoutInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return in, fmt.Errorf("%w: loadout name is required", ErrBadRequest)
	}
	in.Solvent = strings.ToLower(strings.TrimSpace(in.Solvent))
	if in.Solvent == "" {
		in.Solvent = "water"
	}
	if !AllowedSolvents[in.Solvent] {
		return in, fmt.Errorf("%w: invalid solvent %q (allowed: water, ammonia)", ErrBadRequest, in.Solvent)
	}
	if in.Config == nil {
		in.Config = map[string]any{}
	}
	if in.Organelles == nil {
		in.Organelles = []map[string]any{}
	}
	if len(in.Organelles) > 128 {
		return in, fmt.Errorf("%w: loadout exceeds maximum of 128 organelles", ErrBadRequest)
	}
	return in, nil
}
