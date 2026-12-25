package sector

import (
	"fmt"
	"math"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

var (
	greekLetters = []string{
		"Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta",
		"Iota", "Kappa", "Lambda", "Mu", "Nu", "Xi", "Omicron", "Pi",
		"Rho", "Sigma", "Tau", "Upsilon", "Phi", "Chi", "Psi", "Omega",
	}
	constellations = []string{
		"Centauri", "Eridani", "Cygni", "Draconis", "Orionis", "Lyrae",
		"Cassiopeiae", "Aquilae", "Pegasi", "Tauri", "Scorpii", "Bootis",
		"Aurigae", "Andromedae", "Carinae", "Vela", "Pavonis", "Hydrae",
		"Leonis", "Ursae", "Cephei", "Persei", "Serpentis", "Fornacis",
	}
	catalogPrefixes = []string{"Kepler", "HD", "Gliese", "Ross", "Wolf", "HIP", "Trappist", "TOI", "LHS"}
	mythological    = []string{
		"Aethelgard", "Boreas", "Calypso", "Danu", "Elysium", "Fenrir",
		"Hyperion", "Ishtar", "Jormungandr", "Khepri", "Lumira", "Midgard",
		"Njord", "Ophion", "Persephone", "Quetzal", "Rhadamanthys", "Solaria",
		"Tethys", "Ushas", "Valhalla", "Zephyrus", "Astraea", "Vesper",
	}
)

// DefaultSectorConfig returns DEFAULT_SECTOR_CONFIG from sectorData.ts.
func DefaultSectorConfig() SectorHexConfig {
	f := false
	return SectorHexConfig{
		Seed:             4289,
		Name:             "Orion Cygnus Spur",
		Columns:          10,
		Rows:             10,
		Density:          0.38,
		MeanAge:          4.8,
		AgeSigma:         2.2,
		AgeRange:         7.5,
		MetallicityMean:  0.04,
		MetallicitySigma: 0.22,
		HasNebula:        &f,
	}
}

// FormatHexCoord formats 1-indexed column and row into 4-digit string e.g. "0408".
func FormatHexCoord(col, row int) string {
	return fmt.Sprintf("%02d%02d", col, row)
}

func sampleKroupaMass(rng *prng.PRNG) float64 {
	u := rng.Next()
	var mass float64
	if u < 0.08 {
		mass = 0.08 + u*(0.12-0.08)/0.08
	} else if u < 0.58 {
		t := (u - 0.08) / 0.50
		mass = 0.12 + math.Pow(t, 1.4)*(0.50-0.12)
	} else if u < 0.88 {
		t := (u - 0.58) / 0.30
		mass = 0.50 + math.Pow(t, 1.2)*(1.25-0.50)
	} else if u < 0.97 {
		t := (u - 0.88) / 0.09
		mass = 1.25 + math.Pow(t, 1.3)*(2.8-1.25)
	} else {
		t := (u - 0.97) / 0.03
		mass = 2.8 + math.Pow(t, 2.0)*(25.0-2.8)
	}
	return RoundFixed(mass, 3)
}

func sampleSystemMass(rng *prng.PRNG, density float64) float64 {
	baseMass := sampleKroupaMass(rng)
	if density <= 1.0 {
		return baseMass
	}
	overflow := density - 1.0
	heavyRoll := rng.Next()
	heavyStarChance := math.Min(0.82, 0.12+overflow*0.30)
	if heavyRoll < heavyStarChance {
		u := rng.Next()
		heavyMass := 3.8 + math.Pow(u, 1.2)*(18.0+overflow*22.0)
		return RoundFixed(heavyMass, 3)
	}
	return RoundFixed(baseMass*(1.0+overflow*1.45), 3)
}

func generateStarName(col, row int, rng *prng.PRNG) string {
	roll := rng.Next()
	if roll < 0.35 {
		greek := greekLetters[int(math.Floor(rng.Next()*float64(len(greekLetters))))]
		constell := constellations[int(math.Floor(rng.Next()*float64(len(constellations))))]
		return greek + " " + constell
	} else if roll < 0.65 {
		prefix := catalogPrefixes[int(math.Floor(rng.Next()*float64(len(catalogPrefixes))))]
		catNum := int(math.Floor(100 + rng.Next()*9890))
		return fmt.Sprintf("%s-%d", prefix, catNum)
	} else if roll < 0.85 {
		myth := mythological[int(math.Floor(rng.Next()*float64(len(mythological))))]
		num := int(math.Floor(rng.Next()*9)) + 1
		return fmt.Sprintf("%s %d", myth, num)
	}
	return "Sector Hex-" + FormatHexCoord(col, row)
}

func prependSector2525SMBH(
	config SectorHexConfig,
	starGen StarGenFunc,
	sectorWidth, sectorHeight, padding, usableW, usableH float64,
	systems []SectorHexSystem,
	cells []SectorHexCell,
) ([]SectorHexSystem, []SectorHexCell, bool) {
	if !((config.Coord == "2525" || strings.Contains(config.Name, "2525")) && config.Density > 0.001) {
		return systems, cells, false
	}
	smbhX := JSRound(sectorWidth / 2)
	smbhY := JSRound(sectorHeight / 2)
	for i := range systems {
		dx := systems[i].X - smbhX
		dy := systems[i].Y - smbhY
		dist := math.Sqrt(dx*dx + dy*dy)
		if dist < 46 {
			angle := 0.0
			if dist > 0 {
				angle = math.Atan2(dy, dx)
			}
			systems[i].X = JSRound(smbhX + math.Cos(angle)*52)
			systems[i].Y = JSRound(smbhY + math.Sin(angle)*52)
			if cells[i].System != nil {
				cells[i].System.X = systems[i].X
				cells[i].System.Y = systems[i].Y
			}
		}
	}

	smbhCol := int(math.Min(float64(config.Columns), math.Max(1, math.Floor(((smbhX-padding)/usableW)*float64(config.Columns))+1)))
	smbhRow := int(math.Min(float64(config.Rows), math.Max(1, math.Floor(((smbhY-padding)/usableH)*float64(config.Rows))+1)))
	smbhCoord := FormatHexCoord(smbhCol, smbhRow)
	smbhID := "SYS-2525-SMBH"
	smbhRes := starGen(StarGenParams{
		SysMass:    1000000,
		Age:        config.MeanAge,
		Feh:        math.Max(0.20, config.MetallicityMean),
		ID:         smbhID,
		Name:       "Sagittarius A* (Galactic SMBH)",
		ForcedMult: "auto",
	})
	pStar := smbhRes.Hierarchy.Stars[0]
	comps := make([]StarNode, len(smbhRes.Hierarchy.Stars)-1)
	copy(comps, smbhRes.Hierarchy.Stars[1:])
	beltCount := 0
	for _, z := range smbhRes.Zones {
		for _, b := range z.Bodies {
			if b.Kind == "belt" {
				beltCount++
			}
		}
	}
	remLabel := "Supermassive Black Hole"
	zZero := 0.0
	lumVal := pStar.LumNum
	if lumVal == 0 {
		lumVal = 1250000
	}
	smbhSys := SectorHexSystem{
		Age:                 config.MeanAge,
		Mass:                1000000,
		Metallicity:         math.Max(0.20, config.MetallicityMean),
		ID:                  smbhID,
		X:                   smbhX,
		Y:                   smbhY,
		Z:                   &zZero,
		InfluenceRadius:     54,
		ParsecX:             0,
		ParsecY:             0,
		Name:                "Sagittarius A* (Galactic SMBH)",
		Col:                 smbhCol,
		Row:                 smbhRow,
		Coord:               smbhCoord,
		PrimaryClass:        pStar.SpectralType,
		PrimaryMass:         1000000,
		SpectralCat:         SpectralRemnant,
		ColorHex:            pStar.ColorHex,
		GlowColor:           "#a855f7",
		Teff:                pStar.Teff,
		LumLsun:             lumVal,
		IsRemnant:           true,
		RemnantType:         &remLabel,
		NStars:              len(smbhRes.Hierarchy.Stars),
		ArchName:            smbhRes.Hierarchy.ArchName,
		CompanionStars:      comps,
		PlanetCount:         0,
		BeltCount:           beltCount,
		CandidateHabitable:  false,
		HabitableWorldCount: 0,
		HabitableTypes:      []string{},
		IsGiantSystem:       false,
		SysResult:           smbhRes,
	}
	systems = append([]SectorHexSystem{smbhSys}, systems...)
	smbhCopy := smbhSys
	cells = append([]SectorHexCell{{Col: smbhCol, Row: smbhRow, Coord: smbhCoord, System: &smbhCopy}}, cells...)
	return systems, cells, true
}
