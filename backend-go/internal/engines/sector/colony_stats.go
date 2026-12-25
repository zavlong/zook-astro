package sector

import (
	"fmt"
	"math"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

type colonyBodyContext struct {
	bodyClass    string
	isMoon       bool
	isNoSurface  bool
	tempK        float64
	pressureBar  float64
	gravityG     float64
	radiusEarth  float64
	rockFrac     float64
	iceFrac      float64
	coveragePct  float64
	hasLiquid    bool
	hasBiosphere bool
	isIcy        bool
	isMolten     bool
	hasRings     bool
}

func extractColonyBodyContext(planet ZoneBody, moon *Moon) colonyBodyContext {
	isMoon := moon != nil
	bodyClass := planet.PlanetClass
	if isMoon {
		bodyClass = moon.MoonClass
		if bodyClass == "" {
			bodyClass = "Moon"
		}
	} else if bodyClass == "" {
		bodyClass = "Planet"
	}
	low := strings.ToLower(bodyClass)
	isNoSurface := !isMoon && (planet.GasFrac >= 0.015 || planet.MassEarth >= 15 ||
		strings.Contains(low, "gas giant") || strings.Contains(low, "ice giant") ||
		strings.Contains(low, "supercritical") || strings.Contains(low, "steam"))

	var tempK, pressureBar, gravityG, radiusEarth, rockFrac, iceFrac float64
	var hydro *Hydrosphere
	if isMoon {
		tempK, gravityG, rockFrac, iceFrac, hydro = moon.SurfaceTempK, moon.GravityG, moon.RockFrac, moon.IceFrac, moon.Hydrosphere
		if moon.PressureBar != nil {
			pressureBar = *moon.PressureBar
		}
		rk := moon.RadiusKm
		if rk == 0 {
			rk = 1737
		}
		radiusEarth = rk / 6371.0
	} else {
		tempK, gravityG, rockFrac, iceFrac, hydro = planet.SurfaceTempK, planet.GravityG, planet.RockFrac, planet.IceFrac, planet.Hydrosphere
		if planet.PressureBar != nil {
			pressureBar = *planet.PressureBar
		}
		radiusEarth = planet.RadiusEarth
		if radiusEarth == 0 {
			radiusEarth = 1.0
		}
	}
	if tempK == 0 {
		tempK = planet.TEq
	}
	if tempK == 0 {
		tempK = 288
	}
	if gravityG == 0 {
		gravityG = 1.0
	}
	coveragePct := 0.0
	hasBiosphere := false
	if hydro != nil {
		if hydro.CoveragePct != nil {
			coveragePct = *hydro.CoveragePct
		}
		hasBiosphere = hydro.Biosphere != nil && *hydro.Biosphere != ""
	}
	return colonyBodyContext{
		bodyClass:    bodyClass,
		isMoon:       isMoon,
		isNoSurface:  isNoSurface,
		tempK:        tempK,
		pressureBar:  pressureBar,
		gravityG:     gravityG,
		radiusEarth:  radiusEarth,
		rockFrac:     rockFrac,
		iceFrac:      iceFrac,
		coveragePct:  coveragePct,
		hasLiquid:    coveragePct > 5,
		hasBiosphere: hasBiosphere,
		isIcy:        !isNoSurface && (iceFrac >= 0.35 || tempK < 220 || strings.Contains(low, "ice")),
		isMolten:     !isNoSurface && (tempK >= 800 || strings.Contains(low, "lava") || strings.Contains(low, "molten")),
		hasRings:     !isMoon && planet.RingSystem != nil,
	}
}

// GenerateColonyStatusReport mirrors generateColonyStatusReport in colonyStatsGen.ts.
func GenerateColonyStatusReport(claimInfo ColonyClaimInfo, planet ZoneBody, moon *Moon, hostName string) ColonyStatusReport {
	empire := claimInfo.Empire
	designation := claimInfo.Designation
	if designation == "" {
		designation = "Colony"
	}
	rng := prng.NewMulberry32(prng.FNV1a32(fmt.Sprintf("%s|%s|%s", claimInfo.Key, empire.ID, designation)))
	ctx := extractColonyBodyContext(planet, moon)

	ethicsSet := make(map[string]bool, len(empire.Ethics))
	for _, e := range empire.Ethics {
		ethicsSet[e.ID] = true
	}
	phenID, govID := empire.Phenotype.ID, empire.Government.ID

	empWord := "Orbital"
	if fields := strings.Fields(empire.Name); len(fields) > 0 {
		empWord = fields[0]
	}
	nouns := callsignNouns[designation]
	if len(nouns) == 0 {
		nouns = callsignNouns["Colony"]
	}
	stationName := fmt.Sprintf("%s %s %s",
		empWord,
		nouns[int(math.Floor(rng.Next()*float64(len(nouns))))],
		callsignSuffixes[int(math.Floor(rng.Next()*float64(len(callsignSuffixes))))],
	)

	var colonyAgeYears int
	switch designation {
	case "Capital":
		colonyAgeYears = int(JSRound(180 + rng.Next()*470))
	case "Colony", "Industrial Hub":
		colonyAgeYears = int(JSRound(25 + rng.Next()*215))
	case "Agri-World":
		colonyAgeYears = int(JSRound(20 + rng.Next()*140))
	default:
		colonyAgeYears = int(JSRound(6 + rng.Next()*89))
	}

	habPct := computeColonyHabitabilityPct(empire, ctx.tempK, ctx.pressureBar, ctx.gravityG, ctx.hasLiquid, ctx.hasBiosphere, ctx.isNoSurface, ctx.isIcy, rng)
	habMode := chooseHabitatMode(phenID, habPct, ctx.isNoSurface, ctx.hasLiquid, ctx.isIcy, ctx.coveragePct, ctx.tempK)

	surfaceAreaFactor := Clamp(math.Pow(ctx.radiusEarth, 1.3), 0.18, 3.2)
	habFactor := 0.28 + (float64(habPct)/100.0)*1.15
	ageFactor := Clamp(0.6+float64(colonyAgeYears)/240.0, 0.55, 1.9)

	basePop := 1.5e8
	switch designation {
	case "Capital":
		basePop = (4.5e9 + rng.Next()*14.5e9) * Clamp(surfaceAreaFactor, 0.6, 2.0)
	case "Industrial Hub":
		basePop = (1.1e9 + rng.Next()*5.2e9) * Clamp(surfaceAreaFactor, 0.45, 1.8)
	case "Agri-World":
		basePop = (4.5e8 + rng.Next()*2.8e9) * Clamp(surfaceAreaFactor, 0.4, 1.6)
	case "Colony":
		basePop = (1.2e8 + rng.Next()*1.9e9) * Clamp(surfaceAreaFactor, 0.35, 1.7)
	case "Research Station":
		basePop = 4.5e5 + rng.Next()*1.8e7
	case "Mining Outpost":
		basePop = 2.8e5 + rng.Next()*1.4e7
	}
	popHabScale := habFactor*0.72 + 0.28
	if designation == "Research Station" || designation == "Mining Outpost" {
		popHabScale = 1.0
	}
	totalPopF := math.Max(12000, JSRound(basePop*popHabScale*math.Min(1.45, ageFactor)))
	totalPop := int64(totalPopF)

	crewRatio := 0.025 + rng.Next()*0.045
	if designation == "Capital" {
		crewRatio = 0.008 + rng.Next()*0.012
	} else if designation == "Research Station" || designation == "Mining Outpost" {
		crewRatio = 0.18 + rng.Next()*0.28
	} else if ctx.isNoSurface {
		crewRatio = 0.82
	}
	orbitalCrew := int64(math.Max(1800, JSRound(math.Min(totalPopF*0.92, totalPopF*crewRatio+4500))))

	baseGrowth := 0.9
	if designation == "Capital" {
		baseGrowth = 0.6
	} else if designation == "Colony" {
		baseGrowth = 1.8
	}
	if ethicsSet["xenophile"] {
		baseGrowth += 0.35
	}
	if phenID == "arthropoid" || phenID == "fungoid" {
		baseGrowth += 0.45
	}
	growthRatePct := RoundFixed(Clamp(baseGrowth+float64(habPct-50)*0.018+(rng.Next()-0.45)*0.9, -0.2, 4.2), 1)

	urbMap := map[string]float64{"Capital": 86, "Industrial Hub": 82, "Agri-World": 26, "Research Station": 64, "Mining Outpost": 54}
	urbBase := urbMap[designation]
	if urbBase == 0 {
		urbBase = 58
	}
	if ctx.isNoSurface {
		urbBase += 22
	}
	urbanizationPct := int(JSRound(Clamp(urbBase+(rng.Next()-0.5)*18, 14, 99)))

	stab := 68.0 + float64(habPct-55)*0.18 + (rng.Next()-0.5)*16
	if ethicsSet["gestalt"] {
		stab += 16
	}
	if ethicsSet["authoritarian"] {
		stab += 6
	}
	if ethicsSet["pacifist"] {
		stab += 5
	}
	if designation == "Capital" {
		stab += 10
	}
	stabilityPct := int(JSRound(Clamp(stab, 45, 99)))

	mor := 64.0 + float64(habPct-50)*0.25 + (rng.Next()-0.5)*16
	if ethicsSet["egalitarian"] {
		mor += 9
	}
	if ethicsSet["xenophile"] {
		mor += 5
	}
	if ethicsSet["spiritualist"] {
		mor += 4
	}
	if ethicsSet["authoritarian"] {
		mor -= 5
	}
	moralePct := int(JSRound(Clamp(mor, 40, 99)))

	techMap := map[string]float64{"Capital": 7.2, "Research Station": 7.6, "Industrial Hub": 6.1, "Colony": 5.0, "Agri-World": 4.4, "Mining Outpost": 4.8}
	techBase := techMap[designation]
	if techBase == 0 {
		techBase = 4.6
	}
	if ethicsSet["materialist"] {
		techBase += 0.9
	}
	if govID == "technocracy" {
		techBase += 0.8
	}
	if phenID == "synthetic" || phenID == "energy" {
		techBase += 1.0
	}
	if ethicsSet["spiritualist"] {
		techBase -= 0.4
	}
	techLevel := RoundFixed(Clamp(techBase+(rng.Next()-0.45)*2.2, 1.4, 9.8), 1)
	tier := int(Clamp(math.Ceil(techLevel/2.0), 1, 5))
	tierRoman := []string{"I", "II", "III", "IV", "V"}[tier-1]
	capBonus := 0.0
	if designation == "Capital" {
		capBonus = 0.14
	}
	kardashev := fmt.Sprintf("K-%.2f", 0.72+techLevel*0.082+capBonus)

	rpScale := 0.72
	switch designation {
	case "Research Station":
		rpScale = 2.8
	case "Capital":
		rpScale = 2.3
	case "Industrial Hub":
		rpScale = 1.15
	}
	matBonus := 1.0
	if ethicsSet["materialist"] {
		matBonus = 1.25
	}
	popLog := math.Log10(math.Max(1e4, totalPopF))
	rpBase := popLog * (9 + techLevel*4.2) * rpScale * matBonus
	pBonus, eBonus, sBonus := 0.04, 0.04, 0.04
	if ctx.isNoSurface || ctx.isMolten {
		pBonus = 0.16
	}
	if designation == "Industrial Hub" || designation == "Mining Outpost" {
		eBonus = 0.2
	}
	if ctx.hasBiosphere || designation == "Agri-World" {
		sBonus = 0.18
	}
	physicsRp := int(JSRound(rpBase * (0.28 + pBonus + rng.Next()*0.14)))
	engineeringRp := int(JSRound(rpBase * (0.30 + eBonus + rng.Next()*0.14)))
	societyRp := int(JSRound(rpBase * (0.26 + sBonus + rng.Next()*0.14)))

	autoVal := 32 + techLevel*5.2 + (rng.Next()-0.5)*14
	if phenID == "synthetic" {
		autoVal += 22
	}
	if ethicsSet["materialist"] {
		autoVal += 8
	}
	if designation == "Mining Outpost" || designation == "Industrial Hub" {
		autoVal += 10
	}
	automationPct := int(JSRound(Clamp(autoVal, 18, 99)))

	breakthroughs := pickColonyBreakthroughs(designation, tier, ctx, rng)
	economy := buildColonyEconomy(designation, phenID, ethicsSet, totalPopF, popLog, techLevel, ctx, rng)

	return ColonyStatusReport{
		StationName:      stationName,
		StationArchetype: GetStationArchetypeLabel(designation),
		HostName:         hostName,
		HostClass:        ctx.bodyClass,
		IsMoon:           ctx.isMoon,
		Designation:      designation,
		Empire:           empire,
		ColonyAgeYears:   colonyAgeYears,
		Population: ColonyPopulationStats{
			Total:                totalPop,
			TotalFormatted:       FormatColonyPop(totalPopF),
			OrbitalCrew:          orbitalCrew,
			OrbitalCrewFormatted: FormatColonyPop(float64(orbitalCrew)),
			GrowthRatePct:        growthRatePct,
			UrbanizationPct:      urbanizationPct,
			HabitabilityPct:      habPct,
			HabitatMode:          habMode,
			StabilityPct:         stabilityPct,
			MoralePct:            moralePct,
		},
		Tech: ColonyTechStats{
			Tier:           tier,
			TierRoman:      tierRoman,
			TechLevel:      techLevel,
			KardashevIndex: kardashev,
			PhysicsRp:      physicsRp,
			EngineeringRp:  engineeringRp,
			SocietyRp:      societyRp,
			TotalRp:        physicsRp + engineeringRp + societyRp,
			AutomationPct:  automationPct,
			Breakthroughs:  breakthroughs,
		},
		Economy: economy,
	}
}

