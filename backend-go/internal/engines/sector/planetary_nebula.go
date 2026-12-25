package sector

import (
	"fmt"
	"math"
	"regexp"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// PlanetaryNebulaSpawnChance is the default 1% spawn probability for dead remnants.
const PlanetaryNebulaSpawnChance = 0.01

var (
	reNSPSR     = regexp.MustCompile(`\b(ns|psr)\b`)
	reWD        = regexp.MustCompile(`\bwd\b`)
	reWDSpecPre = regexp.MustCompile(`(?i)^d[abcoqz]`)
)

// ClassifyDeadStarRemnant classifies a star as 'WD', 'NS', 'BH', or "" (excluding SMBHs).
func ClassifyDeadStarRemnant(star StarNode) string {
	cat := strings.ToLower(star.Category)
	sp := strings.TrimSpace(star.SpectralType)
	spLow := strings.ToLower(sp)

	if star.Mass > 999999 || strings.Contains(cat, "supermassive") || strings.Contains(spLow, "smbh") {
		return ""
	}
	if strings.Contains(cat, "black hole") ||
		strings.Contains(spLow, "black hole") ||
		spLow == "bh" ||
		strings.HasPrefix(spLow, "bh ") ||
		strings.HasPrefix(spLow, "bh(") ||
		strings.Contains(spLow, "/ bh") {
		return "BH"
	}
	if strings.Contains(cat, "neutron") ||
		strings.Contains(spLow, "neutron") ||
		strings.Contains(spLow, "pulsar") ||
		reNSPSR.MatchString(spLow) {
		return "NS"
	}
	if strings.Contains(cat, "white dwarf") ||
		strings.Contains(spLow, "white dwarf") ||
		reWD.MatchString(spLow) ||
		reWDSpecPre.MatchString(sp) {
		return "WD"
	}
	return ""
}

type nebulaPalette struct {
	inner  string
	outer  string
	accent string
}

var wdPalettes = []nebulaPalette{
	{inner: "#22d3ee", outer: "#f43f5e", accent: "#a78bfa"},
	{inner: "#34d399", outer: "#fb7185", accent: "#67e8f9"},
	{inner: "#38bdf8", outer: "#e879f9", accent: "#fde047"},
	{inner: "#5eead4", outer: "#f97316", accent: "#c084fc"},
}

var snrPalettes = []nebulaPalette{
	{inner: "#60a5fa", outer: "#ef4444", accent: "#e879f9"},
	{inner: "#38bdf8", outer: "#f97316", accent: "#c084fc"},
	{inner: "#818cf8", outer: "#f43f5e", accent: "#22d3ee"},
	{inner: "#2dd4bf", outer: "#dc2626", accent: "#fde68a"},
}

var wdNamesByMorph = map[string][]string{
	"ring": {
		"Helix-Class Ring Nebula",
		"Lyra Toroidal Nebula",
		"Southern Ring Emission Shell",
		"Annular Ionization Shroud",
	},
	"bipolar": {
		"Bipolar Ionization Shroud",
		"Hourglass Planetary Nebula",
		"Butterfly Outflow Nebula",
		"Twin-Lobe Bipolar Veil",
	},
	"cats-eye": {
		"Cat's Eye Multi-Shell Nebula",
		"Saturn-Type Nested Shell",
		"Eskimo Concentric Nebula",
		"Spirograph Ionization Shell",
	},
}

var snrNames = []string{
	"Crab-Type Remnant Nebula",
	"Vela Filamentary Shroud",
	"Pulsar Wind Synchrotron Shell",
	"Cassiopeia Shock Remnant",
	"Expanding Supernova Veil",
}

// GeneratePlanetaryNebulaForSystem mirrors generatePlanetaryNebulaForSystem in planetaryNebulaGen.ts.
func GeneratePlanetaryNebulaForSystem(stars []StarNode, seedInput any, chance float64) *PlanetaryNebulaData {
	if len(stars) == 0 {
		return nil
	}

	type remnantEntry struct {
		star StarNode
		cls  string
	}
	var remnants []remnantEntry
	for _, st := range stars {
		if cls := ClassifyDeadStarRemnant(st); cls != "" {
			remnants = append(remnants, remnantEntry{star: st, cls: cls})
		}
	}
	if len(remnants) == 0 {
		return nil
	}

	seedStr := fmt.Sprintf("%v::pn", seedInput)
	rand := prng.NewMulberry32(prng.FNV1a32(seedStr))
	if rand.Next() >= chance {
		return nil
	}

	picked := remnants[int(math.Floor(rand.Next()*float64(len(remnants))))]
	isSNR := picked.cls == "NS" || picked.cls == "BH"

	var morphology, name string
	var palette nebulaPalette
	var radiusLy, ageKyr float64
	var expansionKmS int

	if isSNR {
		morphology = "crab-snr"
		name = snrNames[int(math.Floor(rand.Next()*float64(len(snrNames))))]
		palette = snrPalettes[int(math.Floor(rand.Next()*float64(len(snrPalettes))))]
		radiusLy = RoundFixed(1.4+rand.Next()*6.1, 2)
		expansionKmS = int(JSRound(450 + rand.Next()*2150))
		ageKyr = RoundFixed(1.5+rand.Next()*28.5, 1)
	} else {
		roll := rand.Next()
		if roll < 0.38 {
			morphology = "ring"
		} else if roll < 0.72 {
			morphology = "bipolar"
		} else {
			morphology = "cats-eye"
		}
		namePool := wdNamesByMorph[morphology]
		name = namePool[int(math.Floor(rand.Next()*float64(len(namePool))))]
		palette = wdPalettes[int(math.Floor(rand.Next()*float64(len(wdPalettes))))]
		radiusLy = RoundFixed(0.18+rand.Next()*1.72, 2)
		expansionKmS = int(JSRound(18 + rand.Next()*37))
		ageKyr = RoundFixed(2.5+rand.Next()*39.5, 1)
	}

	hostLabel := picked.star.Label
	if hostLabel == "" {
		hostLabel = "A"
	}
	kind := "planetary-nebula"
	if isSNR {
		kind = "supernova-remnant"
	}

	return &PlanetaryNebulaData{
		Name:             name,
		Kind:             kind,
		Morphology:       morphology,
		HostStarLabel:    hostLabel,
		HostRemnantClass: picked.cls,
		InnerColorHex:    palette.inner,
		OuterColorHex:    palette.outer,
		AccentColorHex:   palette.accent,
		RadiusLy:         radiusLy,
		ExpansionKmS:     expansionKmS,
		AgeKyr:           ageKyr,
		TiltX:            RoundFixed((rand.Next()-0.5)*1.4, 3),
		TiltZ:            RoundFixed((rand.Next()-0.5)*1.4, 3),
		Seed:             int(JSRound(rand.Next() * 10000)),
	}
}
