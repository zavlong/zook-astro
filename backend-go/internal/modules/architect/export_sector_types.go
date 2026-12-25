package architect

import (
	"fmt"
	"strings"
)

// ============================================================================
// Sector Export & Import Types
// ============================================================================

type SectorHexConfig struct {
	Seed             int64    `json:"seed"`
	Name             string   `json:"name,omitempty"`
	Coord            string   `json:"coord,omitempty"`
	Columns          int      `json:"columns"`
	Rows             int      `json:"rows"`
	Density          float64  `json:"density"`
	MeanAge          float64  `json:"meanAge"`
	AgeSigma         float64  `json:"ageSigma"`
	AgeRange         *float64 `json:"ageRange,omitempty"`
	AgeDistribution  string   `json:"ageDistribution,omitempty"`
	MetallicityMean  float64  `json:"metallicityMean"`
	MetallicitySigma float64  `json:"metallicitySigma"`
	HasNebula        bool     `json:"hasNebula,omitempty"`
}

type SectorNebulaBlob struct {
	CX        float64 `json:"cx"`
	CY        float64 `json:"cy"`
	RX        float64 `json:"rx"`
	RY        float64 `json:"ry"`
	Rotation  float64 `json:"rotation"`
	CoreColor string  `json:"coreColor"`
	MidColor  string  `json:"midColor"`
	Opacity   float64 `json:"opacity"`
}

type SectorNebula struct {
	Name        string             `json:"name"`
	Type        string             `json:"type"`
	Description string             `json:"description"`
	Blobs       []SectorNebulaBlob `json:"blobs"`
	DustLanes   []any              `json:"dustLanes"`
}

type SectorHexSystem struct {
	ID                  string                     `json:"id"`
	Name                string                     `json:"name"`
	Coord               string                     `json:"coord"`
	Col                 int                        `json:"col"`
	Row                 int                        `json:"row"`
	X                   float64                    `json:"x"`
	Y                   float64                    `json:"y"`
	ParsecX             float64                    `json:"parsecX"`
	ParsecY             float64                    `json:"parsecY"`
	InfluenceRadius     float64                    `json:"influenceRadius"`
	PrimaryClass        string                     `json:"primaryClass"`
	SpectralCat         string                     `json:"spectralCat"`
	Mass                float64                    `json:"mass"`
	PrimaryMass         float64                    `json:"primaryMass"`
	Age                 float64                    `json:"age"`
	Metallicity         float64                    `json:"metallicity"`
	Teff                float64                    `json:"teff"`
	LumLsun             float64                    `json:"lumLsun"`
	ColorHex            string                     `json:"colorHex"`
	GlowColor           string                     `json:"glowColor,omitempty"`
	IsRemnant           bool                       `json:"isRemnant"`
	RemnantType         *string                    `json:"remnantType,omitempty"`
	NStars              int                        `json:"nStars"`
	ArchName            string                     `json:"archName"`
	CompanionStars      []RealisticStarNode        `json:"companionStars,omitempty"`
	PlanetCount         int                        `json:"planetCount"`
	BeltCount           int                        `json:"beltCount"`
	CandidateHabitable  bool                       `json:"candidateHabitable"`
	HabitableWorldCount int                        `json:"habitableWorldCount,omitempty"`
	HabitableTypes      []string                   `json:"habitableTypes,omitempty"`
	IsGiantSystem       bool                       `json:"isGiantSystem,omitempty"`
	SysResult           *RealisticStarSystemResult `json:"sysResult,omitempty"`
}

type SectorHexCell struct {
	Col    int              `json:"col"`
	Row    int              `json:"row"`
	Coord  string           `json:"coord"`
	System *SectorHexSystem `json:"system"`
}

type SectorHyperlane struct {
	ID          string  `json:"id"`
	SourceID    string  `json:"sourceId"`
	TargetID    string  `json:"targetId"`
	SourceCoord string  `json:"sourceCoord"`
	TargetCoord string  `json:"targetCoord"`
	X1          float64 `json:"x1"`
	Y1          float64 `json:"y1"`
	X2          float64 `json:"x2"`
	Y2          float64 `json:"y2"`
	LengthPx    float64 `json:"lengthPx"`
	LengthLy    float64 `json:"lengthLy"`
	IsEdgeLane  bool    `json:"isEdgeLane,omitempty"`
	IsWormhole  bool    `json:"isWormhole,omitempty"`
}

type SectorStats struct {
	TotalHexes          int     `json:"totalHexes"`
	OccupiedHexes       int     `json:"occupiedHexes"`
	OccupancyPct        float64 `json:"occupancyPct"`
	TotalStars          int     `json:"totalStars"`
	HyperlaneCount      int     `json:"hyperlaneCount"`
	OBCount             int     `json:"obCount"`
	AFCount             int     `json:"afCount"`
	GCount              int     `json:"gCount"`
	KMCount             int     `json:"kmCount"`
	RemnantCount        int     `json:"remnantCount"`
	MultipleSystemCount int     `json:"multipleSystemCount"`
	HeavyMassCount      int     `json:"heavyMassCount"`
	GiantCount          int     `json:"giantCount"`
	HabitableCount      int     `json:"habitableCount"`
	NonMsCount          int     `json:"nonMsCount"`
}

type SectorHexVertex struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type SectorHexGridData struct {
	Config             SectorHexConfig   `json:"config"`
	SectorWidth        float64           `json:"sectorWidth"`
	SectorHeight       float64           `json:"sectorHeight"`
	ParsecWidth        float64           `json:"parsecWidth"`
	ParsecHeight       float64           `json:"parsecHeight"`
	Cells              []SectorHexCell   `json:"cells"`
	Systems            []SectorHexSystem `json:"systems"`
	Hyperlanes         []SectorHyperlane `json:"hyperlanes"`
	IntegratedColorHex string            `json:"integratedColorHex"`
	HasNebula          bool              `json:"hasNebula"`
	Nebula             *SectorNebula     `json:"nebula"`
	HexRadius          float64           `json:"hexRadius"`
	HexCenterX         float64           `json:"hexCenterX"`
	HexCenterY         float64           `json:"hexCenterY"`
	HexPoints          string            `json:"hexPoints"`
	HexInnerPoints     string            `json:"hexInnerPoints"`
	HexVertices        []SectorHexVertex `json:"hexVertices"`
	Stats              SectorStats       `json:"stats"`
}

type SectorEmpirePhenotype struct {
	Name string `json:"name"`
}

type SectorEmpire struct {
	ID                string                 `json:"id"`
	Name              string                 `json:"name"`
	Color             string                 `json:"color"`
	Phenotype         *SectorEmpirePhenotype `json:"phenotype,omitempty"`
	HomeworldSystemID string                 `json:"homeworldSystemId"`
	HomeworldName     string                 `json:"homeworldName"`
	ClaimedSystemIDs  []string               `json:"claimedSystemIds"`
}

type SectorExportBundle struct {
	Format         string            `json:"format"`
	ExportedAt     string            `json:"exportedAt"`
	Config         SectorHexConfig   `json:"config"`
	GridData       SectorHexGridData `json:"gridData"`
	Empires        []SectorEmpire    `json:"empires"`
	ActiveEmpireID *string           `json:"activeEmpireId"`
}

type ParsedSectorImportResult struct {
	SourceFormat   string            `json:"sourceFormat"`
	Config         SectorHexConfig   `json:"config"`
	GridData       SectorHexGridData `json:"gridData"`
	Empires        []SectorEmpire    `json:"empires,omitempty"`
	ActiveEmpireID *string           `json:"activeEmpireId,omitempty"`
}

func formatHexCoord(col, row int) string {
	return fmt.Sprintf("%02d%02d", col, row)
}

func classifySpectralCatFromType(spectralType string, isRemnant bool) string {
	if isRemnant {
		return "remnant"
	}
	s := strings.ToUpper(strings.TrimSpace(spectralType))
	if strings.HasPrefix(s, "O") || strings.HasPrefix(s, "B") {
		return "ob"
	}
	if strings.HasPrefix(s, "A") || strings.HasPrefix(s, "F") {
		return "af"
	}
	if strings.HasPrefix(s, "G") {
		return "g"
	}
	return "km"
}
