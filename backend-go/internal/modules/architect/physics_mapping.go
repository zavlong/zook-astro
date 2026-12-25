package architect

import (
	"math"
	"strconv"
	"strings"
)

func getPlanetVisualColor(b RealisticBody) string {
	if b.GasFrac >= 0.15 {
		if b.SudarskyClass != nil {
			switch *b.SudarskyClass {
			case "I":
				return "#f59e0b"
			case "II":
				return "#93c5fd"
			case "III":
				return "#3b82f6"
			case "IV":
				return "#6366f1"
			case "V":
				return "#ef4444"
			}
		}
		return "#a78bfa"
	}
	pc := b.PlanetClass
	solv := ""
	if b.Hydrosphere != nil {
		solv = b.Hydrosphere.Solvent
	}
	switch {
	case strings.Contains(pc, "Lava") || strings.Contains(pc, "Molten"):
		return "#f97316"
	case strings.Contains(pc, "Sulfuric Acid") || solv == "H2SO4":
		return "#a3e635"
	case strings.Contains(pc, "SO2 Ocean") || solv == "SO2":
		return "#facc15"
	case strings.Contains(pc, "CO2 Ocean") || solv == "CO2":
		return "#2dd4bf"
	case strings.Contains(pc, "Cryo-Ammonia") || solv == "NH3-H2O":
		return "#818cf8"
	case strings.Contains(pc, "Titan") || solv == "CH4-C2H6":
		return "#fbbf24"
	case strings.Contains(pc, "Habitable") && !strings.Contains(pc, "Pelagic"):
		return "#10b981"
	case b.Hydrosphere != nil:
		return "#0ea5e9"
	case strings.Contains(pc, "Venusian") || strings.Contains(pc, "Toxic"):
		return "#eab308"
	case b.IceFrac >= 0.25:
		return "#67e8f9"
	default:
		return "#d97706"
	}
}

func getMoonVisualColor(m RealisticMoon) string {
	mc := m.MoonClass
	solv := ""
	if m.Hydrosphere != nil {
		solv = m.Hydrosphere.Solvent
	}
	switch {
	case strings.Contains(mc, "SO2-Ocean") || solv == "SO2":
		return "#facc15"
	case strings.Contains(mc, "Sulfuric Acid") || solv == "H2SO4":
		return "#a3e635"
	case strings.Contains(mc, "CO2-Ocean") || solv == "CO2":
		return "#2dd4bf"
	case strings.Contains(mc, "Cryo-Ammonia") || solv == "NH3-H2O":
		return "#818cf8"
	case strings.Contains(mc, "Volcanic") || strings.Contains(mc, "Io"):
		return "#f97316"
	case strings.Contains(mc, "Habitable"):
		return "#10b981"
	case strings.Contains(mc, "Titan"):
		return "#fbbf24"
	case strings.Contains(mc, "Europa") || m.Hydrosphere != nil:
		return "#38bdf8"
	case m.IceFrac >= 0.25:
		return "#67e8f9"
	case strings.Contains(mc, "Captured"):
		return "#94a3b8"
	default:
		return "#cbd5e1"
	}
}

func mapRealisticStarToArchitectClass(st RealisticStarNode) string {
	if strings.Contains(st.Category, "Black Hole") {
		return "pc_black_hole"
	}
	if strings.Contains(st.Category, "Neutron") {
		return "pc_neutron_star"
	}
	if strings.Contains(st.Category, "White Dwarf") {
		return "pc_white_dwarf"
	}
	if len(st.SpectralType) > 0 {
		switch st.SpectralType[0] {
		case 'O', 'B':
			return "pc_b_star"
		case 'A':
			return "pc_a_star"
		case 'F':
			return "pc_f_star"
		case 'G':
			return "pc_g_star"
		case 'K':
			return "pc_k_star"
		}
	}
	return "pc_m_star"
}

func mapRealisticPlanetToArchitectClass(b RealisticBody) string {
	pc := b.PlanetClass
	if strings.Contains(pc, "Gas Giant") || strings.Contains(pc, "Hot Jupiter") {
		return "pc_gas_giant"
	}
	if strings.Contains(pc, "Ice Giant") || strings.Contains(pc, "Neptune") || strings.Contains(pc, "Gas Dwarf") {
		return "pc_ice_giant"
	}
	if strings.Contains(pc, "Molten") || strings.Contains(pc, "Lava") || b.SurfaceTempK >= 800 {
		return "pc_molten"
	}
	for _, kw := range []string{"Toxic", "Venusian", "Supercritical", "Sulfuric", "Sulfurous", "Carbonic", "Ammonia", "Methane", "Titan"} {
		if strings.Contains(pc, kw) {
			return "pc_toxic"
		}
	}
	if strings.Contains(pc, "Aquatic Ocean") || strings.Contains(pc, "Water Ocean") || strings.Contains(pc, "Pelagic") || strings.Contains(pc, "Water World") {
		return "pc_ocean"
	}
	if (strings.Contains(pc, "Aquatic") && (strings.Contains(pc, "Temperate") || strings.Contains(pc, "Warm"))) ||
		strings.Contains(pc, "Habitable") || strings.Contains(pc, "Terrestrial") {
		if b.SurfaceTempK > 302 {
			return "pc_tropical"
		}
		if b.SurfaceTempK < 278 {
			return "pc_arctic"
		}
		return "pc_continental"
	}
	if strings.Contains(pc, "Frozen") || strings.Contains(pc, "Icy") {
		return "pc_frozen"
	}
	if strings.Contains(pc, "Airless") || strings.Contains(pc, "Martian") || b.TEq < 180 {
		return "pc_barren_cold"
	}
	return "pc_barren"
}

func mapRealisticMoonToStellarisClass(m RealisticMoon) string {
	mc := m.MoonClass
	if strings.Contains(mc, "Volcanic") || strings.Contains(mc, "Io") || m.SurfaceTempK >= 800 {
		return "pc_molten"
	}
	for _, kw := range []string{"Titan", "SO2-Ocean", "Sulfuric Acid", "CO2-Ocean", "Cryo-Ammonia", "Supercritical"} {
		if strings.Contains(mc, kw) {
			return "pc_toxic"
		}
	}
	cov := 0.0
	if m.Hydrosphere != nil && m.Hydrosphere.CoveragePct != nil {
		cov = *m.Hydrosphere.CoveragePct
	}
	if strings.Contains(mc, "Habitable") || (m.Hydrosphere != nil && m.Hydrosphere.Solvent == "H2O" && cov > 0 && m.SurfaceTempK >= 250 && m.SurfaceTempK <= 340) {
		if cov >= 85 {
			return "pc_ocean"
		}
		return "pc_continental"
	}
	if strings.Contains(mc, "Europa") || strings.Contains(mc, "Icy") || strings.Contains(mc, "Triton") || m.IceFrac >= 0.15 {
		return "pc_frozen"
	}
	if m.TEq < 180 {
		return "pc_barren_cold"
	}
	return "pc_barren"
}

func sanitizeRealisticSystem(sys *RealisticStarSystemResult) {
	if sys == nil {
		return
	}
	for zi := range sys.Zones {
		zone := &sys.Zones[zi]
		for bi := range zone.Bodies {
			body := &zone.Bodies[bi]
			if body.Kind != "planet" {
				continue
			}
			hasEnv := body.GasFrac >= 0.015 || body.MassEarth >= 12
			tEq := body.TEq
			if tEq == 0 {
				tEq = 255
			}
			tAtm := body.TAtm
			if tAtm == 0 {
				tAtm = tEq
			}
			tSurf := body.SurfaceTempK
			if tSurf == 0 {
				tSurf = tAtm
			}
			cov := 0.0
			if body.Hydrosphere != nil && body.Hydrosphere.CoveragePct != nil {
				cov = *body.Hydrosphere.CoveragePct
			}
			hasSubLiq := cov > 0 && body.Hydrosphere != nil && body.Hydrosphere.Solvent != "Supercritical H2O"
			hasSubAtmo := body.PressureBar != nil && *body.PressureBar > 0 && *body.PressureBar < 220.6 && tSurf < 647.1
			if !hasEnv && (hasSubLiq || hasSubAtmo) && (strings.Contains(body.PlanetClass, "Supercritical") || strings.Contains(body.AtmosphereType, "Supercritical")) {
				body.PlanetClass = resolvePlanetClass(body.PlanetClass, tSurf, body.Hydrosphere, body.MassEarth, body.IceFrac, false, body.PressureBar, body.Gases)
				body.AtmosphereType = deriveAtmosphereClassification(body.PressureBar, body.Gases, false, false)
			}
			isAlreadySC := !hasSubLiq && !hasSubAtmo &&
				((body.Hydrosphere != nil && (body.Hydrosphere.Solvent == "Supercritical H2O" || strings.Contains(body.Hydrosphere.State, "Supercritical"))) ||
					strings.Contains(body.PlanetClass, "Supercritical") || strings.Contains(body.PlanetClass, "Steam"))
			if !hasEnv && !isAlreadySC && body.MassEarth >= 0.25 && body.IceFrac >= 0.04 && (tEq >= 310 || tSurf >= 647.1 || (tSurf >= 273.15 && !hasSubLiq)) {
				grav := math.Max(0.05, body.GravityG)
				rE := math.Max(0.1, body.RadiusEarth)
				totW := math.Max(80, math.Round(rE*6371*(1-math.Pow(1-math.Max(0.02, body.IceFrac), 0.42))))
				scK := math.Min(math.Round(totW*0.32), math.Round(420/grav))
				siK := math.Round((totW - scK) * 0.7)
				body.PressureBar = nil
				body.GreenhouseK = 0
				body.SurfaceTempK = tAtm
				body.Gases = OrderedGasMap{Entries: []OrderedGasEntry{{Key: "H2O", Value: 0.88}, {Key: "CO2", Value: 0.09}, {Key: "N2", Value: 0.03}}}
				body.Hydrosphere = &RealisticHydrosphere{
					State: "Continuous Supercritical Fluid -> Superionic Ice XVIII (No Surface)", Solvent: "Supercritical H2O",
					LiqKm: 0, ScKm: scK, IceKm: math.Max(0, totW-scK-siK), SiKm: siK,
				}
				body.PlanetClass = resolvePlanetClass("Supercritical Water World", body.SurfaceTempK, body.Hydrosphere, body.MassEarth, body.IceFrac, false, body.PressureBar, body.Gases)
				body.AtmosphereType = deriveAtmosphereClassification(body.PressureBar, body.Gases, false, true)
			} else if !hasEnv && !isAlreadySC && body.IceFrac > 0 && tSurf >= 273.15 && (body.Hydrosphere == nil || cov == 0) {
				body.IceFrac = 0
				body.RockFrac = roundTo(1-body.GasFrac, 4)
				rE := roundTo(math.Max(0.08, math.Pow(body.MassEarth, 0.279)*0.98), 3)
				body.RadiusEarth = rE
				body.DensityGcm3 = roundTo(5.514*(body.MassEarth/math.Pow(rE, 3)), 2)
				body.GravityG = roundTo(body.MassEarth/(rE*rE), 2)
				body.PlanetClass = resolvePlanetClass(body.PlanetClass, tSurf, body.Hydrosphere, body.MassEarth, body.IceFrac, false, body.PressureBar, body.Gases)
			}
			for mi := range body.Moons {
				m := &body.Moons[mi]
				mT := m.SurfaceTempK
				if mT == 0 {
					mT = m.TAtm
				}
				if mT == 0 {
					mT = m.TEq
				}
				if mT == 0 {
					mT = 200
				}
				mCov := 0.0
				if m.Hydrosphere != nil && m.Hydrosphere.CoveragePct != nil {
					mCov = *m.Hydrosphere.CoveragePct
				}
				if m.IceFrac > 0 && mT >= 273.15 && (m.Hydrosphere == nil || mCov == 0) {
					m.IceFrac = 0
					m.RockFrac = 1
					rmE := math.Max(0.0005, 0.98*math.Pow(m.MassEarth, 0.275))
					m.RadiusEarth = roundTo(rmE, 4)
					m.RadiusKm = math.Max(8, math.Round(rmE*6371))
					m.DensityGcm3 = roundTo((5.514*m.MassEarth)/math.Pow(rmE, 3), 2)
					m.GravityG = roundTo(m.MassEarth/(rmE*rmE), 3)
					m.MoonClass = resolveMoonClass(m.MoonClass, mT, m.Hydrosphere, m.IceFrac, m.MassEarth, m.PressureBar, m.Gases)
				}
			}
		}
	}
}

func formatCleanNumber(val float64, maxSigFigs int) float64 {
	if math.IsNaN(val) || math.IsInf(val, 0) || val == 0 {
		return 0
	}
	if math.Abs(val) >= 100 {
		return roundTo(val, 1)
	}
	if math.Abs(val) >= 1 {
		return roundTo(val, 3)
	}
	s := strconv.FormatFloat(val, 'g', maxSigFigs, 64)
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return val
	}
	return f
}
