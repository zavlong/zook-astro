package sector

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// AlienPhenotype mirrors AlienPhenotype in empireData.ts.
type AlienPhenotype struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Icon          string   `json:"icon"`
	Description   string   `json:"description"`
	FavoredBiomes []string `json:"favoredBiomes"`
}

// EmpireEthic mirrors EmpireEthic in empireData.ts.
type EmpireEthic struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Icon        string `json:"icon"`
	OppositeID  string `json:"oppositeId,omitempty"`
	Description string `json:"description"`
}

// EmpireGovernmentType mirrors EmpireGovernmentType in empireData.ts.
type EmpireGovernmentType struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Icon          string   `json:"icon"`
	Description   string   `json:"description"`
	TypicalCivics []string `json:"typicalCivics"`
}

// SectorEmpire mirrors SectorEmpire in empireData.ts.
type SectorEmpire struct {
	ID                 string               `json:"id"`
	Name               string               `json:"name"`
	Color              string               `json:"color"`
	Phenotype          AlienPhenotype       `json:"phenotype"`
	Government         EmpireGovernmentType `json:"government"`
	Ethics             []EmpireEthic        `json:"ethics"`
	HomeworldSystemID  string               `json:"homeworldSystemId"`
	HomeworldName      string               `json:"homeworldName"`
	HomeworldCoord     string               `json:"homeworldCoord"`
	HomeworldPlanetKey string               `json:"homeworldPlanetKey,omitempty"`
	ClaimedSystemIDs   []string             `json:"claimedSystemIds"`
	ClaimedPlanetKeys  []string             `json:"claimedPlanetKeys"`
	PlanetDesignations map[string]string    `json:"planetDesignations,omitempty"`
	CreatedAt          int64                `json:"createdAt"`
}

// EmpireColorEntry represents a named palette color.
type EmpireColorEntry struct {
	Name string `json:"name"`
	Hex  string `json:"hex"`
}

// AlienPhenotypes mirrors ALIEN_PHENOTYPES in empireData.ts.
var AlienPhenotypes = map[string]AlienPhenotype{
	"humanoid": {
		ID: "humanoid", Name: "Humanoid", Icon: "👤",
		Description:   "Bipedal mammalian upright species with high adaptable generalist traits.",
		FavoredBiomes: []string{"Continental", "Temperate", "Savannah"},
	},
	"reptilian": {
		ID: "reptilian", Name: "Reptilian", Icon: "🦎",
		Description:   "Cold-blooded scaled saurian beings with robust thermal resilience and territorial clans.",
		FavoredBiomes: []string{"Arid", "Desert", "Tropical"},
	},
	"avian": {
		ID: "avian", Name: "Avian", Icon: "🦅",
		Description:   "Feathered endotherms with hollow carbon bones and acute spatial-stellar navigation.",
		FavoredBiomes: []string{"Alpine", "Savannah", "Cloud Forests"},
	},
	"arthropoid": {
		ID: "arthropoid", Name: "Arthropoid", Icon: "🦗",
		Description:   "Chitin-armored multi-limbed insectoids structured in hyper-coordinated hive castes.",
		FavoredBiomes: []string{"Subterranean", "Jungle", "Deserts"},
	},
	"molluscoid": {
		ID: "molluscoid", Name: "Molluscoid", Icon: "🐙",
		Description:   "Soft-bodied tentacled amphibious cephalopods adept at fluid pressure and acoustics.",
		FavoredBiomes: []string{"Ocean", "Archipelago", "Trench"},
	},
	"plantoid": {
		ID: "plantoid", Name: "Plantoid", Icon: "🌿",
		Description:   "Photosynthetic cellulose organisms linked via deep soil neural rhizome webs.",
		FavoredBiomes: []string{"Continental", "Tropical", "Garden Worlds"},
	},
	"fungoid": {
		ID: "fungoid", Name: "Fungoid", Icon: "🍄",
		Description:   "Mycelial spore-network organisms flourishing in humid organic decomposition zones.",
		FavoredBiomes: []string{"Swamp", "Fungal Caves", "Dense Rainbelt"},
	},
	"lithoid": {
		ID: "lithoid", Name: "Lithoid", Icon: "💎",
		Description:   "Silicon-crystalline beings sustained through mineral metabolism and tectonic harmonics.",
		FavoredBiomes: []string{"Tomb Worlds", "Barren Craters", "Basalt Plains"},
	},
	"aquatic": {
		ID: "aquatic", Name: "Aquatic", Icon: "🐬",
		Description:   "Hydrodynamic pelagic beings inhabiting immense global oceanic mantle depths.",
		FavoredBiomes: []string{"Ocean Worlds", "Glacial Under-ice", "Pelagic"},
	},
	"synthetic": {
		ID: "synthetic", Name: "Synthetic / Cybernetic", Icon: "🤖",
		Description:   "Self-replicating computational automata or cybernetic neural collectives.",
		FavoredBiomes: []string{"Machine Worlds", "Radiated Worlds", "Any"},
	},
	"energy": {
		ID: "energy", Name: "Energy / Ethereal", Icon: "⚡",
		Description:   "Non-corporeal electromagnetic lifeforms dwelling in high-energy plasma fields.",
		FavoredBiomes: []string{"Plasma Belts", "Auroral Worlds", "Coronal"},
	},
}

// EmpireEthics mirrors EMPIRE_ETHICS in empireData.ts.
var EmpireEthics = map[string]EmpireEthic{
	"militarist":    {ID: "militarist", Name: "Militarist", Icon: "⚔️", OppositeID: "pacifist", Description: "Martial prowess, fleet supremacy, and conquest drive state policy."},
	"pacifist":      {ID: "pacifist", Name: "Pacifist", Icon: "🕊️", OppositeID: "militarist", Description: "Diplomatic consensus, non-violence, and internal prosperity are paramount."},
	"authoritarian": {ID: "authoritarian", Name: "Authoritarian", Icon: "👑", OppositeID: "egalitarian", Description: "Hierarchical social order and supreme central command maintain order."},
	"egalitarian":   {ID: "egalitarian", Name: "Egalitarian", Icon: "⚖️", OppositeID: "authoritarian", Description: "Democratic liberties, individual merit, and equal representation for all."},
	"materialist":   {ID: "materialist", Name: "Materialist", Icon: "🔬", OppositeID: "spiritualist", Description: "Empirical rationalism, automation, and technological ascendancy."},
	"spiritualist":  {ID: "spiritualist", Name: "Spiritualist", Icon: "✨", OppositeID: "materialist", Description: "Cosmic consciousness, psionic mysteries, and sacred reverence."},
	"xenophile":     {ID: "xenophile", Name: "Xenophile", Icon: "🤝", OppositeID: "xenophobe", Description: "Active celebration of diverse species, cultural exchange, and migration."},
	"xenophobe":     {ID: "xenophobe", Name: "Xenophobe", Icon: "🛡️", OppositeID: "xenophile", Description: "Species preservation, planetary purity, and suspicion of outsiders."},
	"gestalt":       {ID: "gestalt", Name: "Gestalt Consciousness", Icon: "🧠", Description: "Billions of semi-autonomous bodies united under an indivisible hivemind."},
}

// EmpireGovernments mirrors EMPIRE_GOVERNMENTS in empireData.ts.
var EmpireGovernments = map[string]EmpireGovernmentType{
	"democracy": {
		ID: "democracy", Name: "Representative Democracy", Icon: "🗳️",
		Description:   "Rulers are chosen via open interstellar elections and planetary assemblies.",
		TypicalCivics: []string{"Beacon of Liberty", "Citizen Service", "Idealistic Foundation"},
	},
	"oligarchy": {
		ID: "oligarchy", Name: "Corporate Directorate", Icon: "💼",
		Description:   "Leadership is selected by influential merchant cartels and industrial boards.",
		TypicalCivics: []string{"Corporate Dominance", "Ruthless Competition", "Technological Concession"},
	},
	"autocracy": {
		ID: "autocracy", Name: "Imperial Dynastic Realm", Icon: "👑",
		Description:   "Absolute dynastic sovereign with unquestioned rule across star systems.",
		TypicalCivics: []string{"Aristocratic Elite", "Philosopher King", "Imperial Cult"},
	},
	"technocracy": {
		ID: "technocracy", Name: "Technocratic Directorate", Icon: "🧪",
		Description:   "Scientific and analytical ministers govern based on empirical optimization.",
		TypicalCivics: []string{"Scientific Ascendancy", "Mechanized Logistics", "Calculated Consensus"},
	},
	"theocracy": {
		ID: "theocracy", Name: "Theocratic Synod", Icon: "⛪",
		Description:   "High hierophants and spiritual dogmas guide celestial legislation.",
		TypicalCivics: []string{"Exalted Priesthood", "Sacred Asceticism", "Divine Mandate"},
	},
	"hivemind": {
		ID: "hivemind", Name: "Hive Mind / Collective", Icon: "🌐",
		Description:   "A single psionic or biological consciousness acting as an indivisible whole.",
		TypicalCivics: []string{"Subsumed Will", "One Mind", "Pooled Synapses"},
	},
	"feudal": {
		ID: "feudal", Name: "Feudal Star League", Icon: "🛡️",
		Description:   "Sworn baronies, warrior clans, and planetary lords loyal to a high chancellor.",
		TypicalCivics: []string{"Feudal Realm", "Warrior Culture", "Martial Clans"},
	},
}

// EmpireColorPalette mirrors EMPIRE_COLOR_PALETTE in empireData.ts.
var EmpireColorPalette = []EmpireColorEntry{
	{Name: "Emerald", Hex: "#10b981"},
	{Name: "Violet", Hex: "#8b5cf6"},
	{Name: "Solar Amber", Hex: "#f59e0b"},
	{Name: "Crimson", Hex: "#ef4444"},
	{Name: "Cyan Neon", Hex: "#06b6d4"},
	{Name: "Magenta", Hex: "#ec4899"},
	{Name: "Cobalt", Hex: "#3b82f6"},
	{Name: "Lime", Hex: "#84cc16"},
	{Name: "Radiant Orange", Hex: "#f97316"},
	{Name: "Indigo", Hex: "#6366f1"},
	{Name: "Rose", Hex: "#f43f5e"},
	{Name: "Teal", Hex: "#14b8a6"},
	{Name: "Gold", Hex: "#eab308"},
	{Name: "Sky Blue", Hex: "#0ea5e9"},
}

// MakePlanetKey mirrors makePlanetKey in empireGen.ts.
func MakePlanetKey(systemID, planetRole string) string {
	return systemID + "_" + planetRole
}

// MakeMoonKey mirrors makeMoonKey in empireGen.ts.
func MakeMoonKey(systemID string, zoneIdx, bodyIdx, moonIdx int) string {
	return MakePlanetKey(systemID, fmt.Sprintf("z%d_p%d_m%d", zoneIdx, bodyIdx+1, moonIdx+1))
}

var (
	reMoonKey   = regexp.MustCompile(`(?i)^z(\d+)_p(\d+)_m(\d+)$`)
	reZoneKey   = regexp.MustCompile(`(?i)^z(\d+)_p(\d+)$`)
	reSimpleKey = regexp.MustCompile(`(?i)^p(\d+)$`)
)

// ParsePlanetKey mirrors parsePlanetKey in empireGen.ts.
func ParsePlanetKey(planetKey string) (systemID, planetRole, label string) {
	idx := strings.IndexByte(planetKey, '_')
	if idx == -1 {
		return planetKey, "", "Planet"
	}
	systemID = planetKey[:idx]
	planetRole = planetKey[idx+1:]

	if m := reMoonKey.FindStringSubmatch(planetRole); m != nil {
		zIdx, _ := strconv.Atoi(m[1])
		pNum, _ := strconv.Atoi(m[2])
		mNum, _ := strconv.Atoi(m[3])
		return systemID, planetRole, fmt.Sprintf("Star %c · Planet %d · Moon %d", rune('A'+zIdx), pNum, mNum)
	}
	if m := reZoneKey.FindStringSubmatch(planetRole); m != nil {
		zIdx, _ := strconv.Atoi(m[1])
		pNum, _ := strconv.Atoi(m[2])
		return systemID, planetRole, fmt.Sprintf("Star %c · Planet %d", rune('A'+zIdx), pNum)
	}
	if m := reSimpleKey.FindStringSubmatch(planetRole); m != nil {
		return systemID, planetRole, "Planet " + m[1]
	}
	cleanRole := strings.TrimSpace(strings.NewReplacer("-", " ", "_", " ").Replace(planetRole))
	if cleanRole != "" {
		return systemID, planetRole, strings.ToUpper(cleanRole[:1]) + cleanRole[1:] + " World"
	}
	return systemID, planetRole, "Planet"
}
