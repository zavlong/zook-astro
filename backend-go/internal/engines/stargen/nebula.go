package stargen

import (
	"math"
	"regexp"
	"strings"
)

// PlanetaryNebulaSpawnChance is the default 1% chance for dead stellar remnants.
const PlanetaryNebulaSpawnChance = 0.01

var (
	nsWordRe = regexp.MustCompile(`\b(ns|psr)\b`)
	wdWordRe = regexp.MustCompile(`\bwd\b`)
	wdSpecRe = regexp.MustCompile(`(?i)^d[abcoqz]`)
)

// ClassifyDeadStarRemnant classifies a star as "WD", "NS", or "BH", excluding SMBHs.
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
		nsWordRe.MatchString(spLow) {
		return "NS"
	}
	if strings.Contains(cat, "white dwarf") ||
		strings.Contains(spLow, "white dwarf") ||
		wdWordRe.MatchString(spLow) ||
		wdSpecRe.MatchString(sp) {
		return "WD"
	}
	return ""
}

type nebulaPalette struct {
	inner  string
	outer  string
	accent string
}

var wdNebulaPalettes = []nebulaPalette{
	{inner: "#22d3ee", outer: "#f43f5e", accent: "#a78bfa"},
	{inner: "#34d399", outer: "#fb7185", accent: "#67e8f9"},
	{inner: "#38bdf8", outer: "#e879f9", accent: "#fde047"},
	{inner: "#5eead4", outer: "#f97316", accent: "#c084fc"},
}

var snrNebulaPalettes = []nebulaPalette{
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

// GeneratePlanetaryNebulaForSystem deterministically generates a planetary nebula or
// supernova remnant shell for dead star systems using an independent FNV-1a + Mulberry32 stream.
func GeneratePlanetaryNebulaForSystem(stars []StarNode, seedInput string, chance float64) *PlanetaryNebulaData {
	if len(stars) == 0 {
		return nil
	}
	type remnantEntry struct {
		star StarNode
		cls  string
	}
	var remnants []remnantEntry
	for _, s := range stars {
		if cls := ClassifyDeadStarRemnant(s); cls != "" {
			remnants = append(remnants, remnantEntry{star: s, cls: cls})
		}
	}
	if len(remnants) == 0 {
		return nil
	}

	seed := FNV1aHash(seedInput + "::pn")
	randFn := Mulberry32(seed)

	if randFn() >= chance {
		return nil
	}

	picked := remnants[int(math.Floor(randFn()*float64(len(remnants))))]
	isSNR := picked.cls == "NS" || picked.cls == "BH"

	var (
		morphology   string
		name         string
		palette      nebulaPalette
		radiusLy     float64
		expansionKmS int
		ageKyr       float64
	)

	if isSNR {
		morphology = "crab-snr"
		name = snrNames[int(math.Floor(randFn()*float64(len(snrNames))))]
		palette = snrNebulaPalettes[int(math.Floor(randFn()*float64(len(snrNebulaPalettes))))]
		radiusLy = jsToFixed(1.4+randFn()*6.1, 2)
		expansionKmS = jsRoundInt(450 + randFn()*2150)
		ageKyr = jsToFixed(1.5+randFn()*28.5, 1)
	} else {
		roll := randFn()
		switch {
		case roll < 0.38:
			morphology = "ring"
		case roll < 0.72:
			morphology = "bipolar"
		default:
			morphology = "cats-eye"
		}
		namePool := wdNamesByMorph[morphology]
		name = namePool[int(math.Floor(randFn()*float64(len(namePool))))]
		palette = wdNebulaPalettes[int(math.Floor(randFn()*float64(len(wdNebulaPalettes))))]
		radiusLy = jsToFixed(0.18+randFn()*1.72, 2)
		expansionKmS = jsRoundInt(18 + randFn()*37)
		ageKyr = jsToFixed(2.5+randFn()*39.5, 1)
	}

	label := picked.star.Label
	if label == "" {
		label = "A"
	}
	kind := "planetary-nebula"
	if isSNR {
		kind = "supernova-remnant"
	}

	return &PlanetaryNebulaData{
		Name:             name,
		Kind:             kind,
		Morphology:       morphology,
		HostStarLabel:    label,
		HostRemnantClass: picked.cls,
		InnerColorHex:    palette.inner,
		OuterColorHex:    palette.outer,
		AccentColorHex:   palette.accent,
		RadiusLy:         radiusLy,
		ExpansionKmS:     expansionKmS,
		AgeKyr:           ageKyr,
		TiltX:            jsToFixed((randFn()-0.5)*1.4, 3),
		TiltZ:            jsToFixed((randFn()-0.5)*1.4, 3),
		Seed:             jsRoundInt(randFn() * 10000),
	}
}
