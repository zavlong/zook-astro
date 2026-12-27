package stargen

import (
	"math"
	"sort"
)

func partitionDiskAndMigrate(ctx *zoneContext, bodies []rawOrbitBody, h rngHelpers) []*midBody {
	n := len(bodies)
	natOut := 50.0 * math.Pow(ctx.formMass, 0.55)
	ctx.diskEarth = ctx.formMass * MSunEarth * h.rand(0.01, 0.02) * math.Min(1.0, math.Pow(ctx.formAOut/natOut, 0.75))

	wts := make([]float64, n)
	sumW := 0.0
	for wI := 0; wI < n; wI++ {
		bw := bodies[wI]
		var w float64
		if ctx.arch == "A" {
			cabMult := 1.0
			if bw.role == "caboose" {
				cabMult = h.rand(2.1, 3.5)
			}
			w = math.Pow(bw.a/ctx.aSnowForm, 0.18) * cabMult * h.rand(0.8, 1.22)
		} else if bw.role == "terrestrial" {
			w = 0.45 * math.Pow(bw.a/ctx.aSnowForm, 0.3) * h.rand(0.6, 1.45)
		} else {
			w = math.Pow(math.Min(bw.a/ctx.aSnowForm, 4.0), 0.4) * h.rand(0.65, 1.5)
		}
		wts[wI] = w
		sumW += w
	}

	mBodies := make([]*midBody, 0, n)
	for mI := 0; mI < n; mI++ {
		bd := bodies[mI]
		slotM := ctx.diskEarth * (wts[mI] / math.Max(1e-6, sumW))
		tDisk := (280.0 * math.Pow(ctx.formLum, 0.25)) / math.Sqrt(bd.a)
		fRockBase := 0.0005
		if tDisk <= 1050 {
			fRockBase = 0.0048
		} else if tDisk <= 1450 {
			fRockBase = 0.0022
		}
		fRock := fRockBase * ctx.mScale
		fIceBase := 0.0
		if bd.a >= ctx.aSnowForm {
			fIceBase += 0.006
		}
		if bd.a >= 3.2*ctx.aSnowForm {
			fIceBase += 0.0025
		}
		if bd.a >= 12.0*ctx.aSnowForm {
			fIceBase += 0.0015
		}
		fIce := fIceBase * ctx.mScale
		fSol := clamp(fRock+fIce, 1e-4, 0.12)
		mRock := math.Max(1e-4, slotM*fRock)
		mIce := slotM * fIce
		mCore := mRock + mIce
		mGasAvail := slotM * (1 - fSol)

		if bd.kind == "belt" {
			var dep float64
			if ctx.arch == "D" || bd.a > 2.5*ctx.aSnowForm || ctx.z.Age < 0.3 {
				dep = h.rand(0.01, 0.07)
			} else {
				dep = h.rand(0.0004, 0.003)
			}
			bw := bd.beltWidth
			if bw == 0 {
				bw = jsToFixed(0.25*bd.a, 4)
			}
			mBodies = append(mBodies, &midBody{
				kind: "belt", role: bd.role, a: bd.a, aBirth: bd.a, e: 0, beltWidth: bw,
				migrationHistory: "Debris Belt", rawSlotMassEarth: jsToFixed(slotM, 1),
				coreMassEarth: mCore, rockMassEarth: mRock, iceMassEarth: mIce,
				massEarth: jsToExponentialFloat(mCore*dep, 2), rockFrac: 1,
			})
			continue
		}

		sB := ctx.formLum / (bd.a * bd.a)
		mStr := 2.2 * math.Pow(sB, 0.22)
		hasOutP := false
		for hI := mI + 1; hI < n; hI++ {
			if bodies[hI].kind == "planet" {
				hasOutP = true
			}
		}

		mGas := 0.0
		if mCore >= h.rand(8.8, 11.5) && bd.role != "terrestrial" {
			starved := (ctx.arch == "A" && hasOutP) || (ctx.arch == "C" && hasOutP && h.random() < 0.5)
			var mult float64
			if starved {
				mult = h.rand(0.03, 0.15)
			} else if ctx.arch == "B" {
				mult = h.rand(0.35, 0.8)
			} else {
				mult = h.rand(0.18, 0.58)
			}
			mGas = mGasAvail * mult
		} else if mCore >= math.Max(1.65, mStr) && bd.role != "terrestrial" {
			mGas = math.Min(mGasAvail*0.15, mCore*0.032*math.Pow(mCore, 1.62)*h.rand(0.75, 1.25))
		}
		mTotP := math.Max(0.005, mCore+mGas)
		ev := 0.01
		if bd.e != nil && *bd.e != 0 {
			ev = *bd.e
		}
		mBodies = append(mBodies, &midBody{
			kind: "planet", role: bd.role, a: bd.a, aBirth: bd.a, e: ev,
			migrationHistory: "In-Situ Birth Orbit", rawSlotMassEarth: jsToFixed(slotM, 1),
			coreMassEarth: mCore, rockMassEarth: mRock, iceMassEarth: mIce,
			massEarth: mTotP, massJup: mTotP / MJupEarthStarGen,
			rockFrac: jsToFixed(mRock/mTotP, 4), iceFrac: jsToFixed(mIce/mTotP, 4), gasFrac: jsToFixed(mGas/mTotP, 4),
		})
	}

	pRot := h.rand(3.5, 7.0) / 365.25
	aCav := math.Max(ctx.formAIn, math.Pow(ctx.formMass*pRot*pRot, 0.333))

	switch ctx.arch {
	case "A":
		var plsA []*midBody
		for _, x := range mBodies {
			if x.kind == "planet" {
				plsA = append(plsA, x)
			}
		}
		if len(plsA) > 0 {
			aRes := math.Min(plsA[0].aBirth, aCav*h.rand(0.95, 1.75))
			for pI, pl := range plsA {
				if pI > 0 {
					if pl.massEarth >= 22 {
						aRes *= h.rand(1.42, 1.72)
					} else {
						aRes *= h.rand(1.25, 1.52)
					}
				}
				pl.a = jsToFixed(math.Min(pl.aBirth, aRes), 4)
				pl.e = jsToFixed(h.rand(0.002, 0.028), 4)
				if pl.aBirth >= ctx.aSnowForm && pl.a < ctx.aSnowForm {
					if pl.massEarth >= 18 {
						pl.migrationHistory = "Type I/II Convoy Caboose Giant (Kepler-90 h)"
					} else if pl.massEarth < 12 && h.random() < 0.68 {
						newIceFrac := jsToFixed(h.rand(0.0004, 0.009), 4)
						pl.iceMassEarth = pl.massEarth * newIceFrac
						pl.rockMassEarth = math.Max(1e-4, pl.coreMassEarth-pl.iceMassEarth)
						pl.iceFrac = newIceFrac
						pl.rockFrac = jsToFixed(1-pl.gasFrac-newIceFrac, 4)
						pl.migrationHistory = "Type I Convoy Across Snow Line (Desiccated Terrestrial)"
					} else {
						pl.migrationHistory = "Type I Convoy Across Snow Line (Water World)"
					}
				} else {
					pl.migrationHistory = "Type I Resonant Chain Convoy"
				}
			}
		}

	case "B":
		var gtsB []*midBody
		for _, x := range mBodies {
			if x.kind == "planet" && x.massEarth >= 28 {
				gtsB = append(gtsB, x)
			}
		}
		if len(gtsB) >= 1 && h.random() < 0.64 {
			hj := gtsB[0]
			rp := h.rand(math.Max(0.014, ctx.formAIn*0.8), 0.055)
			af := clamp(2*rp, ctx.formAIn*0.95, math.Max(0.06, 0.095*math.Sqrt(ctx.formLum)))
			tcB := 0.35 * math.Pow(hj.massJup, 0.6) * math.Pow(af/0.05, 6.5)
			if ctx.z.Age >= tcB {
				hj.a = jsToFixed(af, 4)
				hj.e = jsToFixed(h.rand(0.001, 0.022), 4)
				hj.migrationHistory = "High-e Tidally Circularized Hot Jupiter"
			} else {
				hj.e = jsToFixed(clamp((1-rp/hj.aBirth)*(1-(0.75*ctx.z.Age)/tcB), 0.2, 0.92), 4)
				hj.a = jsToFixed(af/(1-hj.e*hj.e), 4)
				hj.migrationHistory = "Eccentric Migrating Proto-Hot Jupiter"
			}
			var filtered []*midBody
			for _, x := range mBodies {
				if x == hj || x.a > hj.aBirth*1.35 {
					filtered = append(filtered, x)
					continue
				}
				if x.kind == "planet" && x.a < hj.a*0.58 {
					x.migrationHistory = "Inner Ultra-Short-Period Shepherd Companion"
					filtered = append(filtered, x)
					continue
				}
				if x.kind == "belt" && x.a < hj.a*0.55 {
					filtered = append(filtered, x)
				}
			}
			mBodies = filtered
		}

	case "C":
		var gtsC []*midBody
		for _, x := range mBodies {
			if x.kind == "planet" && x.a >= 0.95*ctx.aSnowForm && x.massEarth >= 16 {
				gtsC = append(gtsC, x)
			}
		}
		if len(gtsC) >= 1 {
			g1 := gtsC[0]
			var g2 *midBody
			if len(gtsC) >= 2 {
				g2 = gtsC[1]
			}
			brk := g2 != nil && g1.massEarth >= 110 && g2.massEarth/g1.massEarth >= 0.22 && g2.a/g1.a <= 2.15 && ctx.z.FeH < 0.15
			sweepProb := 0.34
			if ctx.isFGKStar {
				sweepProb = 0.30
			}
			if !brk && h.random() < sweepProb {
				isHotJupiterPark := h.random() < 0.46
				cCnt := 1
				if !isHotJupiterPark && len(gtsC) >= 3 && ctx.z.FeH >= 0.08 && h.random() < 0.55 {
					cCnt = h.randInt(2, 3)
				}
				mGs := gtsC[:cCnt]
				var tLead float64
				if isHotJupiterPark {
					tLead = clamp(aCav*h.rand(1.08, 2.3), ctx.formAIn*1.05, math.Max(0.055, 0.095*math.Sqrt(ctx.formLum)))
				} else if cCnt >= 2 {
					tLead = clamp(ctx.aSnowForm*h.rand(0.05, 0.18), aCav*2.2, 0.35*ctx.aSnowForm)
				} else {
					tLead = clamp(ctx.aSnowForm*h.rand(0.22, 0.62), aCav*2.2, 0.72*ctx.aSnowForm)
				}
				cRat := tLead / g1.a
				prA2 := tLead
				for gI, mg := range mGs {
					if gI == 0 {
						mg.a = jsToFixed(tLead, 4)
					} else {
						mg.a = jsToFixed(prA2*h.rand(2.05, 3.1), 4)
					}
					mg.e = jsToFixed(h.rand(0.003, 0.045), 4)
					if isHotJupiterPark {
						mg.migrationHistory = "Type II Magnetospheric Cavity Stall (Hot Jupiter)"
					} else if mg.a >= 0.28*ctx.aSnowForm && mg.a <= 0.78*ctx.aSnowForm {
						mg.migrationHistory = "Type II HZ Stall (55 Cnc f / HD 10180 g)"
					} else {
						mg.migrationHistory = "Type II Convoy Giant"
					}
					prA2 = mg.a
				}
				inMGs := func(x *midBody) bool {
					for _, mg := range mGs {
						if mg == x {
							return true
						}
					}
					return false
				}
				var filtered []*midBody
				lastBirth := mGs[len(mGs)-1].aBirth
				for _, x := range mBodies {
					if inMGs(x) || x.a > lastBirth*1.15 {
						filtered = append(filtered, x)
						continue
					}
					if x.kind == "belt" {
						if x.a > prA2*1.55 {
							filtered = append(filtered, x)
						}
						continue
					}
					x.a = jsToFixed(x.a*cRat*h.rand(0.55, 0.78), 4)
					x.e = jsToFixed(h.rand(0.004, 0.038), 4)
					x.migrationHistory = "Accordion-Compressed Inner World (55 Cnc e)"
					if x.a >= ctx.formAIn*0.9 && x.a <= tLead*0.68 {
						filtered = append(filtered, x)
					}
				}
				mBodies = filtered
			}
		}
	}

	sort.SliceStable(mBodies, func(i, j int) bool { return mBodies[i].a < mBodies[j].a })

	if ctx.isDirectWhiteDwarf {
		mBodies = applyWhiteDwarfPostAGB(ctx, mBodies, h)
	}
	return mBodies
}
