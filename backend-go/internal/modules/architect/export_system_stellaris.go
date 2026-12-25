package architect

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

var nonAlnumRe = regexp.MustCompile(`[^a-z0-9]+`)

type stellarisBodyParams struct {
	BlockKeyword     string // "planet" | "moon"
	Indent           string
	DisplayName      string
	StellarisClass   string
	Size             int
	OrbitDistance    int
	HasRing          *bool
	CleanClass       string
	Role             string
	Origin           string
	MigrationHistory string
	AAU              *float64
	ABirthAU         *float64
	AKm              *float64
	ARp              *float64
	E                float64
	IncDeg           float64
	OmegaNodeDeg     *float64
	ArgPeriDeg       *float64
	Retrograde       *bool
	PeriodDays       float64
	MassEarth        float64
	MassJup          *float64
	MassLunar        *float64
	RadiusEarth      float64
	RadiusKm         float64
	DensityGcm3      float64
	GravityG         float64
	RockFrac         float64
	IceFrac          float64
	GasFrac          float64
	Albedo           float64
	TEq              float64
	TAtm             float64
	SurfaceTempK     float64
	GreenhouseK      float64
	TidalW           *float64
	TidalFluxWm2     *float64
	MuMin            float64
	PressureBar      *float64
	SudarskyClass    *string
	AtmosphereType   string
	Gases            OrderedGasMap
	Hydrosphere      *RealisticHydrosphere
	RingSystem       *RealisticRingSystem
	RocheLimitRp     *float64
	RotationHours    float64
	SpinState        string
	AxialTiltDeg     float64
	MagneticField    *RealisticMagneticField
	MoonsOutput      []string
}

func formatBodyAsStellarisBlock(p stellarisBodyParams) string {
	inner := p.Indent + "\t"
	var lines []string
	add := func(s string) { lines = append(lines, s) }
	addf := func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }

	addf("%s%s = {", p.Indent, p.BlockKeyword)
	addf(`%sname = "NAME_%s"`, inner, p.DisplayName)
	addf(`%sclass = "%s"`, inner, p.StellarisClass)
	addf("%ssize = %d", inner, p.Size)
	addf("%sorbit_distance = %d", inner, p.OrbitDistance)
	addf("%sorbit_angle = { min = 0 max = 360 }", inner)
	if p.HasRing != nil {
		if *p.HasRing {
			addf("%shas_ring = yes", inner)
		} else {
			addf("%shas_ring = no", inner)
		}
	}

	addf("%s# --- Unused Stargen Astrophysical Data ---", inner)
	addf(`%s# stargen_class = "%s"`, inner, p.CleanClass)
	if p.Role != "" {
		addf(`%s# orbital_role = "%s"`, inner, p.Role)
	}
	if p.Origin != "" {
		addf(`%s# moon_origin = "%s"`, inner, p.Origin)
	}
	if p.MigrationHistory != "" {
		addf(`%s# migration_history = "%s"`, inner, p.MigrationHistory)
	}
	if p.AAU != nil {
		addf("%s# semi_major_axis_au = %s", inner, fmtJSFloat(*p.AAU))
	}
	if p.ABirthAU != nil {
		addf("%s# birth_semi_major_axis_au = %s", inner, fmtJSFloat(*p.ABirthAU))
	}
	if p.AKm != nil {
		addf("%s# semi_major_axis_km = %s", inner, fmtJSFloat(*p.AKm))
	}
	if p.ARp != nil {
		addf("%s# semi_major_axis_rp = %s", inner, fmtJSFloat(*p.ARp))
	}
	addf("%s# eccentricity = %s", inner, fmtJSFloat(p.E))
	addf("%s# inclination_deg = %s", inner, fmtJSFloat(p.IncDeg))
	if p.OmegaNodeDeg != nil {
		addf("%s# ascending_node_deg = %s", inner, fmtJSFloat(*p.OmegaNodeDeg))
	}
	if p.ArgPeriDeg != nil {
		addf("%s# arg_pericenter_deg = %s", inner, fmtJSFloat(*p.ArgPeriDeg))
	}
	if p.Retrograde != nil {
		if *p.Retrograde {
			addf("%s# retrograde = yes", inner)
		} else {
			addf("%s# retrograde = no", inner)
		}
	}
	addf("%s# orbital_period_days = %s", inner, fmtJSFloat(p.PeriodDays))
	addf("%s# mass_earth = %s", inner, fmtJSFloat(p.MassEarth))
	if p.MassJup != nil {
		addf("%s# mass_jupiter = %s", inner, fmtJSFloat(*p.MassJup))
	}
	if p.MassLunar != nil {
		addf("%s# mass_lunar = %s", inner, fmtJSFloat(*p.MassLunar))
	}
	addf("%s# radius_earth = %s", inner, fmtJSFloat(p.RadiusEarth))
	addf("%s# radius_km = %s", inner, fmtJSFloat(p.RadiusKm))
	addf("%s# density_gcm3 = %s", inner, fmtJSFloat(p.DensityGcm3))
	addf("%s# gravity_g = %s", inner, fmtJSFloat(p.GravityG))
	addf("%s# composition = { rock = %s ice = %s gas = %s }", inner, fmtJSFloat(p.RockFrac), fmtJSFloat(p.IceFrac), fmtJSFloat(p.GasFrac))
	addf("%s# albedo = %s", inner, fmtJSFloat(p.Albedo))
	addf("%s# T_eq_K = %s", inner, fmtJSFloat(p.TEq))
	addf("%s# T_atm_K = %s", inner, fmtJSFloat(p.TAtm))
	addf("%s# greenhouse_K = %s", inner, fmtJSFloat(p.GreenhouseK))
	addf("%s# surface_temp_K = %s", inner, fmtJSFloat(p.SurfaceTempK))
	if p.TidalW != nil {
		addf("%s# tidal_heating_W = %s", inner, fmtJSFloat(*p.TidalW))
	}
	if p.TidalFluxWm2 != nil {
		addf("%s# tidal_flux_Wm2 = %s", inner, fmtJSFloat(*p.TidalFluxWm2))
	}
	addf("%s# mu_min = %s", inner, fmtJSFloat(p.MuMin))
	if p.PressureBar != nil {
		addf("%s# pressure_bar = %s", inner, fmtJSFloat(*p.PressureBar))
	} else {
		addf("%s# pressure_bar = null (No Solid Surface)", inner)
	}
	if p.SudarskyClass != nil && *p.SudarskyClass != "" {
		addf(`%s# sudarsky_class = "%s"`, inner, *p.SudarskyClass)
	}
	addf(`%s# atmosphere_type = "%s"`, inner, p.AtmosphereType)

	var gasParts []string
	for _, e := range p.Gases.Entries {
		if e.Value <= 0 {
			continue
		}
		gasParts = append(gasParts, fmt.Sprintf("%s = %s%%", e.Key, fmtFixedTrim(e.Value*100.0, 3)))
	}
	if len(gasParts) > 0 {
		addf("%s# atmosphere_gases = { %s }", inner, strings.Join(gasParts, " "))
	}

	if p.Hydrosphere != nil {
		h := p.Hydrosphere
		solv := h.Solvent
		if solv == "" {
			solv = "None"
		}
		cov := 0.0
		if h.CoveragePct != nil {
			cov = *h.CoveragePct
		}
		bio := "none"
		if h.Biosphere != nil && *h.Biosphere != "" {
			bio = *h.Biosphere
		}
		crustKm := 0.0
		if h.CrustKm != nil {
			crustKm = *h.CrustKm
		}
		addf(`%s# hydrosphere = { state = "%s" solvent = "%s" coverage_pct = %s biosphere = "%s" liq_km = %s sc_km = %s ice_km = %s si_km = %s crust_km = %s }`,
			inner, h.State, solv, fmtJSFloat(cov), bio, fmtJSFloat(h.LiqKm), fmtJSFloat(h.ScKm), fmtJSFloat(h.IceKm), fmtJSFloat(h.SiKm), fmtJSFloat(crustKm))
	}
	if p.RingSystem != nil {
		rs := p.RingSystem
		addf(`%s# ring_system = { class = "%s" inner_km = %s outer_km = %s optical_depth = %s composition = "%s" }`,
			inner, rs.RingClass, fmtJSFloat(rs.InnerRadiusKm), fmtJSFloat(rs.OuterRadiusKm), fmtJSFloat(rs.OpticalDepth), rs.CompositionLabel)
	}
	if p.RocheLimitRp != nil {
		addf("%s# roche_limit_rp = %s", inner, fmtJSFloat(*p.RocheLimitRp))
	}
	addf("%s# rotation_hours = %s", inner, fmtJSFloat(p.RotationHours))
	addf(`%s# spin_state = "%s"`, inner, p.SpinState)
	addf("%s# axial_tilt_deg = %s", inner, fmtJSFloat(p.AxialTiltDeg))
	if p.MagneticField != nil {
		mf := p.MagneticField
		addf(`%s# magnetic_field = { gauss = %s micro_tesla = %s moment_earth = %s dynamo = "%s" shielding_pct = %s radiation = "%s" }`,
			inner, fmtJSFloat(mf.SurfaceFieldGauss), fmtJSFloat(mf.SurfaceFieldMicroTesla), fmtJSFloat(mf.MagneticMomentEarth),
			mf.DynamoStatus, fmtJSFloat(mf.ShieldingEfficiencyPct), mf.RadiationLevel)
	}

	if len(p.MoonsOutput) > 0 {
		add("")
		lines = append(lines, p.MoonsOutput...)
	}
	addf("%s}", p.Indent)
	return strings.Join(lines, "\n")
}

// ExportSystemAsStellarisInitializer exports a RealisticStarSystemResult to Stellaris solar_system_initializer syntax.
func ExportSystemAsStellarisInitializer(systemResult RealisticStarSystemResult) string {
	sanitizeRealisticSystem(&systemResult)
	sysName := systemResult.Step1.Name
	if sysName == "" {
		sysName = systemResult.Step1.ID
	}
	if sysName == "" {
		sysName = fmt.Sprintf("Kepler-%d", systemResult.Roll)
	}
	safeID := nonAlnumRe.ReplaceAllString(strings.ToLower(sysName), "_") + "_initializer"
	stars := systemResult.Hierarchy.Stars
	primaryClass := "pc_g_star"
	if len(stars) > 0 {
		primaryClass = mapRealisticStarToArchitectClass(stars[0])
	}

	const scale = 50.0
	const exponent = 0.667
	const offset = 0.0

	var out []string
	out = append(out,
		"# ============================================================================",
		"# Stellaris Solar System Initializer — Generated by Zook Astro",
		fmt.Sprintf(`# System: "%s" (Roll #%d)`, sysName, systemResult.Roll),
		fmt.Sprintf("# Conversion Model: r = %s * (a_AU ^ %s) + %s", fmtJSFloat(scale), fmtJSFloat(exponent), fmtJSFloat(offset)),
		"# --- Unused System-Level Stargen Telemetry ---",
		fmt.Sprintf(`# architecture = "%s"`, systemResult.Hierarchy.ArchName),
		fmt.Sprintf("# progenitor_sys_mass_sol = %s", fmtJSFloat(systemResult.Step1.SysMass)),
		fmt.Sprintf("# system_age_gyr = %s", fmtJSFloat(systemResult.Step1.Age)),
		fmt.Sprintf("# metallicity_feh = %s", fmtJSFloat(systemResult.Step1.FeH)),
	)
	if systemResult.SeedUsed != nil {
		out = append(out, fmt.Sprintf("# seed_used = %d", *systemResult.SeedUsed))
	}
	out = append(out,
		"# ============================================================================",
		"",
		fmt.Sprintf("%s = {", safeID),
		fmt.Sprintf("\tname = \"NAME_%s\"", sysName),
		fmt.Sprintf("\tclass = \"%s\"", primaryClass),
		"",
	)

	for sIdx, st := range stars {
		stClass := mapRealisticStarToArchitectClass(st)
		stSize := int(math.Max(15, math.Min(35, math.Round(20+math.Log10(math.Max(0.08, st.Radius))*12))))
		var split *RealisticBinarySplit
		if sIdx > 0 && sIdx-1 < len(systemResult.Hierarchy.Splits) {
			sp := systemResult.Hierarchy.Splits[sIdx-1]
			split = &sp
		}
		starDist := 0
		if sIdx > 0 {
			if split != nil {
				starDist = int(math.Max(10, math.Round(scale*math.Pow(math.Max(0.01, split.AAU), exponent))))
			} else {
				starDist = 15 * sIdx
			}
		}
		angle := 180
		if sIdx == 0 {
			angle = 1
		}
		suffix := ""
		if len(stars) > 1 {
			suffix = " " + st.Label
		}
		out = append(out,
			"\tplanet = {",
			fmt.Sprintf("\t\tname = \"NAME_%s%s\"", sysName, suffix),
			fmt.Sprintf("\t\tclass = \"%s\"", stClass),
			fmt.Sprintf("\t\torbit_distance = %d", starDist),
			fmt.Sprintf("\t\torbit_angle = %d", angle),
			fmt.Sprintf("\t\tsize = %d", stSize),
			"\t\thas_ring = no",
			"\t\t# --- Unused Stargen Stellar Telemetry ---",
			fmt.Sprintf("\t\t# spectral_type = \"%s\"", st.SpectralType),
			fmt.Sprintf("\t\t# category = \"%s\"", st.Category),
			fmt.Sprintf("\t\t# mass_sol = %s", fmtJSFloat(st.Mass)),
			fmt.Sprintf("\t\t# radius_sol = %s", fmtJSFloat(st.Radius)),
			fmt.Sprintf("\t\t# luminosity_sol = %s", fmtJSFloat(st.LumNum)),
			fmt.Sprintf("\t\t# Teff_K = %s", fmtJSFloat(st.Teff)),
			fmt.Sprintf("\t\t# log_g = %s", fmtJSFloat(st.LogG)),
			fmt.Sprintf("\t\t# ms_lifetime_gyr = %s", fmtJSFloat(st.Tau)),
			fmt.Sprintf("\t\t# color_hex = \"%s\"", st.ColorHex),
		)
		if split != nil {
			out = append(out, fmt.Sprintf("\t\t# binary_split = { pair = \"%s\" a_AU = %s e = %s regime = \"%s\" }",
				split.Pair, fmtJSFloat(split.AAU), fmtJSFloat(split.E), split.Regime))
		}
		out = append(out, "\t}", "")
	}

	for zIdx, zone := range systemResult.Zones {
		out = append(out,
			"\t# ------------------------------------------------------------------------",
			fmt.Sprintf("\t# Zone %d: %s", zIdx+1, zone.Title),
			fmt.Sprintf("\t# zone_archetype = \"Type %s\" | disk_mass_earth = %s | a_snow_au = %s",
				zone.Archetype, fmtJSFloat(zone.DiskMassEarth), fmtJSFloat(zone.ASnow)),
			fmt.Sprintf("\t# stability_limits_au = { a_in = %s a_out = %s }", fmtJSFloat(zone.AIn), fmtJSFloat(zone.AOut)),
			"\t# ------------------------------------------------------------------------",
			"",
		)

		runningDist := offset
		planetCounter := 0
		for _, body := range zone.Bodies {
			exactDist := scale*math.Pow(math.Max(0.001, body.A), exponent) + offset
			stepDelta := int(math.Max(1, math.Round(exactDist-runningDist)))
			runningDist = exactDist

			if body.Kind == "belt" {
				out = append(out,
					"\tasteroid_belt = {",
					"\t\ttype = \"rocky_asteroid_belt\"",
					fmt.Sprintf("\t\tradius = %d", int(math.Round(exactDist))),
					fmt.Sprintf("\t\t# role = \"%s\"", body.Role),
					fmt.Sprintf("\t\t# semi_major_axis_au = %s", fmtJSFloat(body.A)),
					fmt.Sprintf("\t\t# birth_sma_au = %s", fmtJSFloat(body.ABirth)),
					fmt.Sprintf("\t\t# belt_width_au = %s", fmtJSFloat(body.BeltWidth)),
					fmt.Sprintf("\t\t# mass_earth = %s", fmtJSFloat(body.MassEarth)),
					fmt.Sprintf("\t\t# raw_slot_mass_earth = %s", fmtJSFloat(body.RawSlotMassE)),
					fmt.Sprintf("\t\t# inclination_deg = %s", fmtJSFloat(body.IncDeg)),
					fmt.Sprintf("\t\t# ascending_node_deg = %s", fmtJSFloat(body.OmegaNodeDeg)),
					"\t}",
					"",
				)
				continue
			}

			letter := string(rune(98 + planetCounter))
			planetCounter++
			effT := body.SurfaceTempK
			if effT == 0 {
				effT = body.TAtm
			}
			if effT == 0 {
				effT = body.TEq
			}
			cleanPClass := resolvePlanetClass(body.PlanetClass, effT, body.Hydrosphere, body.MassEarth, body.IceFrac, body.GasFrac >= 0.015 || body.MassEarth >= 15, body.PressureBar, body.Gases)
			displayName := fmt.Sprintf("%s %s (%s)", sysName, letter, cleanPClass)
			bodyForClass := body
			bodyForClass.PlanetClass = cleanPClass
			stPlanetClass := mapRealisticPlanetToArchitectClass(bodyForClass)
			pSize := CalculatePlanetSize(body.RadiusEarth, body.MassEarth)

			var moonBlocks []string
			prevMoonDist := 0
			for mIdx, m := range body.Moons {
				mEffT := m.SurfaceTempK
				if mEffT == 0 {
					mEffT = m.TAtm
				}
				if mEffT == 0 {
					mEffT = m.TEq
				}
				cleanMClass := resolveMoonClass(m.MoonClass, mEffT, m.Hydrosphere, m.IceFrac, m.MassEarth, m.PressureBar, m.Gases)
				moonDisplayName := fmt.Sprintf("%s %s-%d (%s)", sysName, letter, mIdx+1, cleanMClass)
				moonStClass := mapRealisticMoonToStellarisClass(m)
				mSize := CalculatePlanetSize(m.RadiusEarth, m.MassEarth)
				if mSize < 4 {
					mSize = 4
				}
				if mSize > 15 {
					mSize = 15
				}
				rawMoonOrbit := int(math.Max(float64(prevMoonDist+2), math.Round(3+math.Log10(math.Max(1.5, m.ARp))*5)))
				moonStep := rawMoonOrbit - prevMoonDist
				if moonStep < 2 {
					moonStep = 2
				}
				prevMoonDist = rawMoonOrbit
				retro := m.Retrograde
				moonBlocks = append(moonBlocks, formatBodyAsStellarisBlock(stellarisBodyParams{
					BlockKeyword: "moon", Indent: "\t\t", DisplayName: moonDisplayName,
					StellarisClass: moonStClass, Size: mSize, OrbitDistance: moonStep,
					CleanClass: cleanMClass, Origin: m.Origin, AKm: ptrFloat(m.AKm), ARp: ptrFloat(m.ARp),
					E: m.E, IncDeg: m.IncDeg, Retrograde: &retro, PeriodDays: m.PeriodDays,
					MassEarth: m.MassEarth, MassLunar: ptrFloat(m.MassLunar),
					RadiusEarth: m.RadiusEarth, RadiusKm: m.RadiusKm, DensityGcm3: m.DensityGcm3, GravityG: m.GravityG,
					RockFrac: m.RockFrac, IceFrac: m.IceFrac, GasFrac: m.GasFrac, Albedo: m.Albedo,
					TEq: m.TEq, TAtm: m.TAtm, SurfaceTempK: m.SurfaceTempK, GreenhouseK: m.GreenhouseK,
					TidalW: ptrFloat(m.TidalW), TidalFluxWm2: ptrFloat(m.TidalFluxWm2),
					MuMin: m.MuMin, PressureBar: m.PressureBar, AtmosphereType: m.AtmosphereType,
					Gases: m.Gases, Hydrosphere: m.Hydrosphere, RotationHours: m.RotationHours,
					SpinState: m.SpinState, AxialTiltDeg: m.AxialTiltDeg, MagneticField: m.MagneticField,
				}))
			}

			hasRing := body.Rings != nil && *body.Rings != ""
			out = append(out, formatBodyAsStellarisBlock(stellarisBodyParams{
				BlockKeyword: "planet", Indent: "\t", DisplayName: displayName,
				StellarisClass: stPlanetClass, Size: pSize, OrbitDistance: stepDelta,
				HasRing: &hasRing, CleanClass: cleanPClass, Role: body.Role,
				MigrationHistory: body.MigrationHistory, AAU: ptrFloat(body.A), ABirthAU: ptrFloat(body.ABirth),
				E: body.E, IncDeg: body.IncDeg, OmegaNodeDeg: ptrFloat(body.OmegaNodeDeg), ArgPeriDeg: ptrFloat(body.ArgPeriDeg),
				PeriodDays: body.OrbitalPeriodDays, MassEarth: body.MassEarth, MassJup: ptrFloat(body.MassJup),
				RadiusEarth: body.RadiusEarth, RadiusKm: roundTo(body.RadiusEarth*6371.0, 2),
				DensityGcm3: body.DensityGcm3, GravityG: body.GravityG,
				RockFrac: body.RockFrac, IceFrac: body.IceFrac, GasFrac: body.GasFrac, Albedo: body.Albedo,
				TEq: body.TEq, TAtm: body.TAtm, SurfaceTempK: body.SurfaceTempK, GreenhouseK: body.GreenhouseK,
				MuMin: body.MuMin, PressureBar: body.PressureBar, SudarskyClass: body.SudarskyClass,
				AtmosphereType: body.AtmosphereType, Gases: body.Gases, Hydrosphere: body.Hydrosphere,
				RingSystem: body.RingSystem, RocheLimitRp: body.RocheLimitRp,
				RotationHours: body.RotationHours, SpinState: body.SpinState, AxialTiltDeg: body.AxialTiltDeg,
				MagneticField: body.MagneticField, MoonsOutput: moonBlocks,
			}), "")
		}
	}

	out = append(out, "}")
	return strings.Join(out, "\n")
}
