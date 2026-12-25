package sector

import (
	"math"
	"strings"
)

// PlanetBlankFieldFlags mirrors PlanetBlankFieldFlags in systemEditorPhysics.ts.
type PlanetBlankFieldFlags struct {
	ABlank        bool `json:"aBlank,omitempty"`
	EBlank        bool `json:"eBlank,omitempty"`
	PeriodBlank   bool `json:"periodBlank,omitempty"`
	IncBlank      bool `json:"incBlank,omitempty"`
	RotBlank      bool `json:"rotBlank,omitempty"`
	TiltBlank     bool `json:"tiltBlank,omitempty"`
	MassBlank     bool `json:"massBlank,omitempty"`
	RadiusBlank   bool `json:"radiusBlank,omitempty"`
	GravityBlank  bool `json:"gravityBlank,omitempty"`
	DensityBlank  bool `json:"densityBlank,omitempty"`
	RockBlank     bool `json:"rockBlank,omitempty"`
	IceBlank      bool `json:"iceBlank,omitempty"`
	GasBlank      bool `json:"gasBlank,omitempty"`
	PressureBlank bool `json:"pressureBlank,omitempty"`
	AlbedoBlank   bool `json:"albedoBlank,omitempty"`
	TeqBlank      bool `json:"teqBlank,omitempty"`
	GhBlank       bool `json:"ghBlank,omitempty"`
	TsurfBlank    bool `json:"tsurfBlank,omitempty"`
}

// AutoFillBlankPlanetFields mirrors autoFillBlankPlanetFields in systemEditorPhysics.ts.
func AutoFillBlankPlanetFields(planet ZoneBody, hostStarMass, hostStarLum float64, flags PlanetBlankFieldFlags) ZoneBody {
	p := planet
	p.Gases = EnsureNormalizedGasRecord(planet.Gases)

	isABlank := flags.ABlank || p.A <= 0
	isPeriodBlank := flags.PeriodBlank || p.OrbitalPeriodDays <= 0
	if isABlank && !isPeriodBlank {
		p.A = RoundFixed(math.Pow(math.Pow(p.OrbitalPeriodDays/365.25, 2)*math.Max(0.05, hostStarMass), 1.0/3.0), 3)
	} else if isABlank {
		p.A = 1.0
	}
	if isPeriodBlank {
		p.OrbitalPeriodDays = RoundFixed(365.25*math.Sqrt(math.Pow(p.A, 3)/math.Max(0.05, hostStarMass)), 1)
	}
	if flags.EBlank || p.E < 0 {
		p.E = 0.02
	}
	if flags.IncBlank || p.IncDeg < 0 {
		p.IncDeg = 1.2
	}
	if flags.RotBlank || p.RotationHours <= 0 {
		p.RotationHours = 24.0
	}
	if flags.TiltBlank || p.AxialTiltDeg < 0 {
		p.AxialTiltDeg = 23.4
	}

	if flags.RockBlank && flags.IceBlank && flags.GasBlank {
		p.RockFrac, p.IceFrac, p.GasFrac = 0.7, 0.3, 0.0
	} else {
		if flags.RockBlank {
			p.RockFrac = math.Max(0, RoundFixed(1-p.IceFrac-p.GasFrac, 3))
		}
		if flags.IceBlank {
			p.IceFrac = math.Max(0, RoundFixed(1-p.RockFrac-p.GasFrac, 3))
		}
		if flags.GasBlank {
			p.GasFrac = math.Max(0, RoundFixed(1-p.RockFrac-p.IceFrac, 3))
		}
	}

	isMassBlank := flags.MassBlank || p.MassEarth <= 0
	isRadBlank := flags.RadiusBlank || p.RadiusEarth <= 0
	isGravBlank := flags.GravityBlank || p.GravityG <= 0
	isDensBlank := flags.DensityBlank || p.DensityGcm3 <= 0

	if isMassBlank {
		switch {
		case !isRadBlank && !isGravBlank:
			p.MassEarth = RoundFixed(p.GravityG*p.RadiusEarth*p.RadiusEarth, 3)
		case !isRadBlank && !isDensBlank:
			p.MassEarth = RoundFixed((p.DensityGcm3/5.514)*math.Pow(p.RadiusEarth, 3), 3)
		case !isRadBlank:
			p.MassEarth = RoundFixed(math.Pow(p.RadiusEarth, 3.5), 3)
		default:
			p.MassEarth = 1.0
		}
	}
	p.MassJup = RoundFixed(p.MassEarth/317.83, 5)

	if isRadBlank {
		if !isDensBlank && p.DensityGcm3 > 0 {
			p.RadiusEarth = RoundFixed(math.Pow((5.514*p.MassEarth)/p.DensityGcm3, 1.0/3.0), 3)
		} else if !isGravBlank && p.GravityG > 0 {
			p.RadiusEarth = RoundFixed(math.Sqrt(p.MassEarth/p.GravityG), 3)
		} else {
			cIce := p.IceFrac / math.Max(1e-4, p.RockFrac+p.IceFrac)
			rCore := math.Pow(p.MassEarth*(1-p.GasFrac), 0.279) * (0.98*(1-cIce) + 1.19*cIce)
			if p.GasFrac > 0.01 {
				p.RadiusEarth = RoundFixed(rCore*(1+1.85*math.Pow(p.GasFrac, 0.55)), 3)
			} else {
				p.RadiusEarth = RoundFixed(math.Max(0.08, rCore), 3)
			}
		}
	}
	if isGravBlank {
		p.GravityG = RoundFixed(p.MassEarth/(p.RadiusEarth*p.RadiusEarth), 3)
	}
	if isDensBlank {
		p.DensityGcm3 = RoundFixed((5.514*p.MassEarth)/math.Pow(p.RadiusEarth, 3), 2)
	}

	if flags.AlbedoBlank || p.Albedo < 0 || p.Albedo >= 1 {
		p.Albedo = 0.3
	}
	if flags.PressureBlank || p.PressureBar == nil {
		v := 1.0
		if strings.Contains(p.AtmosphereType, "Vacuum") {
			v = 0
		}
		p.PressureBar = &v
	}

	computedTeq := JSRound(278.5 * (math.Pow(math.Max(1e-5, hostStarLum), 0.25) / math.Sqrt(p.A)) * math.Pow(1-p.Albedo, 0.25))
	if flags.TeqBlank || p.TEq <= 0 {
		p.TEq = computedTeq
	}
	isGhBlank := flags.GhBlank || p.GreenhouseK < 0
	isTsurfBlank := flags.TsurfBlank || p.SurfaceTempK <= 0
	if isGhBlank && !isTsurfBlank {
		p.GreenhouseK = math.Max(0, RoundFixed(p.SurfaceTempK-p.TEq, 1))
	} else if isGhBlank {
		p.GreenhouseK = ComputeGreenhouseWarming(p.PressureBar, p.Gases, p.TEq, p.GravityG)
	}
	if isTsurfBlank {
		p.SurfaceTempK = RoundFixed(p.TEq+p.GreenhouseK, 1)
	}
	p.TAtm = p.TEq
	return p
}

// AutoCalculatePlanetPhysics mirrors autoCalculatePlanetPhysics in systemEditorPhysics.ts.
func AutoCalculatePlanetPhysics(planet ZoneBody, hostStarMass, hostStarLum float64) ZoneBody {
	p := planet
	p.Gases = EnsureNormalizedGasRecord(planet.Gases)

	a := planet.A
	if a <= 0 {
		a = 1.0
	}
	a = math.Max(0.005, a)
	mEarth := planet.MassEarth
	if mEarth <= 0 {
		mEarth = 1.0
	}
	mEarth = math.Max(0.0005, mEarth)
	rEarth := planet.RadiusEarth
	if rEarth <= 0 {
		rEarth = 1.0
	}
	rEarth = math.Max(0.02, rEarth)
	albedo := Clamp(planet.Albedo, 0, 0.95)

	p.A = a
	p.MassEarth = mEarth
	p.MassJup = RoundFixed(mEarth/317.83, 5)
	p.RadiusEarth = rEarth
	p.GravityG = RoundFixed(mEarth/(rEarth*rEarth), 3)
	p.DensityGcm3 = RoundFixed((5.514*mEarth)/math.Pow(rEarth, 3), 2)
	p.OrbitalPeriodDays = RoundFixed(365.25*math.Sqrt(math.Pow(a, 3)/math.Max(0.05, hostStarMass)), 1)

	teq := JSRound(278.5 * (math.Pow(math.Max(1e-5, hostStarLum), 0.25) / math.Sqrt(a)) * math.Pow(1-albedo, 0.25))
	p.TEq = teq
	p.TAtm = teq

	hasCustomGases := len(p.Gases) > 0
	var gh float64
	if hasCustomGases {
		gh = ComputeGreenhouseWarming(p.PressureBar, p.Gases, teq, p.GravityG)
	} else if p.PressureBar != nil && *p.PressureBar != 0 {
		gh = RoundFixed(*p.PressureBar*12, 1)
	}
	p.GreenhouseK = gh
	p.SurfaceTempK = math.Max(3, RoundFixed(teq+gh, 1))

	isGasGiant := p.GasFrac >= 0.05 || p.MassEarth >= 15 ||
		strings.Contains(p.PlanetClass, "Giant") ||
		strings.Contains(p.PlanetClass, "Jupiter") ||
		strings.Contains(p.PlanetClass, "Neptune")
	p.PlanetClass = ResolvePlanetClass(p.PlanetClass, p.SurfaceTempK, p.Hydrosphere, p.MassEarth, p.IceFrac, isGasGiant, p.PressureBar, p.Gases)
	if hasCustomGases || p.PressureBar == nil || *p.PressureBar == 0 {
		p.AtmosphereType = DeriveAtmosphereClassification(p.PressureBar, p.Gases, isGasGiant, strings.Contains(p.PlanetClass, "Supercritical"))
	}
	return p
}

// AutoCalculateMoonPhysics mirrors autoCalculateMoonPhysics in systemEditorPhysics.ts.
func AutoCalculateMoonPhysics(moon Moon, hostPlanet ZoneBody, hostStarLum float64) Moon {
	m := moon
	m.Gases = EnsureNormalizedGasRecord(moon.Gases)

	aRp := moon.ARp
	if aRp <= 0 {
		aRp = 10
	}
	aRp = math.Max(1.5, aRp)
	pRadEarth := hostPlanet.RadiusEarth
	if pRadEarth <= 0 {
		pRadEarth = 1.0
	}
	pRadKm := pRadEarth * 6371.0
	m.AKm = JSRound(aRp * pRadKm)

	pMassEarth := hostPlanet.MassEarth
	if pMassEarth <= 0 {
		pMassEarth = 1.0
	}
	gmPlanet := 3.986004418e5 * math.Max(0.001, pMassEarth)
	periodSec := 2 * math.Pi * math.Sqrt(math.Pow(m.AKm, 3)/gmPlanet)
	m.PeriodDays = RoundFixed(periodSec/86400.0, 2)

	mEarth := moon.MassEarth
	if mEarth <= 0 {
		ml := moon.MassLunar
		if ml <= 0 {
			ml = 1.0
		}
		mEarth = ml * 0.0123
	}
	mEarth = math.Max(0.00001, mEarth)
	rEarth := moon.RadiusEarth
	if rEarth <= 0 {
		rEarth = 0.272
	}
	rEarth = math.Max(0.01, rEarth)

	m.MassEarth = RoundFixed(mEarth, 5)
	m.MassLunar = RoundFixed(mEarth/0.0123, 3)
	m.RadiusEarth = RoundFixed(rEarth, 3)
	m.RadiusKm = JSRound(rEarth * 6371.0)
	m.GravityG = RoundFixed(mEarth/(rEarth*rEarth), 3)
	m.DensityGcm3 = RoundFixed((5.514*mEarth)/math.Pow(rEarth, 3), 2)

	aAU := hostPlanet.A
	if aAU <= 0 {
		aAU = 1.0
	}
	aAU = math.Max(0.01, aAU)
	alb := Clamp(moon.Albedo, 0, 0.95)
	teq := JSRound(278.5 * (math.Pow(math.Max(1e-5, hostStarLum), 0.25) / math.Sqrt(aAU)) * math.Pow(1-alb, 0.25))
	m.TEq = teq
	m.TAtm = teq
	gh := ComputeGreenhouseWarming(m.PressureBar, m.Gases, teq, m.GravityG)
	m.GreenhouseK = gh
	m.SurfaceTempK = math.Max(3, RoundFixed(teq+gh, 1))
	m.MoonClass = ResolveMoonClass(m.MoonClass, m.SurfaceTempK, m.Hydrosphere, m.IceFrac, m.MassEarth, m.PressureBar, m.Gases)
	return m
}
