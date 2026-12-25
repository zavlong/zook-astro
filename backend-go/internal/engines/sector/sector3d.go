package sector

import (
	"fmt"
	"math"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// Coordinates3D mirrors Coordinates3D in morphology.ts.
type Coordinates3D struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

// PlanetArchetype mirrors PlanetArchetype in types/astrophysics.ts.
type PlanetArchetype struct {
	ID             int                `json:"id"`
	Name           string             `json:"name"`
	A0             float64            `json:"a0"`
	CurrentA       float64            `json:"currentA"`
	Ecc            float64            `json:"ecc"`
	IncDeg         float64            `json:"incDeg"`
	MassEarth      float64            `json:"massEarth"`
	RadiusEarth    float64            `json:"radiusEarth"`
	Albedo         float64            `json:"albedo"`
	Greenhouse     float64            `json:"greenhouse"`
	Type           string             `json:"type"`
	Atmosphere     string             `json:"atmosphere"`
	Color          string             `json:"color"`
	Angle          float64            `json:"angle"`
	IsEngulfed     bool               `json:"isEngulfed"`
	Status         string             `json:"status"`
	ABirth         float64            `json:"a_birth,omitempty"`
	DensityGcm3    float64            `json:"densityGcm3,omitempty"`
	RockFrac       float64            `json:"rockFrac,omitempty"`
	IceFrac        float64            `json:"iceFrac,omitempty"`
	GasFrac        float64            `json:"gasFrac,omitempty"`
	TEq            float64            `json:"T_eq,omitempty"`
	TAtm           float64            `json:"T_atm,omitempty"`
	SurfaceTempK   float64            `json:"surfaceTempK,omitempty"`
	PressureBar    *float64           `json:"pressureBar,omitempty"`
	AtmosphereType string             `json:"atmosphereType,omitempty"`
	Gases          map[string]float64 `json:"gases,omitempty"`
	Hydrosphere    *Hydrosphere       `json:"hydrosphere,omitempty"`
	Moons          []Moon             `json:"moons,omitempty"`
	RotationHours  float64            `json:"rotationHours,omitempty"`
	SpinState      string             `json:"spinState,omitempty"`
	AxialTiltDeg   float64            `json:"axialTiltDeg,omitempty"`
}

// PlanetPhysicsComputed mirrors PlanetPhysicsComputed in types/astrophysics.ts.
type PlanetPhysicsComputed struct {
	CurrentA        float64 `json:"currentA"`
	PeriodDays      float64 `json:"periodDays"`
	PeriodYrs       float64 `json:"periodYrs"`
	FluxWm2         float64 `json:"fluxWm2"`
	FluxRatio       float64 `json:"fluxRatio"`
	Teq             float64 `json:"teq"`
	Tsurf           float64 `json:"tsurf"`
	TsurfC          int     `json:"tsurfC"`
	GravityG        string  `json:"gravityG"`
	IsTidallyLocked bool    `json:"isTidallyLocked"`
	Status          string  `json:"status"`
	IsEngulfed      bool    `json:"isEngulfed"`
}

// SectorConfiguration mirrors SectorConfiguration in types/astrophysics.ts.
type SectorConfiguration struct {
	StarCount      int              `json:"starCount"`
	Morphology     SectorMorphology `json:"morphology"`
	MeanAgeGyr     float64          `json:"meanAgeGyr"`
	AgeSigmaGyr    float64          `json:"ageSigmaGyr"`
	MetallicityDex float64          `json:"metallicityDex"`
	RadiusLy       float64          `json:"radiusLy"`
	Seed           int64            `json:"seed"`
}

// StarSystem3D mirrors StarSystem in types/astrophysics.ts (SectorView3D output).
type StarSystem3D struct {
	ID             int                   `json:"id"`
	Name           string                `json:"name"`
	X              float64               `json:"x"`
	Y              float64               `json:"y"`
	Z              float64               `json:"z"`
	ProgenitorMass float64               `json:"progenitorMass"`
	StarAgeGyr     float64               `json:"starAgeGyr"`
	ProgressPct    float64               `json:"progressPct"`
	StarState      StellarEvolutionState `json:"starState"`
	ColorData      StarColorData         `json:"colorData"`
	Planets        []PlanetArchetype     `json:"planets"`
	HasHZPlanet    bool                  `json:"hasHZPlanet"`
	MetallicityDex float64               `json:"metallicityDex"`
	SystemArchName string                `json:"systemArchName"`
	ZoneArchetype  string                `json:"zoneArchetype"`
	DiskMassEarth  float64               `json:"diskMassEarth"`
	CompanionStars []StarNode            `json:"companionStars"`
	BinarySplits   []BinarySplit         `json:"binarySplits"`
}

// SampleIMF mirrors sampleIMF in imf.ts.
func SampleIMF(rng *prng.PRNG) float64 {
	p := rng.Next()
	if p < 0.68 {
		return 0.08 + math.Pow(rng.Next(), 1.7)*0.42
	}
	if p < 0.92 {
		return 0.50 + math.Pow(rng.Next(), 2.2)*0.90
	}
	if p < 0.985 {
		return 1.40 + math.Pow(rng.Next(), 2.5)*6.60
	}
	return 8.0 + math.Pow(rng.Next(), 3.0)*75.0
}

// SampleCoordinates mirrors sampleCoordinates in morphology.ts.
func SampleCoordinates(rng *prng.PRNG, morphology SectorMorphology, radiusLy float64) Coordinates3D {
	switch morphology {
	case MorphologyCore:
		u := rng.Next()
		r := radiusLy * 0.35 * math.Sqrt(u/(1-u+1e-4))
		cappedR := math.Min(radiusLy*1.2, r)
		theta := rng.Next() * math.Pi * 2
		phi := math.Acos(2*rng.Next() - 1)
		return Coordinates3D{
			X: cappedR * math.Sin(phi) * math.Cos(theta),
			Y: cappedR * math.Sin(phi) * math.Sin(theta),
			Z: cappedR * math.Cos(phi) * 0.8,
		}
	case MorphologyCluster:
		subCenters := [3]Coordinates3D{
			{X: -radiusLy * 0.35, Y: -radiusLy * 0.25, Z: -radiusLy * 0.1},
			{X: radiusLy * 0.3, Y: -radiusLy * 0.1, Z: radiusLy * 0.15},
			{X: 0, Y: radiusLy * 0.35, Z: 0},
		}
		center := subCenters[int(math.Floor(rng.Next()*3))]
		r := rng.NextGaussian(0, radiusLy*0.25)
		theta := rng.Next() * math.Pi * 2
		zOff := rng.NextGaussian(0, radiusLy*0.15)
		return Coordinates3D{
			X: center.X + math.Cos(theta)*r,
			Y: center.Y + math.Sin(theta)*r,
			Z: center.Z + zOff,
		}
	case MorphologyHalo:
		r := math.Pow(rng.Next(), 0.5) * radiusLy
		theta := rng.Next() * math.Pi * 2
		phi := math.Acos(2*rng.Next() - 1)
		return Coordinates3D{
			X: r * math.Sin(phi) * math.Cos(theta),
			Y: r * math.Sin(phi) * math.Sin(theta),
			Z: r * math.Cos(phi),
		}
	default:
		r := -math.Log(1-rng.Next()*0.92) * (radiusLy * 0.45)
		theta := rng.Next() * math.Pi * 2
		z := rng.NextGaussian(0, radiusLy*0.08)
		return Coordinates3D{
			X: math.Cos(theta) * r,
			Y: math.Sin(theta) * r,
			Z: z,
		}
	}
}

// ComputePlanetPhysics mirrors computePlanetPhysics in planets.ts.
func ComputePlanetPhysics(planet *PlanetArchetype, starState StellarEvolutionState, progenitorMass float64) PlanetPhysicsComputed {
	massRatio := progenitorMass / math.Max(0.08, starState.CurrentMass)
	currentA := planet.A0 * massRatio
	planet.CurrentA = currentA

	periodYrs := math.Sqrt(math.Pow(currentA, 3) / math.Max(0.08, starState.CurrentMass))
	periodDays := periodYrs * 365.25

	eccFactor := math.Sqrt(math.Max(0.01, 1-planet.Ecc*planet.Ecc))
	fluxRatio := starState.L / (currentA * currentA * eccFactor)
	fluxWm2 := SolarFluxEarth * fluxRatio

	teq := 0.0
	if starState.Teff > 0 {
		teq = 278.5 * math.Pow(fluxRatio, 0.25) * math.Pow(1-planet.Albedo, 0.25)
	}

	status := planet.Status
	isEngulfed := false
	tsurf := teq + planet.Greenhouse

	if starState.RadiusAU >= currentA {
		isEngulfed = true
		status = "Engulfed (Vaporized)"
	} else if starState.IsSupernova && starState.SnShockRadiusAU >= currentA {
		isEngulfed = true
		status = "Sterilized (Supernova Shock)"
	} else {
		isHabClass := strings.Contains(planet.Type, "Habitable") ||
			(currentA >= starState.RInHZ && currentA <= starState.ROutHZ &&
				planet.GasFrac < 0.05 && tsurf >= 250 && tsurf <= 345)
		if isHabClass && currentA >= starState.RInHZ*0.75 && currentA <= starState.ROutHZ*1.35 {
			status = "Candidate Habitable"
		} else if currentA < starState.RInHZ {
			if currentA < starState.RInHZ*0.4 || teq > 900 {
				status = "Scorched"
			} else {
				status = "Runaway Greenhouse"
			}
		} else if currentA <= starState.ROutHZ*1.6 {
			status = "Cold Desert"
		} else {
			status = "Deep Frozen"
		}
	}

	planet.IsEngulfed = isEngulfed
	planet.Status = status

	finalTsurf := tsurf
	if isEngulfed {
		finalTsurf = teq + 1500
	}
	tsurfC := int(JSRound(finalTsurf - 273.15))
	gravityG := fmt.Sprintf("%.2f", planet.MassEarth/math.Pow(planet.RadiusEarth, 2))

	isTidallyLocked := currentA < 0.22*math.Pow(starState.CurrentMass, 1.0/3.0)
	if planet.SpinState != "" {
		isTidallyLocked = strings.Contains(planet.SpinState, "Locked") || strings.Contains(planet.SpinState, "Resonance")
	}

	return PlanetPhysicsComputed{
		CurrentA:        currentA,
		PeriodDays:      periodDays,
		PeriodYrs:       periodYrs,
		FluxWm2:         fluxWm2,
		FluxRatio:       fluxRatio,
		Teq:             JSRound(teq),
		Tsurf:           JSRound(finalTsurf),
		TsurfC:          tsurfC,
		GravityG:        gravityG,
		IsTidallyLocked: isTidallyLocked,
		Status:          status,
		IsEngulfed:      isEngulfed,
	}
}

// ConvertZoneBodiesToPlanetArchetypes translates PlanetaryZone planet bodies into PlanetArchetype slices.
func ConvertZoneBodiesToPlanetArchetypes(zone PlanetaryZone, rng *prng.PRNG) []PlanetArchetype {
	var out []PlanetArchetype
	idx := 0
	for _, b := range zone.Bodies {
		if b.Kind != "planet" {
			continue
		}
		idx++
		out = append(out, PlanetArchetype{
			ID:             idx,
			Name:           fmt.Sprintf("Planet %d", idx),
			A0:             b.A,
			CurrentA:       b.A,
			Ecc:            b.E,
			IncDeg:         b.IncDeg,
			MassEarth:      b.MassEarth,
			RadiusEarth:    b.RadiusEarth,
			Albedo:         b.Albedo,
			Greenhouse:     b.GreenhouseK,
			Type:           b.PlanetClass,
			Atmosphere:     b.AtmosphereType,
			Color:          "#60a5fa",
			Angle:          rng.Next() * math.Pi * 2,
			IsEngulfed:     false,
			Status:         "Active",
			ABirth:         b.ABirth,
			DensityGcm3:    b.DensityGcm3,
			RockFrac:       b.RockFrac,
			IceFrac:        b.IceFrac,
			GasFrac:        b.GasFrac,
			TEq:            b.TEq,
			TAtm:           b.TAtm,
			SurfaceTempK:   b.SurfaceTempK,
			PressureBar:    b.PressureBar,
			AtmosphereType: b.AtmosphereType,
			Gases:          b.Gases,
			Hydrosphere:    b.Hydrosphere,
			Moons:          b.Moons,
			RotationHours:  b.RotationHours,
			SpinState:      b.SpinState,
			AxialTiltDeg:   b.AxialTiltDeg,
		})
	}
	return out
}

// GenerateSectorStars mirrors generateSectorStars in sector.ts using the registered StarGen.
func GenerateSectorStars(config SectorConfiguration) []StarSystem3D {
	return GenerateSectorStarsWithStarGen(config, GetDefaultStarGen())
}

// GenerateSectorStarsWithStarGen mirrors generateSectorStars in sector.ts with injectable StarGen.
func GenerateSectorStarsWithStarGen(config SectorConfiguration, starGen StarGenFunc) []StarSystem3D {
	if starGen == nil {
		starGen = GetDefaultStarGen()
	}
	rng := prng.New(config.Seed)
	stars := make([]StarSystem3D, 0, config.StarCount)

	for i := 0; i < config.StarCount; i++ {
		id := i + 1
		name := fmt.Sprintf("SEC-%04d", id)
		coords := SampleCoordinates(rng, config.Morphology, config.RadiusLy)
		progenitorMass := SampleIMF(rng)
		starAgeGyr := Clamp(rng.NextGaussian(config.MeanAgeGyr, config.AgeSigmaGyr), 0.02, 13.2)

		seedUsed := prng.SeedFromInt(rng.State())
		stargenRes := starGen(StarGenParams{
			SysMass:    RoundFixed(progenitorMass, 3),
			Age:        RoundFixed(starAgeGyr, 2),
			Feh:        RoundFixed(config.MetallicityDex, 2),
			ForcedMult: "auto",
			Seed:       &seedUsed,
			ID:         name,
			Name:       name,
		})

		primaryMass := progenitorMass
		if stargenRes != nil && len(stargenRes.Hierarchy.Stars) > 0 && stargenRes.Hierarchy.Stars[0].Mass > 0 {
			primaryMass = stargenRes.Hierarchy.Stars[0].Mass
		}
		primaryMass = math.Max(0.08, primaryMass)

		tMSGyr := CalculateMSLifetimeGyr(primaryMass)
		progressPct := (starAgeGyr / tMSGyr) * 50.0
		if progressPct > 100.0 {
			progressPct = 100.0
		}

		starState := CalculateStellarEvolution(primaryMass, progressPct)
		colorData := GetStarColorRGB(starState.Teff, starState.Phase)

		var planets []PlanetArchetype
		zoneArchetype := "A"
		diskMassEarth := 0.0
		if stargenRes != nil && len(stargenRes.Zones) > 0 {
			primaryZone := stargenRes.Zones[0]
			if primaryZone.Archetype != "" {
				zoneArchetype = primaryZone.Archetype
			}
			diskMassEarth = primaryZone.DiskMassEarth
			planets = ConvertZoneBodiesToPlanetArchetypes(primaryZone, rng)
		}
		if planets == nil {
			planets = []PlanetArchetype{}
		}

		hasHZPlanet := false
		for _, p := range planets {
			if (p.A0 >= starState.RInHZ && p.A0 <= starState.ROutHZ) || strings.Contains(p.Type, "Habitable") {
				hasHZPlanet = true
				break
			}
		}

		archName := "Single Star"
		companions := []StarNode{}
		splits := []BinarySplit{}
		if stargenRes != nil {
			if stargenRes.Hierarchy.ArchName != "" {
				archName = stargenRes.Hierarchy.ArchName
			}
			if len(stargenRes.Hierarchy.Stars) > 1 {
				companions = stargenRes.Hierarchy.Stars[1:]
			}
			if stargenRes.Hierarchy.Splits != nil {
				splits = stargenRes.Hierarchy.Splits
			}
		}

		stars = append(stars, StarSystem3D{
			ID:             id,
			Name:           name,
			X:              coords.X,
			Y:              coords.Y,
			Z:              coords.Z,
			ProgenitorMass: primaryMass,
			StarAgeGyr:     starAgeGyr,
			ProgressPct:    progressPct,
			StarState:      starState,
			ColorData:      colorData,
			Planets:        planets,
			HasHZPlanet:    hasHZPlanet,
			MetallicityDex: config.MetallicityDex,
			SystemArchName: archName,
			ZoneArchetype:  zoneArchetype,
			DiskMassEarth:  diskMassEarth,
			CompanionStars: companions,
			BinarySplits:   splits,
		})
	}
	return stars
}
