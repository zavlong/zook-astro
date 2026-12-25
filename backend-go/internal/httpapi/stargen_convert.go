package httpapi

import (
	"github.com/zookastro/backend-go/internal/engines/sector"
	stargenengine "github.com/zookastro/backend-go/internal/engines/stargen"
)

func convertStarNode(s stargenengine.StarNode) sector.StarNode {
	var lum any
	if s.Lum.IsString {
		lum = s.Lum.Str
	} else {
		lum = s.Lum.Num
	}
	return sector.StarNode{
		Label:        s.Label,
		Category:     s.Category,
		Mass:         s.Mass,
		Lum:          lum,
		LumNum:       s.LumNum,
		Radius:       s.Radius,
		Teff:         float64(s.Teff),
		LogG:         s.LogG,
		Tau:          s.Tau,
		SpectralType: s.SpectralType,
		ColorHex:     s.ColorHex,
	}
}

func convertHydrosphere(h *stargenengine.Hydrosphere) *sector.Hydrosphere {
	if h == nil {
		return nil
	}
	var cov *float64
	if h.CoveragePct != nil {
		v := float64(*h.CoveragePct)
		cov = &v
	}
	var crust *float64
	if h.CrustKm != nil {
		v := float64(*h.CrustKm)
		crust = &v
	}
	var bio *string
	if h.Biosphere != nil {
		v := *h.Biosphere
		bio = &v
	}
	return &sector.Hydrosphere{
		State:       h.State,
		Solvent:     h.Solvent,
		CoveragePct: cov,
		Biosphere:   bio,
		LiqKm:       float64(h.LiqKm),
		ScKm:        float64(h.ScKm),
		IceKm:       float64(h.IceKm),
		SiKm:        float64(h.SiKm),
		CrustKm:     crust,
	}
}

func convertMagneticField(m stargenengine.MagneticField) sector.MagneticField {
	return sector.MagneticField{
		SurfaceFieldGauss:      m.SurfaceFieldGauss,
		SurfaceFieldMicroTesla: m.SurfaceFieldMicroTesla,
		MagneticMomentEarth:    m.MagneticMomentEarth,
		DynamoStatus:           m.DynamoStatus,
		HasActiveDynamo:        m.HasActiveDynamo,
		CoreState:              m.CoreState,
		MagnetopauseRadiusRp:   m.MagnetopauseRadiusRp,
		BowShockRadiusRp:       m.BowShockRadiusRp,
		ShieldingEfficiencyPct: float64(m.ShieldingEfficiencyPct),
		RadiationLevel:         m.RadiationLevel,
		AuroraDescription:      m.AuroraDescription,
		BiosphereImplication:   m.BiosphereImplication,
	}
}

func convertRingSystem(r *stargenengine.RingSystem) *sector.RingSystem {
	if r == nil {
		return nil
	}
	return &sector.RingSystem{
		RingClass:        r.RingClass,
		InnerRadiusRp:    r.InnerRadiusRp,
		OuterRadiusRp:    r.OuterRadiusRp,
		InnerRadiusKm:    float64(r.InnerRadiusKm),
		OuterRadiusKm:    float64(r.OuterRadiusKm),
		MassLunar:        r.MassLunar,
		MassTt:           float64(r.MassTt),
		RockFrac:         r.RockFrac,
		IceFrac:          r.IceFrac,
		MetalFrac:        r.MetalFrac,
		CompositionLabel: r.CompositionLabel,
		OpticalDepth:     r.OpticalDepth,
	}
}

func cloneGases(in map[string]float64) map[string]float64 {
	if in == nil {
		return map[string]float64{}
	}
	out := make(map[string]float64, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func convertMoon(m stargenengine.Moon) sector.Moon {
	var mag *sector.MagneticField
	if m.MagneticField != nil {
		mv := convertMagneticField(*m.MagneticField)
		mag = &mv
	}
	var teff float64
	if m.HostStarTeff != nil {
		teff = float64(*m.HostStarTeff)
	}
	var pBar *float64
	if m.PressureBar != nil {
		v := *m.PressureBar
		pBar = &v
	}
	return sector.Moon{
		ID:             m.ID,
		Name:           m.Name,
		MoonClass:      m.MoonClass,
		Origin:         m.Origin,
		ARp:            m.ARp,
		AKm:            float64(m.AKm),
		E:              m.E,
		IncDeg:         m.IncDeg,
		PeriodDays:     m.PeriodDays,
		MassEarth:      m.MassEarth,
		MassLunar:      m.MassLunar,
		RadiusEarth:    m.RadiusEarth,
		RadiusKm:       float64(m.RadiusKm),
		DensityGcm3:    m.DensityGcm3,
		GravityG:       m.GravityG,
		RockFrac:       m.RockFrac,
		IceFrac:        m.IceFrac,
		GasFrac:        m.GasFrac,
		Albedo:         m.Albedo,
		TEq:            m.TEq,
		TAtm:           m.TAtm,
		SurfaceTempK:   m.SurfaceTempK,
		GreenhouseK:    m.GreenhouseK,
		TidalW:         m.TidalW,
		TidalFluxWm2:   m.TidalFluxWm2,
		MuMin:          m.MuMin,
		PressureBar:    pBar,
		AtmosphereType: m.AtmosphereType,
		Gases:          cloneGases(m.Gases),
		Hydrosphere:    convertHydrosphere(m.Hydrosphere),
		Retrograde:     m.Retrograde,
		RotationHours:  m.RotationHours,
		SpinState:      m.SpinState,
		AxialTiltDeg:   m.AxialTiltDeg,
		MagneticField:  mag,
		HostStarTeff:   teff,
	}
}

func convertBodyOrBelt(b stargenengine.BodyOrBelt) sector.ZoneBody {
	if b.Kind == "belt" && b.Belt != nil {
		bt := b.Belt
		return sector.ZoneBody{
			Kind:             bt.Kind,
			Role:             bt.Role,
			A:                bt.A,
			ABirth:           bt.ABirth,
			BeltWidth:        bt.BeltWidth,
			RawSlotMassEarth: bt.RawSlotMassEarth,
			MassEarth:        bt.MassEarth,
			IncDeg:           bt.IncDeg,
			OmegaNodeDeg:     bt.OmegaNodeDeg,
		}
	}
	if b.Planet == nil {
		return sector.ZoneBody{Kind: b.Kind}
	}
	p := b.Planet
	moons := make([]sector.Moon, len(p.Moons))
	for i, m := range p.Moons {
		moons[i] = convertMoon(m)
	}
	mag := convertMagneticField(p.MagneticField)
	var teff float64
	if p.HostStarTeff != nil {
		teff = float64(*p.HostStarTeff)
	}
	var pBar *float64
	if p.PressureBar != nil {
		v := *p.PressureBar
		pBar = &v
	}
	var sud *string
	if p.SudarskyClass != nil {
		v := *p.SudarskyClass
		sud = &v
	}
	var rings *string
	if p.Rings != nil {
		v := *p.Rings
		rings = &v
	}
	var zIdx *int
	if p.ZoneIdx != nil {
		v := *p.ZoneIdx
		zIdx = &v
	}
	return sector.ZoneBody{
		Kind:                 p.Kind,
		Role:                 p.Role,
		A:                    p.A,
		ABirth:               p.ABirth,
		E:                    p.E,
		IncDeg:               p.IncDeg,
		OmegaNodeDeg:         p.OmegaNodeDeg,
		ArgPeriDeg:           p.ArgPeriDeg,
		MigrationHistory:     p.MigrationHistory,
		MassEarth:            p.MassEarth,
		MassJup:              p.MassJup,
		RadiusEarth:          p.RadiusEarth,
		DensityGcm3:          p.DensityGcm3,
		GravityG:             p.GravityG,
		RockFrac:             p.RockFrac,
		IceFrac:              p.IceFrac,
		GasFrac:              p.GasFrac,
		TEq:                  p.TEq,
		TAtm:                 p.TAtm,
		SurfaceTempK:         p.SurfaceTempK,
		GreenhouseK:          p.GreenhouseK,
		MuMin:                p.MuMin,
		Albedo:               p.Albedo,
		PressureBar:          pBar,
		SudarskyClass:        sud,
		PlanetClass:          p.PlanetClass,
		AtmosphereType:       p.AtmosphereType,
		Gases:                cloneGases(p.Gases),
		Hydrosphere:          convertHydrosphere(p.Hydrosphere),
		Rings:                rings,
		RingSystem:           convertRingSystem(p.RingSystem),
		RocheLimitRp:         p.RocheLimitRp,
		Moons:                moons,
		OrbitalPeriodDays:    p.OrbitalPeriodDays,
		RotationHours:        p.RotationHours,
		SpinState:            p.SpinState,
		AxialTiltDeg:         p.AxialTiltDeg,
		MagneticField:        &mag,
		HostStarTeff:         teff,
		HostStarCategory:     p.HostStarCategory,
		HostStarSpectralType: p.HostStarSpectralType,
		HostStarLabel:        p.HostStarLabel,
		HostStarColorHex:     p.HostStarColorHex,
		ZoneIdx:              zIdx,
	}
}

func convertStarGenToSector(res *stargenengine.StarSystemResult) *sector.StarSystemResult {
	if res == nil {
		return nil
	}
	stars := make([]sector.StarNode, len(res.Hierarchy.Stars))
	for i, s := range res.Hierarchy.Stars {
		stars[i] = convertStarNode(s)
	}
	splits := make([]sector.BinarySplit, len(res.Hierarchy.Splits))
	for i, sp := range res.Hierarchy.Splits {
		splits[i] = sector.BinarySplit{
			Pair:   sp.Pair,
			AAU:    sp.AAU,
			E:      sp.E,
			Regime: sp.Regime,
			SMaxA:  sp.SMaxA,
			SMaxB:  sp.SMaxB,
			PMin:   sp.PMin,
		}
	}
	zoneInputs := make([]sector.ZoneInput, len(res.Hierarchy.Zones))
	for i, zi := range res.Hierarchy.Zones {
		var teff float64
		if zi.StarTeff != nil {
			teff = float64(*zi.StarTeff)
		}
		var rem *string
		if zi.RemnantType != nil {
			v := *zi.RemnantType
			rem = &v
		}
		hasNS := zi.SystemHasNeutronStar != nil && *zi.SystemHasNeutronStar
		hasWD := zi.SystemHasWhiteDwarf != nil && *zi.SystemHasWhiteDwarf
		zoneInputs[i] = sector.ZoneInput{
			Title:               zi.Title,
			Mass:                zi.Mass,
			Lum:                 zi.Lum,
			Age:                 zi.Age,
			Feh:                 zi.FeH,
			AIn:                 zi.AIn,
			AOut:                zi.AOut,
			StarTeff:            teff,
			StarCategory:        zi.StarCategory,
			StarSpectralType:    zi.StarSpectralType,
			StarLabel:           zi.StarLabel,
			StarColorHex:        zi.StarColorHex,
			RemnantType:         rem,
			SystemHasNeutron:    hasNS,
			SystemHasWhiteDwarf: hasWD,
		}
	}
	zones := make([]sector.PlanetaryZone, len(res.Zones))
	for i, z := range res.Zones {
		bodies := make([]sector.ZoneBody, len(z.Bodies))
		for j, b := range z.Bodies {
			bodies[j] = convertBodyOrBelt(b)
		}
		var teff float64
		if z.StarTeff != nil {
			teff = float64(*z.StarTeff)
		}
		var rem *string
		if z.RemnantType != nil {
			v := *z.RemnantType
			rem = &v
		}
		zones[i] = sector.PlanetaryZone{
			Title:            z.Title,
			Mass:             z.Mass,
			Lum:              z.Lum,
			AIn:              z.AIn,
			AOut:             z.AOut,
			ASnow:            z.ASnow,
			Archetype:        z.Archetype,
			Probs:            sector.ZoneProbs{A: z.Probs.A, B: z.Probs.B, C: z.Probs.C, D: z.Probs.D},
			DiskMassEarth:    z.DiskMassEarth,
			Bodies:           bodies,
			StarTeff:         teff,
			StarCategory:     z.StarCategory,
			StarSpectralType: z.StarSpectralType,
			StarLabel:        z.StarLabel,
			StarColorHex:     z.StarColorHex,
			RemnantType:      rem,
		}
	}
	var pn *sector.PlanetaryNebulaData
	if res.PlanetaryNebula != nil {
		n := res.PlanetaryNebula
		pn = &sector.PlanetaryNebulaData{
			Name:             n.Name,
			Kind:             n.Kind,
			Morphology:       n.Morphology,
			HostStarLabel:    n.HostStarLabel,
			HostRemnantClass: n.HostRemnantClass,
			InnerColorHex:    n.InnerColorHex,
			OuterColorHex:    n.OuterColorHex,
			AccentColorHex:   n.AccentColorHex,
			RadiusLy:         n.RadiusLy,
			ExpansionKmS:     n.ExpansionKmS,
			AgeKyr:           n.AgeKyr,
			TiltX:            n.TiltX,
			TiltZ:            n.TiltZ,
			Seed:             n.Seed,
		}
	}
	return &sector.StarSystemResult{
		Roll: res.Roll,
		Step1: sector.StarGenParams{
			SysMass:       res.Step1.SysMass,
			Age:           res.Step1.Age,
			Feh:           res.Step1.FeH,
			ForcedMult:    res.Step1.ForcedMult,
			Seed:          res.Step1.Seed,
			ID:            res.Step1.ID,
			Name:          res.Step1.Name,
			SectorSeed:    res.Step1.SectorSeed,
			SectorColumns: res.Step1.SectorColumns,
			SectorRows:    res.Step1.SectorRows,
			EmpireID:      res.Step1.EmpireID,
		},
		Hierarchy: sector.HierarchyResult{
			ArchName: res.Hierarchy.ArchName,
			Stars:    stars,
			Splits:   splits,
			Zones:    zoneInputs,
		},
		Zones:           zones,
		SeedUsed:        res.SeedUsed,
		PlanetaryNebula: pn,
	}
}
