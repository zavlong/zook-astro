package stargen

import (
	"math"
	"strings"
)

// GenerateZoneSystem runs Steps 6A–6E for a single circumstellar or circumbinary zone.
func GenerateZoneSystem(z ZoneInput, rng *PRNG) PlanetaryZone {
	h := makeRngHelpers(rng)
	ctx := buildZoneContext(z, h)

	rawBodies := generateBirthOrbits(&ctx, h)
	mBodies := partitionDiskAndMigrate(&ctx, rawBodies, h)

	systemInvariantNodeDeg := jsToFixed(h.rand(0, 360), 1)
	finalBodies := make([]BodyOrBelt, 0, len(mBodies))

	for fI, b := range mBodies {
		if b.kind == "belt" {
			incDeg, omegaNodeDeg, _ := ComputeOrbitalInclination(
				"belt", b.role, b.a, 0.02, b.massEarth, systemInvariantNodeDeg, h,
			)
			bw := b.beltWidth
			if bw == 0 {
				bw = jsToFixed(0.25*b.a, 4)
			}
			belt := BeltBody{
				Kind:             "belt",
				Role:             b.role,
				A:                b.a,
				ABirth:           b.aBirth,
				BeltWidth:        bw,
				RawSlotMassEarth: b.rawSlotMassEarth,
				MassEarth:        b.massEarth,
				IncDeg:           incDeg,
				OmegaNodeDeg:     omegaNodeDeg,
			}
			finalBodies = append(finalBodies, BodyOrBelt{Kind: "belt", Belt: &belt})
			continue
		}

		sEff := z.Lum / (b.a * b.a * math.Sqrt(math.Max(0.01, 1-b.e*b.e)))
		mStr2 := 2.2 * math.Pow(sEff, 0.22)
		isChth := false
		if b.gasFrac > 0.02 && ((b.massEarth < 160 && sEff > 650) || (b.massEarth < 25 && b.coreMassEarth < mStr2)) {
			if b.massEarth >= 25 && sEff > 650 {
				isChth = true
			}
			b.massEarth = math.Max(0.01, b.coreMassEarth)
			b.gasFrac = 0
			b.rockFrac = jsToFixed(b.rockMassEarth/b.massEarth, 4)
			b.iceFrac = jsToFixed(b.iceMassEarth/b.massEarth, 4)
		}

		cIce := b.iceMassEarth / math.Max(1e-5, b.coreMassEarth)
		rCore := math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*(0.98*(1-cIce)+1.19*cIce))
		rE := rCore
		if b.gasFrac > 0.005 && b.massEarth < 95 {
			rE = rCore * (1 + 1.85*math.Pow(b.gasFrac, 0.55))
		} else if b.massEarth >= 95 {
			mJ := b.massEarth / MJupEarthStarGen
			infl := 0.0
			if sEff > 150 {
				infl = 0.12 * math.Pow(log10Safe(sEff/150), 1.3)
			}
			rE = RJupEarthStarGen * math.Pow(mJ, -0.04) *
				(1 + 0.14*math.Pow(math.Max(0.02, z.Age)/0.2, -0.3) + infl)
		}
		dens := (5.514 * b.massEarth) / math.Pow(rE, 3)
		grav := b.massEarth / (rE * rE)
		t0 := 278.5 * math.Pow(sEff, 0.25)
		tInt := 0.0
		if b.massEarth >= 25 {
			tInt = 105 * math.Pow(b.massEarth/MJupEarthStarGen, 0.55) * math.Pow(math.Max(0.02, z.Age)/4.5, -0.32)
		}

		alb := 0.3
		pClass := "Rocky World"
		var sud *string
		if b.gasFrac >= 0.015 || b.massEarth >= 15 {
			if b.massEarth >= 42 {
				tEst := math.Pow(math.Pow(t0*0.91, 4)+math.Pow(tInt, 4), 0.25)
				switch {
				case tEst < 150:
					s := "I"
					sud = &s
					pClass = "Class I Gas Giant"
					alb = h.rand(0.5, 0.57)
				case tEst < 350:
					s := "II"
					sud = &s
					pClass = "Class II Gas Giant"
					alb = h.rand(0.74, 0.81)
				case tEst < 900:
					s := "III"
					sud = &s
					if tEst >= 620 {
						pClass = "Class III Hot Jupiter"
					} else {
						pClass = "Class III Gas Giant"
					}
					alb = h.rand(0.08, 0.15)
				case tEst < 1400:
					s := "IV"
					sud = &s
					pClass = "Class IV Hot Jupiter"
					alb = h.rand(0.02, 0.06)
				default:
					s := "V"
					sud = &s
					pClass = "Class V Hot Jupiter"
					alb = h.rand(0.45, 0.55)
				}
			} else if b.iceFrac >= 0.2 || b.massEarth >= 10 {
				if t0 < 220 {
					alb = h.rand(0.3, 0.42)
					pClass = "Ice Giant"
				} else {
					alb = h.rand(0.15, 0.28)
					if t0 >= 650 {
						pClass = "Hot Neptune"
					} else {
						pClass = "Warm Neptune"
					}
				}
			} else {
				alb = h.rand(0.22, 0.38)
				pClass = "Gas Dwarf"
			}
		} else {
			if b.iceFrac >= 0.15 {
				alb = h.rand(0.35, 0.58)
			} else {
				alb = h.rand(0.12, 0.28)
			}
			if isChth {
				pClass = "Chthonian Stripped Giant Core"
			}
		}

		// Spin & Tidal Locking
		pDays := 365.25 * math.Sqrt(math.Pow(b.a, 3)/z.Mass)
		pHrs := pDays * 24
		gasMult := 1.0
		if b.gasFrac >= 0.1 {
			gasMult = 0.65
		}
		aLock := 0.45 * gasMult * math.Pow(z.Mass, 0.333) * math.Pow(math.Max(0.01, z.Age)/4.5, 0.167)
		rotH := 24.0
		spinSt := "Free Prograde Rotation"
		tilt := jsToFixed(h.rand(2, 38), 1)
		if b.a <= aLock {
			r32 := b.e >= 0.1
			if r32 {
				rotH = jsToFixed(0.667*pHrs, 1)
				spinSt = "3:2 Spin-Orbit Resonance"
			} else {
				rotH = jsToFixed(pHrs, 1)
				spinSt = "1:1 Tidally Locked"
			}
			tilt = jsToFixed(h.rand(0.1, 1.8), 1)
		} else if b.gasFrac >= 0.015 || b.massEarth >= 12 {
			rotH = jsToFixed(h.rand(8.5, 18), 1)
			spinSt = "Fast Nebular Spin"
		} else if h.random() < 0.1 {
			rotH = jsToFixed(h.rand(150, 3200), 0)
			spinSt = "Slow Retrograde (Impact)"
			tilt = jsToFixed(h.rand(92, 175), 1)
		} else {
			rotH = jsToFixed(math.Exp(h.rand(math.Log(8.5), math.Log(50))), 1)
		}

		magField := computePlanetaryMagneticField(magneticFieldParams{
			massEarth: b.massEarth, radiusEarth: rE, densityGcm3: dens,
			rockFrac: b.rockFrac, iceFrac: b.iceFrac, gasFrac: b.gasFrac,
			aAU: b.a, starLum: z.Lum, starMass: z.Mass, sysAgeGyr: z.Age, rotHours: rotH,
		}, h)

		teq := jsToFixed(t0*math.Pow(1-alb, 0.25), 1)
		tatm := jsToFixed(math.Pow(math.Pow(teq, 4)+math.Pow(tInt, 4), 0.25), 1)
		xuv := sEff * math.Pow(math.Max(0.05, z.Age)/4.5, -1.1) * math.Pow(z.Mass, -1.2)
		windStripPenalty := 1.0
		if magField.ShieldingEfficiencyPct < 50 {
			windStripPenalty = 1.0 + 0.35*(1-float64(magField.ShieldingEfficiencyPct)/100.0)*math.Min(2.5, 4.5/math.Max(0.2, z.Age))
		}
		muMin := jsToFixed(((0.028*teq*(1+1.6*math.Pow(math.Max(0.01, xuv), 0.25)))/math.Max(1e-4, b.massEarth/rE))*windStripPenalty, 1)

		st := planetAtmoState{
			rE: rE, dens: dens, grav: grav, sEff: sEff, t0: t0, tInt: tInt, albedo: alb, teq: teq, tatm: tatm, tsurf: tatm,
			ghK: 0, muMin: muMin, pBar: nil, pClass: pClass, atmoType: "",
			gases: make(map[string]float64), hydro: nil, isChth: isChth, spinSt: spinSt,
		}

		synthesizePlanetAtmosphereAndHydrosphere(&ctx, b, &st, magField, h)

		hasEnv := b.gasFrac >= 0.015 || b.massEarth >= 12
		reconcileSurfaceAndSafeguards(b, &st, hasEnv, h)

		st.pClass = ResolvePlanetClass(st.pClass, st.tsurf, st.hydro, b.massEarth, b.iceFrac, isChth, hasEnv, st.pBar, st.gases)
		isSupercritical := (st.hydro != nil && (st.hydro.Solvent == "Supercritical H2O" || strings.Contains(st.hydro.State, "Supercritical"))) ||
			strings.Contains(st.pClass, "Supercritical") || strings.Contains(st.pClass, "Steam") || strings.Contains(st.pClass, "Water Giant")
		st.atmoType = DeriveAtmosphereClassification(st.pBar, st.gases, hasEnv, isSupercritical)

		rings, ringSystem, roche, moons := generateRingsAndMoons(&ctx, b, fI, st.rE, st.dens, st.teq, t0, xuv, hasEnv, h)

		incDeg, omegaNodeDeg, argPeriDeg := ComputeOrbitalInclination(
			"planet", b.role, b.a, b.e, b.massEarth, systemInvariantNodeDeg, h,
		)

		planet := PlanetBody{
			Kind:                 "planet",
			Role:                 b.role,
			A:                    b.a,
			ABirth:               b.aBirth,
			E:                    b.e,
			IncDeg:               incDeg,
			OmegaNodeDeg:         omegaNodeDeg,
			ArgPeriDeg:           argPeriDeg,
			MigrationHistory:     b.migrationHistory,
			MassEarth:            jsToFixed(b.massEarth, 3),
			MassJup:              jsToFixed(b.massEarth/MJupEarthStarGen, 4),
			RadiusEarth:          jsToFixed(st.rE, 3),
			DensityGcm3:          jsToFixed(st.dens, 2),
			GravityG:             jsToFixed(st.grav, 2),
			RockFrac:             b.rockFrac,
			IceFrac:              b.iceFrac,
			GasFrac:              jsToFixed(b.gasFrac, 4),
			TEq:                  st.teq,
			TAtm:                 st.tatm,
			SurfaceTempK:         st.tsurf,
			GreenhouseK:          st.ghK,
			MuMin:                st.muMin,
			Albedo:               jsToFixed(st.albedo, 2),
			PressureBar:          st.pBar,
			SudarskyClass:        sud,
			PlanetClass:          st.pClass,
			AtmosphereType:       st.atmoType,
			Gases:                st.gases,
			Hydrosphere:          st.hydro,
			Rings:                rings,
			RingSystem:           ringSystem,
			RocheLimitRp:         jsToFixed(roche, 2),
			Moons:                moons,
			OrbitalPeriodDays:    jsToFixed(pDays, 2),
			RotationHours:        rotH,
			SpinState:            spinSt,
			AxialTiltDeg:         tilt,
			MagneticField:        magField,
			HostStarTeff:         z.StarTeff,
			HostStarCategory:     z.StarCategory,
			HostStarSpectralType: z.StarSpectralType,
			HostStarLabel:        z.StarLabel,
			HostStarColorHex:     z.StarColorHex,
		}
		finalBodies = append(finalBodies, BodyOrBelt{Kind: "planet", Planet: &planet})
	}

	return PlanetaryZone{
		Title:            z.Title,
		Mass:             z.Mass,
		Lum:              z.Lum,
		AIn:              z.AIn,
		AOut:             z.AOut,
		ASnow:            jsToFixed(ctx.aSnow, 3),
		Archetype:        ctx.arch,
		Probs:            ctx.probs,
		DiskMassEarth:    jsRound(ctx.diskEarth),
		Bodies:           finalBodies,
		StarTeff:         z.StarTeff,
		StarCategory:     z.StarCategory,
		StarSpectralType: z.StarSpectralType,
		StarLabel:        z.StarLabel,
		StarColorHex:     z.StarColorHex,
		RemnantType:      z.RemnantType,
	}
}
