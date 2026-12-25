package sector

import (
	"fmt"
	"math"
	"strings"
)

func classifyPrimarySpectral(primary StarNode) (bool, SpectralCategory) {
	catLow := strings.ToLower(primary.Category)
	typeStr := primary.SpectralType
	isRemnant := strings.Contains(catLow, "remnant") ||
		strings.Contains(typeStr, "Dwarf (D") ||
		strings.Contains(typeStr, "White Dwarf") ||
		strings.Contains(typeStr, "Neutron") ||
		strings.Contains(typeStr, "Black Hole")
	if isRemnant {
		return true, SpectralRemnant
	}
	trimmed := strings.TrimSpace(typeStr)
	if len(trimmed) > 0 {
		switch strings.ToUpper(trimmed[:1]) {
		case "O", "B":
			return false, SpectralOB
		case "A", "F":
			return false, SpectralAF
		case "G":
			return false, SpectralG
		}
	}
	return false, SpectralKM
}

func addUnique(list *[]string, seen map[string]bool, val string) {
	if !seen[val] {
		seen[val] = true
		*list = append(*list, val)
	}
}

// inspectSystemHabitability extracts planet/belt counts & habitability flags.
// useDeriveLabel controls the slight TS label difference between generateSectorHexGrid ("Water HZ")
// and deriveSectorSystemPropsFromSysResult ("Habitable World").
func inspectSystemHabitability(sysResult *StarSystemResult, useDeriveLabel bool) (int, int, bool, int, []string) {
	planetCount := 0
	beltCount := 0
	candidateHabitable := false
	habitableWorldCount := 0
	habitableTypes := []string{}
	seen := make(map[string]bool)

	for _, zone := range sysResult.Zones {
		for _, body := range zone.Bodies {
			if body.Kind == "planet" {
				planetCount++
				temp := body.SurfaceTempK
				bp := &BodyProps{RockFrac: &body.RockFrac, IceFrac: &body.IceFrac, SurfaceTempK: &temp}
				isWaterHZ := IsWaterWorldBody(body.PlanetClass, &temp, body.Hydrosphere)
				isAmmonia := IsAmmoniaWorldBody(body.PlanetClass, &temp, body.Hydrosphere)
				hasBio := body.Hydrosphere != nil && body.Hydrosphere.Biosphere != nil && *body.Hydrosphere.Biosphere != ""
				isMulti := HasMulticellularBiosphere(body.Hydrosphere)
				isTerr := HasTerrestrialBiosphere(body.PlanetClass, body.Hydrosphere, bp)

				cond := isWaterHZ || isAmmonia || hasBio
				if useDeriveLabel {
					cond = isWaterHZ || isAmmonia || isMulti || isTerr
				}
				if cond {
					candidateHabitable = true
					habitableWorldCount++
					if isAmmonia {
						addUnique(&habitableTypes, seen, "Ammonia World")
					} else if isWaterHZ {
						if useDeriveLabel {
							addUnique(&habitableTypes, seen, "Habitable World")
						} else {
							addUnique(&habitableTypes, seen, "Water HZ")
						}
					}
					if isMulti {
						addUnique(&habitableTypes, seen, "Multicellular Life")
					}
					if isTerr {
						addUnique(&habitableTypes, seen, "Terrestrial Life")
					}
				}

				for _, moon := range body.Moons {
					mTemp := moon.SurfaceTempK
					mp := &BodyProps{RockFrac: &moon.RockFrac, IceFrac: &moon.IceFrac, SurfaceTempK: &mTemp}
					isMoonWater := IsWaterWorldBody(moon.MoonClass, &mTemp, moon.Hydrosphere)
					isMoonAmm := IsAmmoniaWorldBody(moon.MoonClass, &mTemp, moon.Hydrosphere)
					moonHasBio := moon.Hydrosphere != nil && moon.Hydrosphere.Biosphere != nil && *moon.Hydrosphere.Biosphere != "" && *moon.Hydrosphere.Biosphere != "none"
					isMoonMulti := HasMulticellularBiosphere(moon.Hydrosphere)
					isMoonTerr := HasTerrestrialBiosphere(moon.MoonClass, moon.Hydrosphere, mp)

					mCond := isMoonWater || isMoonAmm || moonHasBio
					if useDeriveLabel {
						mCond = isMoonWater || isMoonAmm || isMoonMulti || isMoonTerr
					}
					if mCond {
						candidateHabitable = true
						habitableWorldCount++
						if isMoonAmm {
							addUnique(&habitableTypes, seen, "Ammonia Moon")
						} else if isMoonWater {
							addUnique(&habitableTypes, seen, "Habitable Moon")
						}
						if isMoonMulti {
							addUnique(&habitableTypes, seen, "Multicellular Life")
						}
						if isMoonTerr {
							addUnique(&habitableTypes, seen, "Terrestrial Life")
						}
					}
				}
			} else if body.Kind == "belt" {
				beltCount++
			}
		}
	}

	isNeutronOrBH := false
	if len(sysResult.Hierarchy.Stars) > 0 {
		p := sysResult.Hierarchy.Stars[0]
		catLow := strings.ToLower(p.Category)
		if strings.Contains(catLow, "neutron") ||
			strings.Contains(catLow, "black hole") ||
			strings.Contains(p.SpectralType, "Neutron") ||
			strings.Contains(p.SpectralType, "PSR") ||
			strings.Contains(p.SpectralType, "Black Hole") ||
			strings.Contains(p.SpectralType, "BH") {
			isNeutronOrBH = true
		}
	}
	if !isNeutronOrBH {
		for _, s := range sysResult.Hierarchy.Stars {
			c := strings.ToLower(s.Category)
			sp := strings.ToLower(s.SpectralType)
			if strings.Contains(c, "neutron") || strings.Contains(sp, "psr") ||
				strings.Contains(c, "black hole") || strings.Contains(sp, "bh") {
				isNeutronOrBH = true
				break
			}
		}
	}
	if isNeutronOrBH {
		candidateHabitable = false
		habitableWorldCount = 0
		habitableTypes = []string{}
	}

	return planetCount, beltCount, candidateHabitable, habitableWorldCount, habitableTypes
}

// RecomputeSectorStats mirrors recomputeSectorStats in sectorHex.ts.
func RecomputeSectorStats(systems []SectorHexSystem, config SectorHexConfig, hyperlaneCount int) SectorStats {
	totalHexes := config.Columns * config.Rows
	coordSet := make(map[string]struct{}, len(systems))
	for _, s := range systems {
		coordSet[s.Coord] = struct{}{}
	}
	occupiedHexes := len(coordSet)
	occupancyPct := 0.0
	if totalHexes > 0 {
		occupancyPct = RoundFixed((float64(occupiedHexes)/float64(totalHexes))*100, 1)
	}

	var stats SectorStats
	stats.TotalHexes = totalHexes
	stats.OccupiedHexes = occupiedHexes
	stats.OccupancyPct = occupancyPct
	stats.TotalStars = len(systems)
	stats.HyperlaneCount = hyperlaneCount

	for _, s := range systems {
		switch s.SpectralCat {
		case SpectralOB:
			stats.OBCount++
		case SpectralAF:
			stats.AFCount++
		case SpectralG:
			stats.GCount++
		case SpectralKM:
			stats.KMCount++
		case SpectralRemnant:
			stats.RemnantCount++
		}
		if s.NStars > 1 {
			stats.MultipleSystemCount++
		}
		if s.Mass >= 3.0 {
			stats.HeavyMassCount++
		}
		if s.IsGiantSystem {
			stats.GiantCount++
		}
		if s.CandidateHabitable {
			stats.HabitableCount++
		}
		if IsNonMainSequenceSystem(s) {
			stats.NonMsCount++
		}
	}
	return stats
}

// RecomputeSectorIntegratedColor mirrors recomputeSectorIntegratedColor in sectorHex.ts.
func RecomputeSectorIntegratedColor(systems []SectorHexSystem, density float64) string {
	var sumR, sumG, sumB, totalLum float64
	for _, sys := range systems {
		if sys.SysResult == nil {
			continue
		}
		for _, st := range sys.SysResult.Hierarchy.Stars {
			lum := math.Max(1e-4, st.LumNum)
			hexCol := st.ColorHex
			if hexCol == "" {
				hexCol = "#ffffff"
			}
			r, g, b := HexToRGB(hexCol)
			sumR += lum * float64(r)
			sumG += lum * float64(g)
			sumB += lum * float64(b)
			totalLum += lum
		}
	}
	if totalLum <= 0 {
		return "#ffd2a1"
	}
	hex := RGBToHex(JSRound(sumR/totalLum), JSRound(sumG/totalLum), JSRound(sumB/totalLum))
	if density > 1.0 {
		factor := math.Min(0.96, math.Pow((density-1.0)/2.0, 0.85)*0.95)
		hex = DesaturateToWhite(hex, factor)
	}
	return hex
}

// DeriveSectorSystemPropsFromSysResult mirrors deriveSectorSystemPropsFromSysResult in sectorHex.ts.
func DeriveSectorSystemPropsFromSysResult(
	sysResult *StarSystemResult,
	col, row int,
	x, y float64,
	sectorWidth, sectorHeight, parsecWidth, parsecHeight float64,
	customID, customName string,
) SectorHexSystem {
	primary := StarNode{
		SpectralType: "G2V",
		Mass:         1.0,
		ColorHex:     "#fff4ea",
		Teff:         5778,
		LumNum:       1.0,
		Category:     "Main Sequence",
		Radius:       1.0,
	}
	var companions []StarNode
	nStars := 0
	if sysResult != nil && len(sysResult.Hierarchy.Stars) > 0 {
		primary = sysResult.Hierarchy.Stars[0]
		nStars = len(sysResult.Hierarchy.Stars)
		companions = make([]StarNode, nStars-1)
		copy(companions, sysResult.Hierarchy.Stars[1:])
	} else {
		companions = []StarNode{}
	}

	archName := ""
	if sysResult != nil {
		archName = sysResult.Hierarchy.ArchName
	}
	if archName == "" {
		switch nStars {
		case 1:
			archName = "Single Star"
		case 2:
			archName = "Binary Star System"
		default:
			archName = fmt.Sprintf("%d-Star System", nStars)
		}
	}

	isRemnant, spectralCat := classifyPrimarySpectral(primary)
	planetCount, beltCount, candidateHabitable, habitableWorldCount, habitableTypes :=
		inspectSystemHabitability(sysResult, true)

	lumNum := primary.LumNum
	const minBDR = 0.08
	rSolar := math.Max(minBDR, primary.Radius)
	if isRemnant {
		rSolar = minBDR
	} else if primary.Radius == 0 {
		rSolar = 1.0
	}
	rBase := 24.0 + 4.5*math.Sqrt(rSolar)
	rMulti := 0.0
	if nStars > 1 {
		if nStars == 2 {
			rMulti = 4
		} else {
			rMulti = 7
		}
	}
	influenceRadius := int(JSRound(Clamp(rBase+rMulti, 24, 46)))

	const padding = 60.0
	usableW := sectorWidth - padding*2
	usableH := sectorHeight - padding*2
	parsecX := RoundFixed(((x-padding)/usableW)*parsecWidth-parsecWidth/2, 1)
	parsecY := RoundFixed(((y-padding)/usableH)*parsecHeight-parsecHeight/2, 1)
	coord := FormatHexCoord(col, row)

	mass := primary.Mass
	if sysResult != nil && sysResult.Step1.SysMass != 0 {
		mass = sysResult.Step1.SysMass
	}
	if mass == 0 {
		mass = 1.0
	}
	age := 4.6
	if sysResult != nil && sysResult.Step1.Age != 0 {
		age = sysResult.Step1.Age
	}
	metallicity := 0.0
	if sysResult != nil {
		metallicity = sysResult.Step1.Feh
	}
	id := customID
	if id == "" && sysResult != nil {
		id = sysResult.Step1.ID
	}
	if id == "" {
		id = "SYS-" + coord + "-1000"
	}
	name := customName
	if name == "" && sysResult != nil {
		name = sysResult.Step1.Name
	}
	if name == "" {
		name = "System " + coord
	}

	var remType *string
	if isRemnant {
		rt := primary.SpectralType
		remType = &rt
	}

	var pn *PlanetaryNebulaData
	if sysResult != nil {
		pn = sysResult.PlanetaryNebula
	}

	return SectorHexSystem{
		Age:                 age,
		Mass:                mass,
		Metallicity:         metallicity,
		ID:                  id,
		X:                   x,
		Y:                   y,
		InfluenceRadius:     influenceRadius,
		ParsecX:             parsecX,
		ParsecY:             parsecY,
		Name:                name,
		Col:                 col,
		Row:                 row,
		Coord:               coord,
		PrimaryClass:        primary.SpectralType,
		PrimaryMass:         primary.Mass,
		SpectralCat:         spectralCat,
		ColorHex:            primary.ColorHex,
		GlowColor:           primary.ColorHex,
		Teff:                primary.Teff,
		LumLsun:             RoundFixed(lumNum, 3),
		IsRemnant:           isRemnant,
		RemnantType:         remType,
		NStars:              nStars,
		ArchName:            archName,
		CompanionStars:      companions,
		PlanetCount:         planetCount,
		BeltCount:           beltCount,
		CandidateHabitable:  candidateHabitable,
		HabitableWorldCount: habitableWorldCount,
		HabitableTypes:      habitableTypes,
		IsGiantSystem:       mass >= 10.0,
		PlanetaryNebula:     pn,
		SysResult:           sysResult,
	}
}

// IsBlackHoleStar mirrors isBlackHoleStar in sectorHex.ts.
func IsBlackHoleStar(star StarNode) bool {
	cat := strings.ToLower(star.Category)
	sp := strings.ToLower(star.SpectralType)
	return strings.Contains(cat, "black hole") ||
		strings.Contains(sp, "black hole") ||
		strings.Contains(sp, "smbh") ||
		sp == "bh" ||
		strings.HasPrefix(sp, "bh ") ||
		strings.HasPrefix(sp, "bh(") ||
		strings.Contains(sp, "/ bh")
}

// IsSupermassiveBlackHole mirrors isSupermassiveBlackHole in sectorHex.ts.
func IsSupermassiveBlackHole(star StarNode) bool {
	cat := strings.ToLower(star.Category)
	sp := strings.ToLower(star.SpectralType)
	return strings.Contains(cat, "supermassive") ||
		strings.Contains(sp, "smbh") ||
		star.Mass > 999999
}
