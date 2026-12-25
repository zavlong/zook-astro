package stargen

import (
	"fmt"
	"math"
	"strings"
)

// Vec2AU represents a 2D/3D astronomical coordinate in AU.
type Vec2AU struct {
	X float64  `json:"x"`
	Y float64  `json:"y"`
	Z *float64 `json:"z,omitempty"`
}

// BinaryLink describes a visual/physical binary pair connection in 2D layout.
type BinaryLink struct {
	SplitIdx int         `json:"splitIdx"`
	Split    BinarySplit `json:"split"`
	Center   Vec2AU      `json:"center"`
	Pos1     Vec2AU      `json:"pos1"`
	Pos2     Vec2AU      `json:"pos2"`
	R1       float64     `json:"r1"`
	R2       float64     `json:"r2"`
}

// System2DLayout holds 2D AU coordinates for all stars, barycenters, and planetary zones.
type System2DLayout struct {
	StarPos     map[string]Vec2AU `json:"starPos"`
	BaryPos     map[string]Vec2AU `json:"baryPos"`
	BinaryLinks []BinaryLink      `json:"binaryLinks"`
	ZoneCenters []Vec2AU          `json:"zoneCenters"`
	MaxExtentAU float64           `json:"maxExtentAU"`
}

// Kepler3DPos is an evaluated 3D Keplerian position in AU.
type Kepler3DPos struct {
	WX float64 `json:"wx"`
	WY float64 `json:"wy"`
	WZ float64 `json:"wz"`
	R  float64 `json:"r"`
}

// KeplerAngularVelRadPerYr computes exact Kepler's 3rd Law angular velocity in rad/yr.
func KeplerAngularVelRadPerYr(aAU, totalMassSolar float64) float64 {
	a := math.Max(1e-4, aAU)
	m := math.Max(0.01, totalMassSolar)
	periodYr := math.Sqrt((a * a * a) / m)
	return (math.Pi * 2.0) / math.Max(1e-5, periodYr)
}

// GetZoneBodyAngularVelRadPerYr returns orbital angular velocity (rad/yr) for a planet or belt.
func GetZoneBodyAngularVelRadPerYr(kind string, a, orbitalPeriodDays, zoneMassSolar float64) float64 {
	if kind == "planet" && orbitalPeriodDays > 0 {
		return (math.Pi * 2.0 * DaysPerYear) / math.Max(0.01, orbitalPeriodDays)
	}
	if zoneMassSolar == 0 {
		zoneMassSolar = 1
	}
	return KeplerAngularVelRadPerYr(a, zoneMassSolar)
}

// GetMoonAngularVelRadPerYr returns orbital angular velocity (rad/yr) for a moon.
func GetMoonAngularVelRadPerYr(periodDays float64, moonIdx int) float64 {
	p := periodDays
	if p <= 0 {
		p = float64(10 + moonIdx*12)
	}
	return (math.Pi * 2.0 * DaysPerYear) / math.Max(0.05, p)
}

// SpeedToSlider maps [1, 1000] Earth days/sec -> [0, 1] log slider position.
func SpeedToSlider(daysPerSec float64) float64 {
	clamped := clamp(daysPerSec, MinOrrerySpeedDPS, MaxOrrerySpeedDPS)
	return math.Log10(clamped) / 3.0
}

// SliderToSpeed maps [0, 1] log slider position -> [1, 1000] Earth days/sec.
func SliderToSpeed(t float64) float64 {
	raw := math.Pow(10, clamp(t, 0, 1)*3.0)
	if raw < 10 {
		return math.Max(MinOrrerySpeedDPS, jsRound(raw*10)/10.0)
	}
	if raw < 100 {
		return jsRound(raw)
	}
	return math.Min(MaxOrrerySpeedDPS, jsRound(raw/5.0)*5.0)
}

// FormatSpeedDaysPerSec formats orrery speed in d/s.
func FormatSpeedDaysPerSec(daysPerSec float64) string {
	clamped := clamp(daysPerSec, MinOrrerySpeedDPS, MaxOrrerySpeedDPS)
	if clamped < 10 && math.Abs(clamped-jsRound(clamped)) > 0.05 {
		return fmt.Sprintf("%.1f d/s", clamped)
	}
	return fmt.Sprintf("%d d/s", jsRoundInt(clamped))
}

// EvalKepler3D evaluates 3D orbital coordinates from Keplerian orbital elements.
func EvalKepler3D(centerAU Vec2AU, a, e, incRad, omegaNode, argPeri, trueAnomaly float64) Kepler3DPos {
	eSafe := clamp(e, 0, 0.92)
	r := (a * (1 - eSafe*eSafe)) / (1 + eSafe*math.Cos(trueAnomaly))
	u := argPeri + trueAnomaly
	cosO, sinO := math.Cos(omegaNode), math.Sin(omegaNode)
	cosU, sinU := math.Cos(u), math.Sin(u)
	cosI, sinI := math.Cos(incRad), math.Sin(incRad)

	return Kepler3DPos{
		WX: centerAU.X + r*(cosO*cosU-sinO*sinU*cosI),
		WY: centerAU.Y + r*(sinO*cosU+cosO*sinU*cosI),
		WZ: r * (sinU * sinI),
		R:  r,
	}
}

// ComputeSystem2DLayout computes 2D AU coordinates for all stars, barycenters, and zones.
func ComputeSystem2DLayout(res StarSystemResult, timeYr float64) System2DLayout {
	stars := res.Hierarchy.Stars
	splits := res.Hierarchy.Splits
	starPos := make(map[string]Vec2AU, len(stars))
	baryPos := make(map[string]Vec2AU)
	binaryLinks := make([]BinaryLink, 0, len(splits))

	getStarMass := func(label string) float64 {
		for _, s := range stars {
			if s.Label == label {
				if s.Mass > 0 {
					return s.Mass
				}
				return 1.0
			}
		}
		return 1.0
	}

	if len(stars) == 1 {
		starPos["A"] = Vec2AU{X: 0, Y: 0}
	} else if len(stars) == 2 && len(splits) >= 1 {
		sp := splits[0]
		mA, mB := getStarMass("A"), getStarMass("B")
		mTot := math.Max(0.05, mA+mB)
		rA, rB := sp.AAU*(mB/mTot), sp.AAU*(mA/mTot)
		angle := -0.28 + timeYr*KeplerAngularVelRadPerYr(sp.AAU, mTot)
		baryPos["AB"] = Vec2AU{X: 0, Y: 0}
		starPos["A"] = Vec2AU{X: -rA * math.Cos(angle), Y: -rA * math.Sin(angle)}
		starPos["B"] = Vec2AU{X: rB * math.Cos(angle), Y: rB * math.Sin(angle)}
		binaryLinks = append(binaryLinks, BinaryLink{
			SplitIdx: 0, Split: sp, Center: baryPos["AB"],
			Pos1: starPos["A"], Pos2: starPos["B"], R1: rA, R2: rB,
		})
	} else if len(stars) == 3 && len(splits) >= 2 {
		outerSp, innerSp := splits[0], splits[1]
		mA, mB, mC := getStarMass("A"), getStarMass("B"), getStarMass("C")
		if outerSp.Pair == "AB + C" {
			mAB := mA + mB
			mTot := math.Max(0.05, mAB+mC)
			rAB, rC := outerSp.AAU*(mC/mTot), outerSp.AAU*(mAB/mTot)
			outerAngle := -0.18 + timeYr*KeplerAngularVelRadPerYr(outerSp.AAU, mTot)
			baryPos["AB + C"] = Vec2AU{X: 0, Y: 0}
			baryPos["AB"] = Vec2AU{X: -rAB * math.Cos(outerAngle), Y: -rAB * math.Sin(outerAngle)}
			starPos["C"] = Vec2AU{X: rC * math.Cos(outerAngle), Y: rC * math.Sin(outerAngle)}
			binaryLinks = append(binaryLinks, BinaryLink{
				SplitIdx: 0, Split: outerSp, Center: baryPos["AB + C"],
				Pos1: baryPos["AB"], Pos2: starPos["C"], R1: rAB, R2: rC,
			})

			rA := innerSp.AAU * (mB / math.Max(0.05, mAB))
			rB := innerSp.AAU * (mA / math.Max(0.05, mAB))
			innerAngle := 1.15 + timeYr*KeplerAngularVelRadPerYr(innerSp.AAU, mAB)
			starPos["A"] = Vec2AU{X: baryPos["AB"].X - rA*math.Cos(innerAngle), Y: baryPos["AB"].Y - rA*math.Sin(innerAngle)}
			starPos["B"] = Vec2AU{X: baryPos["AB"].X + rB*math.Cos(innerAngle), Y: baryPos["AB"].Y + rB*math.Sin(innerAngle)}
			binaryLinks = append(binaryLinks, BinaryLink{
				SplitIdx: 1, Split: innerSp, Center: baryPos["AB"],
				Pos1: starPos["A"], Pos2: starPos["B"], R1: rA, R2: rB,
			})
		} else {
			mBC := mB + mC
			mTot := math.Max(0.05, mA+mBC)
			rA, rBC := outerSp.AAU*(mBC/mTot), outerSp.AAU*(mA/mTot)
			outerAngle := -0.18 + timeYr*KeplerAngularVelRadPerYr(outerSp.AAU, mTot)
			baryPos["A + BC"] = Vec2AU{X: 0, Y: 0}
			starPos["A"] = Vec2AU{X: -rA * math.Cos(outerAngle), Y: -rA * math.Sin(outerAngle)}
			baryPos["BC"] = Vec2AU{X: rBC * math.Cos(outerAngle), Y: rBC * math.Sin(outerAngle)}
			binaryLinks = append(binaryLinks, BinaryLink{
				SplitIdx: 0, Split: outerSp, Center: baryPos["A + BC"],
				Pos1: starPos["A"], Pos2: baryPos["BC"], R1: rA, R2: rBC,
			})

			rB := innerSp.AAU * (mC / math.Max(0.05, mBC))
			rC := innerSp.AAU * (mB / math.Max(0.05, mBC))
			innerAngle := 1.15 + timeYr*KeplerAngularVelRadPerYr(innerSp.AAU, mBC)
			starPos["B"] = Vec2AU{X: baryPos["BC"].X - rB*math.Cos(innerAngle), Y: baryPos["BC"].Y - rB*math.Sin(innerAngle)}
			starPos["C"] = Vec2AU{X: baryPos["BC"].X + rC*math.Cos(innerAngle), Y: baryPos["BC"].Y + rC*math.Sin(innerAngle)}
			binaryLinks = append(binaryLinks, BinaryLink{
				SplitIdx: 1, Split: innerSp, Center: baryPos["BC"],
				Pos1: starPos["B"], Pos2: starPos["C"], R1: rB, R2: rC,
			})
		}
	} else if len(stars) >= 4 && len(splits) >= 3 {
		outerSp, spAB, spCD := splits[0], splits[1], splits[2]
		mA, mB, mC, mD := getStarMass("A"), getStarMass("B"), getStarMass("C"), getStarMass("D")
		mAB, mCD := mA+mB, mC+mD
		mTot := math.Max(0.05, mAB+mCD)

		rAB, rCD := outerSp.AAU*(mCD/mTot), outerSp.AAU*(mAB/mTot)
		outerAngle := -0.15 + timeYr*KeplerAngularVelRadPerYr(outerSp.AAU, mTot)
		baryPos["AB + CD"] = Vec2AU{X: 0, Y: 0}
		baryPos["AB"] = Vec2AU{X: -rAB * math.Cos(outerAngle), Y: -rAB * math.Sin(outerAngle)}
		baryPos["CD"] = Vec2AU{X: rCD * math.Cos(outerAngle), Y: rCD * math.Sin(outerAngle)}
		binaryLinks = append(binaryLinks, BinaryLink{
			SplitIdx: 0, Split: outerSp, Center: baryPos["AB + CD"],
			Pos1: baryPos["AB"], Pos2: baryPos["CD"], R1: rAB, R2: rCD,
		})

		rA := spAB.AAU * (mB / math.Max(0.05, mAB))
		rB := spAB.AAU * (mA / math.Max(0.05, mAB))
		angleAB := 1.1 + timeYr*KeplerAngularVelRadPerYr(spAB.AAU, mAB)
		starPos["A"] = Vec2AU{X: baryPos["AB"].X - rA*math.Cos(angleAB), Y: baryPos["AB"].Y - rA*math.Sin(angleAB)}
		starPos["B"] = Vec2AU{X: baryPos["AB"].X + rB*math.Cos(angleAB), Y: baryPos["AB"].Y + rB*math.Sin(angleAB)}
		binaryLinks = append(binaryLinks, BinaryLink{
			SplitIdx: 1, Split: spAB, Center: baryPos["AB"],
			Pos1: starPos["A"], Pos2: starPos["B"], R1: rA, R2: rB,
		})

		rC := spCD.AAU * (mD / math.Max(0.05, mCD))
		rD := spCD.AAU * (mC / math.Max(0.05, mCD))
		angleCD := -1.1 + timeYr*KeplerAngularVelRadPerYr(spCD.AAU, mCD)
		starPos["C"] = Vec2AU{X: baryPos["CD"].X - rC*math.Cos(angleCD), Y: baryPos["CD"].Y - rC*math.Sin(angleCD)}
		starPos["D"] = Vec2AU{X: baryPos["CD"].X + rD*math.Cos(angleCD), Y: baryPos["CD"].Y + rD*math.Sin(angleCD)}
		binaryLinks = append(binaryLinks, BinaryLink{
			SplitIdx: 2, Split: spCD, Center: baryPos["CD"],
			Pos1: starPos["C"], Pos2: starPos["D"], R1: rC, R2: rD,
		})
	}

	for idx, s := range stars {
		if _, ok := starPos[s.Label]; !ok {
			starPos[s.Label] = Vec2AU{X: float64(idx * 10), Y: 0}
		}
	}

	zoneCenters := make([]Vec2AU, len(res.Zones))
	for i, z := range res.Zones {
		if strings.HasPrefix(z.Title, "Star ") && len(z.Title) >= 6 {
			lbl := z.Title[5:6]
			if p, ok := starPos[lbl]; ok {
				zoneCenters[i] = p
			}
		} else if strings.HasPrefix(z.Title, "Circumbinary ") {
			pairName := strings.TrimSpace(strings.ReplaceAll(strings.TrimPrefix(z.Title, "Circumbinary "), " (P-Type)", ""))
			if p, ok := baryPos[pairName]; ok {
				zoneCenters[i] = p
			}
		}
	}

	maxExtentAU := 2.0
	for _, p := range starPos {
		maxExtentAU = math.Max(maxExtentAU, math.Hypot(p.X, p.Y)*1.25)
	}
	for idx, z := range res.Zones {
		c := zoneCenters[idx]
		distCenter := math.Hypot(c.X, c.Y)
		furthest := z.AIn * 2.0
		for _, b := range z.Bodies {
			if b.Kind == "planet" && b.Planet != nil {
				furthest = math.Max(furthest, b.Planet.A*(1+b.Planet.E))
			} else if b.Kind == "belt" && b.Belt != nil {
				furthest = math.Max(furthest, b.Belt.A+b.Belt.BeltWidth)
			}
		}
		maxExtentAU = math.Max(maxExtentAU, distCenter+furthest*1.18)
	}

	return System2DLayout{
		StarPos:     starPos,
		BaryPos:     baryPos,
		BinaryLinks: binaryLinks,
		ZoneCenters: zoneCenters,
		MaxExtentAU: maxExtentAU,
	}
}
