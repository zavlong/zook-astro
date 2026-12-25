package sector

import (
	"fmt"
	"math"
	"runtime"
	"strings"
	"sync"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

type sectorStarJob struct {
	idx      int
	pt       Point2D
	col      int
	row      int
	coord    string
	systemID string
	isGiant  bool
}

type sectorStarOutput struct {
	sys             SectorHexSystem
	spectralCat     SpectralCategory
	isMultiple      bool
	isHeavyMass     bool
	isGiant         bool
	isHabitable     bool
	sumR, sumG, sumB float64
	sumLum          float64
}

// formatBiosphereDisplay mirrors getBiosphereDisplay in SectorSystemInspector.tsx.
func formatBiosphereDisplay(sysResult *StarSystemResult) string {
	if sysResult == nil || len(sysResult.Zones) == 0 {
		return "<none>"
	}
	bioCount := 0
	hasWaterBio := false
	hasAmmoniaBio := false
	hasMultiBio := false
	hasTerrestrialBio := false

	checkBio := func(cls string, tempK float64, rockFrac, iceFrac float64, hydro *Hydrosphere) {
		if hydro == nil || hydro.Biosphere == nil {
			return
		}
		bio := strings.ToLower(*hydro.Biosphere)
		if bio == "" || bio == "none" || strings.Contains(bio, "barren") || strings.Contains(bio, "sterile") {
			return
		}
		bioCount++
		solv := strings.ToLower(hydro.Solvent)
		if strings.Contains(solv, "nh3") || strings.Contains(solv, "ammonia") || strings.Contains(bio, "ammonia") {
			hasAmmoniaBio = true
		} else {
			hasWaterBio = true
		}
		if strings.Contains(bio, "multicellular") {
			hasMultiBio = true
		}
		t := tempK
		rf := rockFrac
		ic := iceFrac
		if HasTerrestrialBiosphere(cls, hydro, &BodyProps{RockFrac: &rf, IceFrac: &ic, SurfaceTempK: &t}) {
			hasTerrestrialBio = true
		}
	}

	for _, zone := range sysResult.Zones {
		for _, body := range zone.Bodies {
			if body.Kind != "planet" {
				continue
			}
			checkBio(body.PlanetClass, body.SurfaceTempK, body.RockFrac, body.IceFrac, body.Hydrosphere)
			for _, moon := range body.Moons {
				checkBio(moon.MoonClass, moon.SurfaceTempK, moon.RockFrac, moon.IceFrac, moon.Hydrosphere)
			}
		}
	}

	if bioCount == 0 {
		return "<none>"
	}
	kindLabel := "water"
	if hasWaterBio && hasAmmoniaBio {
		kindLabel = "water & ammonia"
	} else if hasAmmoniaBio {
		kindLabel = "ammonia"
	}
	complexity := "unicellular"
	if hasMultiBio {
		complexity = "multicellular"
	}
	terrestrialNote := ""
	if hasTerrestrialBio {
		terrestrialNote = ", terrestrial"
	}
	return fmt.Sprintf("%d %s (%s%s)", bioCount, kindLabel, complexity, terrestrialNote)
}

func evaluateSectorStarJob(
	job sectorStarJob,
	config SectorHexConfig,
	starGen StarGenFunc,
	hexRadius, padding, usableW, usableH, parsecWidth, parsecHeight float64,
) sectorStarOutput {
	sysRng := prng.New(prng.SeedFromString(job.systemID))
	var mass, age float64
	isHeavyMass := false

	if job.isGiant {
		mass = RoundFixed(10.0+sysRng.Next()*40.0, 3)
		Lz := 1.15 * math.Pow(mass, 3.5)
		tMS := math.Max(0.005, 10.0*(mass/Lz)*math.Pow(mass, 1.35))
		lifeRoll := sysRng.Next()
		if lifeRoll < 0.60 {
			age = RoundFixed(sysRng.Next()*tMS*0.90, 4)
		} else if lifeRoll < 0.85 {
			age = RoundFixed(tMS*(1.01+sysRng.Next()*0.12), 4)
		} else {
			age = RoundFixed(tMS*(1.18+sysRng.Next()*0.50), 4)
		}
		isHeavyMass = true
	} else {
		mass = sampleSystemMass(sysRng, config.Density)
		if mass >= 3.0 {
			isHeavyMass = true
		}
		var rawAge float64
		if config.AgeDistribution == "uniform" && config.AgeRange > 0 {
			rawAge = config.MeanAge + (sysRng.Next()-0.5)*config.AgeRange
		} else {
			sigma := config.AgeSigma
			if sigma == 0 {
				if config.AgeRange > 0 {
					sigma = config.AgeRange / 2.2
				} else {
					sigma = 2.0
				}
			}
			if config.AgeRange > 0 && sysRng.Next() < 0.28 {
				rawAge = config.MeanAge + (sysRng.Next()-0.5)*config.AgeRange
			} else {
				rawAge = config.MeanAge + sysRng.NextGaussian(0, sigma)
			}
		}
		age = RoundFixed(Clamp(rawAge, 0.1, 12.8), 2)
	}

	ageDrift := -0.04 * (age - config.MeanAge)
	rawFeh := config.MetallicityMean + ageDrift + sysRng.NextGaussian(0, config.MetallicitySigma)
	metallicity := RoundFixed(Clamp(rawFeh, -1.8, 0.55), 2)
	name := generateStarName(job.col, job.row, sysRng)

	forcedMult := "auto"
	if config.Density > 1.0 {
		multRoll := sysRng.Next()
		multChance := math.Min(0.90, 0.38+(config.Density-1.0)*0.26)
		if multRoll < multChance {
			mPick := sysRng.Next()
			if mPick < 0.40 {
				forcedMult = "2"
			} else if mPick < 0.75 {
				forcedMult = "3"
			} else {
				forcedMult = "4"
			}
		}
	}

	sysResult := starGen(StarGenParams{
		SysMass:    mass,
		Age:        age,
		Feh:        metallicity,
		ID:         job.systemID,
		Name:       name,
		ForcedMult: forcedMult,
	})

	primaryStar := sysResult.Hierarchy.Stars[0]
	primaryCopy := primaryStar
	companionStars := make([]StarNode, len(sysResult.Hierarchy.Stars)-1)
	copy(companionStars, sysResult.Hierarchy.Stars[1:])
	nStars := len(sysResult.Hierarchy.Stars)

	isRemnant, spectralCat := classifyPrimarySpectral(primaryStar)
	planetCount, beltCount, candidateHabitable, habitableWorldCount, habitableTypes :=
		inspectSystemHabitability(sysResult, false)

	lumNum := primaryStar.LumNum
	const minBDR = 0.08
	rSolar := math.Max(minBDR, primaryStar.Radius)
	if isRemnant {
		rSolar = minBDR
	} else if primaryStar.Radius == 0 {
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
	parsecX := RoundFixed(((job.pt.X-padding)/usableW)*parsecWidth-parsecWidth/2, 1)
	parsecY := RoundFixed(((job.pt.Y-padding)/usableH)*parsecHeight-parsecHeight/2, 1)

	var remType *string
	if isRemnant {
		rt := primaryStar.SpectralType
		remType = &rt
	}

	maxZ := hexRadius * 0.091
	zVal := RoundFixed(Clamp(sysRng.NextGaussian(0, hexRadius*0.038), -maxZ, maxZ), 1)

	sys := SectorHexSystem{
		Age:                 age,
		Mass:                mass,
		Metallicity:         metallicity,
		ID:                  job.systemID,
		X:                   job.pt.X,
		Y:                   job.pt.Y,
		Z:                   &zVal,
		InfluenceRadius:     influenceRadius,
		ParsecX:             parsecX,
		ParsecY:             parsecY,
		Name:                name,
		Col:                 job.col,
		Row:                 job.row,
		Coord:               job.coord,
		PrimaryClass:        primaryStar.SpectralType,
		PrimaryMass:         primaryStar.Mass,
		PrimaryStar:         &primaryCopy,
		SpectralCat:         spectralCat,
		ColorHex:            primaryStar.ColorHex,
		GlowColor:           primaryStar.ColorHex,
		Teff:                primaryStar.Teff,
		LumLsun:             RoundFixed(lumNum, 3),
		IsRemnant:           isRemnant,
		RemnantType:         remType,
		NStars:              nStars,
		ArchName:            sysResult.Hierarchy.ArchName,
		CompanionStars:      companionStars,
		PlanetCount:         planetCount,
		BeltCount:           beltCount,
		CandidateHabitable:  candidateHabitable,
		HabitableWorldCount: habitableWorldCount,
		HabitableTypes:      habitableTypes,
		BiosphereDisplay:    formatBiosphereDisplay(sysResult),
		IsGiantSystem:       job.isGiant,
		PlanetaryNebula:     sysResult.PlanetaryNebula,
		SysResult:           sysResult,
	}
	sys.IsNonMs = IsNonMainSequenceSystem(sys)

	var sumR, sumG, sumB, sumLum float64
	for _, st := range sysResult.Hierarchy.Stars {
		lum := math.Max(1e-4, st.LumNum)
		hexCol := st.ColorHex
		if hexCol == "" {
			hexCol = "#ffffff"
		}
		rr, gg, bb := HexToRGB(hexCol)
		sumR += lum * float64(rr)
		sumG += lum * float64(gg)
		sumB += lum * float64(bb)
		sumLum += lum
	}

	return sectorStarOutput{
		sys:         sys,
		spectralCat: spectralCat,
		isMultiple:  nStars > 1,
		isHeavyMass: isHeavyMass,
		isGiant:     job.isGiant,
		isHabitable: candidateHabitable,
		sumR:        sumR,
		sumG:        sumG,
		sumB:        sumB,
		sumLum:      sumLum,
	}
}

func runSectorStarJobs(
	jobs []sectorStarJob,
	config SectorHexConfig,
	starGen StarGenFunc,
	hexRadius, padding, usableW, usableH, parsecWidth, parsecHeight float64,
	allowParallel bool,
) []sectorStarOutput {
	outputs := make([]sectorStarOutput, len(jobs))
	if !allowParallel || len(jobs) < 16 {
		for i, job := range jobs {
			outputs[i] = evaluateSectorStarJob(job, config, starGen, hexRadius, padding, usableW, usableH, parsecWidth, parsecHeight)
		}
		return outputs
	}

	workers := runtime.GOMAXPROCS(0)
	if workers < 2 {
		workers = 2
	}
	if workers > len(jobs) {
		workers = len(jobs)
	}
	ch := make(chan int, len(jobs))
	for i := range jobs {
		ch <- i
	}
	close(ch)

	var wg sync.WaitGroup
	wg.Add(workers)
	for w := 0; w < workers; w++ {
		go func() {
			defer wg.Done()
			for idx := range ch {
				outputs[idx] = evaluateSectorStarJob(jobs[idx], config, starGen, hexRadius, padding, usableW, usableH, parsecWidth, parsecHeight)
			}
		}()
	}
	wg.Wait()
	return outputs
}
