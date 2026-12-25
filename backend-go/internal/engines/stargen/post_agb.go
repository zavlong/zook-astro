package stargen

import (
	"math"
	"sort"
)

func applyWhiteDwarfPostAGB(ctx *zoneContext, mBodies []*midBody, h rngHelpers) []*midBody {
	aEngulf := clamp(1.45+0.55*(ctx.wdProgenitorMass-1.0), 1.35, 3.6)
	expFactor := clamp(ctx.wdProgenitorMass/math.Max(0.4, ctx.z.Mass), 1.25, 5.5)

	var survivors []*midBody
	for _, b := range mBodies {
		if b.a <= aEngulf {
			if b.kind == "planet" && b.massEarth >= 120 && b.a > aEngulf*0.75 && h.random() < 0.1 {
				coreM := math.Max(1.5, b.coreMassEarth)
				cp := *b
				cp.role = "terrestrial"
				cp.massEarth = coreM
				cp.massJup = coreM / MJupEarthStarGen
				cp.rockMassEarth = coreM
				cp.iceMassEarth = 0
				cp.rockFrac = 1
				cp.iceFrac = 0
				cp.gasFrac = 0
				cp.a = jsToFixed(clamp(h.rand(0.03, 0.12), ctx.z.AIn, math.Min(0.25, ctx.z.AOut*0.6)), 4)
				cp.e = jsToFixed(h.rand(0.002, 0.03), 4)
				cp.migrationHistory = "Post-AGB Common-Envelope Stripped Core"
				survivors = append(survivors, &cp)
			}
			continue
		}

		aPost := jsToFixed(b.a*expFactor, 4)
		if aPost > ctx.z.AOut*0.96 {
			continue
		}
		if b.kind == "planet" {
			if h.random() < 0.42 {
				continue
			}
			cp := *b
			cp.a = aPost
			cp.e = jsToFixed(math.Min(0.55, b.e+h.rand(0.02, 0.14)), 4)
			cp.migrationHistory = "Post-AGB Adiabatically Expanded Survivor"
			survivors = append(survivors, &cp)
		} else {
			bw := b.beltWidth
			if bw == 0 {
				bw = 0.25 * b.a
			}
			cp := *b
			cp.a = aPost
			cp.beltWidth = jsToFixed(bw*expFactor, 4)
			cp.migrationHistory = "Post-AGB Expanded Debris Belt"
			survivors = append(survivors, &cp)
		}
	}

	var survPlanets, survBelts []*midBody
	for _, s := range survivors {
		if s.kind == "planet" {
			survPlanets = append(survPlanets, s)
		} else {
			survBelts = append(survBelts, s)
		}
	}
	if len(survPlanets) > 3 {
		sort.SliceStable(survPlanets, func(i, j int) bool { return survPlanets[i].massEarth > survPlanets[j].massEarth })
		survPlanets = survPlanets[:3]
	}
	if len(survBelts) > 2 {
		survBelts = survBelts[:2]
	}
	mBodies = append(survPlanets, survBelts...)

	hasClosePlanet := false
	for _, b := range mBodies {
		if b.kind == "planet" && b.a < 0.5 {
			hasClosePlanet = true
			break
		}
	}
	if !hasClosePlanet && ctx.z.AOut >= 1.2 && h.random() < 0.09 {
		for _, b := range mBodies {
			if b.kind == "planet" && b.massEarth >= 15 {
				b.a = jsToFixed(clamp(h.rand(0.02, 0.09), ctx.z.AIn*1.1, math.Min(0.15, ctx.z.AOut*0.4)), 4)
				b.e = jsToFixed(h.rand(0.002, 0.04), 4)
				b.migrationHistory = "Post-AGB Tidally Circularized Scattered Giant"
				break
			}
		}
	}

	hasInnerBelt := false
	for _, b := range mBodies {
		if b.kind == "belt" && b.a < 1.0 {
			hasInnerBelt = true
			break
		}
	}
	if !hasInnerBelt && ctx.z.AOut >= 0.35 && h.random() < 0.35 {
		aRing := jsToFixed(clamp(h.rand(0.04, 0.22), ctx.z.AIn*1.2, math.Min(0.4, ctx.z.AOut*0.5)), 4)
		mBodies = append(mBodies, &midBody{
			kind: "belt", role: "Tidal Debris Ring (Disrupted Planetesimals)",
			a: aRing, aBirth: aRing, e: 0, beltWidth: jsToFixed(0.25*aRing, 4),
			migrationHistory: "Post-AGB Disrupted Planetesimal Ring",
			rawSlotMassEarth: 0.1, coreMassEarth: 0.001, rockMassEarth: 0.001,
			massEarth: 0.0001, rockFrac: 1,
		})
	}

	sort.SliceStable(mBodies, func(i, j int) bool { return mBodies[i].a < mBodies[j].a })
	return mBodies
}
