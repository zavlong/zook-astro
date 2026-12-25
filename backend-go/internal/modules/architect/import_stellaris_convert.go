package architect

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

// ConvertStellarisDistanceToAU converts a Stellaris orbit_distance to physical AU.
func ConvertStellarisDistanceToAU(stellarisDist float64, cfg StellarisImportConversionConfig) float64 {
	d := math.Max(1, stellarisDist)
	if cfg.DistanceMode == "linear" {
		units := cfg.StellarisUnitsPerAU
		if units <= 0 {
			units = 30
		}
		return roundTo(math.Max(0.01, d/math.Max(0.1, units)), 4)
	}
	scale := cfg.PowerLawScale
	if scale <= 0 {
		scale = 50
	}
	exp := cfg.PowerLawExponent
	if exp <= 0 {
		exp = 0.667
	}
	eff := math.Max(0.5, d-cfg.PowerLawOffset)
	return roundTo(math.Max(0.01, math.Pow(eff/math.Max(0.1, scale), 1.0/math.Max(0.1, exp))), 4)
}

// ConvertStellarisSizeToRadiusAndMass converts a Stellaris planet/moon size to Earth radii/mass & bulk fractions.
func ConvertStellarisSizeToRadiusAndMass(stellarisSize float64, stellarisClass string, isMoon bool, cfg StellarisImportConversionConfig) (rEarth, mEarth, rockFrac, iceFrac, gasFrac float64) {
	cls := strings.ToLower(stellarisClass)
	scaleMult := cfg.PlanetSizeScaleFactor
	if scaleMult <= 0 {
		scaleMult = 1.0
	}
	scaleMult = math.Max(0.1, scaleMult)
	refSize := cfg.StellarisSizeAtOneEarthRadius
	if refSize <= 0 {
		refSize = 16
	}
	refSize = math.Max(4, refSize)
	sz := stellarisSize
	if sz == 0 {
		if isMoon {
			sz = 8
		} else {
			sz = 16
		}
	}
	sz = math.Max(2, sz)

	if strings.Contains(cls, "gas_giant") {
		rEarth = roundTo(math.Max(3.8, 8.5*math.Pow(sz/28.0, 0.85))*scaleMult, 3)
		mEarth = roundTo(math.Max(25, 180*math.Pow(rEarth/9.5, 2.4)), 2)
		return rEarth, mEarth, 0.04, 0.08, 0.88
	}
	if strings.Contains(cls, "ice_giant") {
		rEarth = roundTo(math.Max(2.4, 3.8*math.Pow(sz/22.0, 0.85))*scaleMult, 3)
		mEarth = roundTo(math.Max(6, 17*math.Pow(rEarth/3.85, 2.3)), 2)
		return rEarth, mEarth, 0.2, 0.62, 0.18
	}
	isIcy := strings.Contains(cls, "frozen") || strings.Contains(cls, "arctic") || strings.Contains(cls, "tundra") || strings.Contains(cls, "alpine") || strings.Contains(cls, "barren_cold")
	isOcean := strings.Contains(cls, "ocean")
	if isMoon {
		rEarth = roundTo(math.Max(0.08, 0.28*math.Pow(sz/8.0, 1.15))*scaleMult, 3)
	} else {
		rEarth = roundTo(math.Max(0.18, math.Pow(sz/refSize, 1.15))*scaleMult, 3)
	}
	rockFrac, iceFrac, densRatio := 0.78, 0.22, 1.0
	if isIcy {
		rockFrac, iceFrac, densRatio = 0.45, 0.55, 0.58
	} else if isOcean {
		rockFrac, iceFrac, densRatio = 0.65, 0.35, 0.82
	}
	mEarth = roundTo(math.Max(0.001, densRatio*math.Pow(rEarth, 3.35)), 4)
	return rEarth, mEarth, rockFrac, iceFrac, 0
}

func isStellarisStarBody(cls string, isFirst bool, orbitDist float64) bool {
	c := strings.ToLower(cls)
	if strings.Contains(c, "_star") || strings.HasPrefix(c, "sc_") ||
		c == "pc_black_hole" || c == "pc_neutron_star" || c == "pc_pulsar" ||
		c == "pc_white_dwarf" || c == "pc_collapsar" || c == "pc_magnetar" || c == "pc_t_star" {
		return true
	}
	return c == "star" || (isFirst && orbitDist == 0 && (strings.Contains(c, "random") || strings.Contains(c, "ideal")))
}

func inferStarMassFromStellarisClass(stClass, sysClass string) (float64, string) {
	c := strings.ToLower(stClass)
	if c == "" {
		c = strings.ToLower(sysClass)
	}
	if c == "" {
		c = "pc_g_star"
	}
	switch {
	case strings.Contains(c, "black_hole") || strings.Contains(c, "collapsar"):
		return 8.5, "Stellar Black Hole"
	case strings.Contains(c, "neutron") || strings.Contains(c, "pulsar") || strings.Contains(c, "magnetar"):
		return 1.45, "Neutron Star"
	case strings.Contains(c, "white_dwarf") || strings.Contains(c, "_d"):
		return 0.62, "White Dwarf"
	case strings.Contains(c, "_o") || strings.Contains(c, "o_star"):
		return 22.0, ""
	case strings.Contains(c, "_b") || strings.Contains(c, "b_star"):
		return 4.5, ""
	case strings.Contains(c, "_a") || strings.Contains(c, "a_star"):
		return 1.75, ""
	case strings.Contains(c, "_f") || strings.Contains(c, "f_star"):
		return 1.25, ""
	case strings.Contains(c, "_g") || strings.Contains(c, "g_star"):
		return 1.0, ""
	case strings.Contains(c, "_k") || strings.Contains(c, "k_star"):
		return 0.72, ""
	case strings.Contains(c, "_m_giant"):
		return 1.35, ""
	case strings.Contains(c, "_m") || strings.Contains(c, "m_star"):
		return 0.35, ""
	case strings.Contains(c, "_t") || strings.Contains(c, "t_star"):
		return 0.05, ""
	default:
		return 1.0, ""
	}
}

// ConvertStellarisInitializerToRealisticSystem converts a parsed Stellaris initializer into a RealisticStarSystemResult.
func ConvertStellarisInitializerToRealisticSystem(parsed ParsedStellarisInitializer, cfg StellarisImportConversionConfig) RealisticStarSystemResult {
	sysAge, sysFeh := 4.6, 0.0
	if cfg.PreferCommentedStargenTelemetry {
		if v, err := strconv.ParseFloat(parsed.SystemCommentTelemetry["system_age_gyr"], 64); err == nil && v != 0 {
			sysAge = v
		}
		if v, err := strconv.ParseFloat(parsed.SystemCommentTelemetry["metallicity_feh"], 64); err == nil {
			sysFeh = v
		}
	}
	var starBlocks, planetBlocks []trackedImportBlock
	runningOrbit := 0.0
	for idx, pb := range parsed.Planets {
		runningOrbit += pb.ChangeOrbitBefore
		if isStellarisStarBody(pb.StellarisClass, idx == 0, pb.OrbitDistance) {
			sd := 0.0
			if idx > 0 {
				sd = runningOrbit + pb.OrbitDistance
			}
			starBlocks = append(starBlocks, trackedImportBlock{block: pb, dist: sd})
			if idx == 0 {
				runningOrbit = 0
			}
		} else {
			if cfg.CumulativeOrbitDistance {
				runningOrbit += pb.OrbitDistance
			} else {
				runningOrbit = pb.OrbitDistance + pb.ChangeOrbitBefore
			}
			planetBlocks = append(planetBlocks, trackedImportBlock{block: pb, dist: math.Max(2, runningOrbit)})
		}
	}
	if len(starBlocks) == 0 {
		cls := parsed.SystemClass
		if cls == "" {
			cls = "pc_g_star"
		}
		starBlocks = append(starBlocks, trackedImportBlock{block: ParsedStellarisBodyBlock{Keyword: "planet", Name: parsed.Name, StellarisClass: cls, Size: 20}})
	}

	labels := []string{"A", "B", "C", "D"}
	var stars []RealisticStarNode
	for i := 0; i < len(starBlocks) && i < 4; i++ {
		eb := starBlocks[i]
		inferredMass, remCat := inferStarMassFromStellarisClass(eb.block.StellarisClass, parsed.SystemClass)
		mass := inferredMass
		if cfg.PreferCommentedStargenTelemetry {
			if v, err := strconv.ParseFloat(eb.block.CommentTelemetry["mass_sol"], 64); err == nil && v > 0 {
				mass = v
			}
		}
		st := getStarStats(math.Max(0.05, mass), sysAge, sysFeh, labels[i])
		switch remCat {
		case "Stellar Black Hole":
			st.Category, st.SpectralType, st.Radius, st.LumNum = "Stellar Black Hole", "BH", 0.0001, 0.0001
		case "Neutron Star":
			st.Category, st.SpectralType, st.Radius, st.LumNum = "Neutron Star", "PSR", 0.00002, 0.001
		case "White Dwarf":
			st.Category, st.SpectralType, st.Radius, st.LumNum = "White Dwarf", "DA2", 0.012, 0.003
		}
		st.Radius = formatCleanNumber(st.Radius, 4)
		st.LumNum = formatCleanNumber(st.LumNum, 4)
		st.Lum = st.LumNum
		stars = append(stars, st)
	}

	primaryStar := stars[0]
	hostMass := primaryStar.Mass
	if hostMass == 0 {
		hostMass = 1.0
	}
	hostLum := primaryStar.LumNum
	if hostLum == 0 {
		hostLum = 1.0
	}

	var splits []RealisticBinarySplit
	for s := 1; s < len(stars); s++ {
		sd := starBlocks[s].dist
		if sd == 0 {
			sd = float64(25 * s)
		}
		aSplit := ConvertStellarisDistanceToAU(sd, cfg)
		mTot := hostMass + stars[s].Mass
		muB := stars[s].Mass / mTot
		muM := hostMass / mTot
		const eBin = 0.15
		sA := aSplit * (0.464 - 0.38*muB - 0.631*eBin + 0.586*muB*eBin + 0.15*eBin*eBin - 0.198*muB*eBin*eBin)
		sB := aSplit * (0.464 - 0.38*muM - 0.631*eBin + 0.586*muM*eBin + 0.15*eBin*eBin - 0.198*muM*eBin*eBin)
		pM := aSplit * (1.6 + 5.1*eBin - 2.22*eBin*eBin + 4.12*muM - 4.27*eBin*muM - 5.09*muM*muM + 4.61*eBin*eBin*muM*muM)
		regime := "Wide Binary"
		if aSplit < 5 {
			regime = "Close Binary"
		}
		splits = append(splits, RealisticBinarySplit{
			Pair: fmt.Sprintf("Star A + Star %s", stars[s].Label), AAU: aSplit, E: eBin, Regime: regime,
			SMaxA: roundTo(math.Max(0, sA), 2), SMaxB: roundTo(math.Max(0, sB), 2), PMin: roundTo(pM, 2),
		})
	}

	bodies := buildImportedBodies(planetBlocks, parsed.Belts, primaryStar, hostMass, hostLum, cfg)
	sort.SliceStable(bodies, func(i, j int) bool { return bodies[i].A < bodies[j].A })

	aSnow := roundTo(2.7*math.Sqrt(math.Max(0.01, hostLum)), 2)
	minAU, maxAU := 0.1, 30.0
	if len(bodies) > 0 {
		minAU, maxAU = bodies[0].A, bodies[len(bodies)-1].A
	}
	diskMass := 0.0
	for _, b := range bodies {
		diskMass += b.MassEarth
	}
	zoneTitle := fmt.Sprintf("Circumstellar Disk (Star A • %s)", primaryStar.SpectralType)
	if len(stars) > 1 {
		zoneTitle = fmt.Sprintf("Primary Planetary Zone (Star A • %s)", primaryStar.SpectralType)
	}
	zone := RealisticPlanetaryZone{
		Title: zoneTitle, Mass: hostMass, Lum: hostLum,
		AIn: roundTo(math.Min(0.05, minAU*0.5), 3), AOut: roundTo(math.Max(50, maxAU*1.5), 1),
		ASnow: aSnow, Archetype: "A", Probs: RealisticZoneProbs{A: 0.7, B: 0.1, C: 0.1, D: 0.1},
		DiskMassEarth: roundTo(diskMass, 2), Bodies: bodies,
		StarTeff: primaryStar.Teff, StarCategory: primaryStar.Category,
		StarSpectralType: primaryStar.SpectralType, StarLabel: primaryStar.Label, StarColorHex: primaryStar.ColorHex,
	}
	totalMass := 0.0
	for _, s := range stars {
		totalMass += s.Mass
	}
	seedKey := parsed.ID
	if seedKey == "" {
		seedKey = parsed.Name
	}
	seed := SeedFromID(seedKey)
	archName := "Single Star (Stellaris Import)"
	if len(stars) > 1 {
		archName = fmt.Sprintf("%d-Star Hierarchy (Stellaris Import)", len(stars))
	}
	res := RealisticStarSystemResult{
		Roll: int((seed % 9000) + 1000), SeedUsed: &seed,
		Step1: RealisticStep1{ID: parsed.ID, Name: parsed.Name, SysMass: roundTo(totalMass, 3), Age: sysAge, FeH: sysFeh, ForcedMult: strconv.Itoa(len(stars)), Seed: &seed},
		Hierarchy: RealisticHierarchy{
			ArchName: archName, Stars: stars, Splits: splits,
			Zones: []RealisticZoneMeta{{
				Title: zone.Title, Mass: hostMass, Lum: hostLum, Age: sysAge, FeH: sysFeh,
				AIn: zone.AIn, AOut: zone.AOut, StarTeff: primaryStar.Teff, StarCategory: primaryStar.Category,
				StarSpectralType: primaryStar.SpectralType, StarLabel: primaryStar.Label, StarColorHex: primaryStar.ColorHex,
			}},
		},
		Zones: []RealisticPlanetaryZone{zone},
	}
	sanitizeRealisticSystem(&res)
	return res
}
