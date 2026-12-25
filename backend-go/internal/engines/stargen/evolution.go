package stargen

import (
	"fmt"
	"math"
)

// EmpiricalMSPoint defines a Zero-Age Main Sequence (ZAMS) anchor.
type EmpiricalMSPoint struct {
	Mass   float64
	Teff   float64
	Radius float64
	Lum    float64
}

// EmpiricalMSGrid matches EMPIRICAL_MS_GRID in evolution.ts.
var EmpiricalMSGrid = []EmpiricalMSPoint{
	{0.08, 2400, 0.115, 1.1e-4},
	{0.10, 2600, 0.130, 1.8e-4},
	{0.15, 2850, 0.175, 5.6e-4},
	{0.20, 3100, 0.220, 1.5e-3},
	{0.30, 3350, 0.305, 4.8e-3},
	{0.40, 3550, 0.385, 1.1e-2},
	{0.50, 3800, 0.480, 2.8e-2},
	{0.60, 4200, 0.590, 7.2e-2},
	{0.70, 4650, 0.690, 0.165},
	{0.80, 5050, 0.785, 0.34},
	{0.90, 5400, 0.880, 0.61},
	{1.00, 5778, 1.000, 1.00},
	{1.15, 6100, 1.160, 1.80},
	{1.25, 6400, 1.250, 2.50},
	{1.50, 7100, 1.450, 5.40},
	{2.00, 8800, 1.850, 18.0},
	{3.00, 12000, 2.450, 110.0},
	{5.00, 16500, 3.400, 750.0},
	{8.00, 22000, 4.500, 3800.0},
	{15.0, 30000, 6.800, 28000.0},
	{30.0, 39000, 10.50, 180000.0},
	{60.0, 45000, 15.50, 700000.0},
	{100.0, 50000, 21.00, 1800000.0},
}

// InterpolateMS interpolates ZAMS parameters via cubic Hermite smoothstep in log10(mass).
func InterpolateMS(m float64) (teff, radius, lum float64) {
	if m <= EmpiricalMSGrid[0].Mass {
		p := EmpiricalMSGrid[0]
		return p.Teff, p.Radius, p.Lum
	}
	last := EmpiricalMSGrid[len(EmpiricalMSGrid)-1]
	if m >= last.Mass {
		return last.Teff, last.Radius, last.Lum
	}
	for i := 0; i < len(EmpiricalMSGrid)-1; i++ {
		p1 := EmpiricalMSGrid[i]
		p2 := EmpiricalMSGrid[i+1]
		if m >= p1.Mass && m <= p2.Mass {
			logM1 := math.Log10(p1.Mass)
			logM2 := math.Log10(p2.Mass)
			t := (math.Log10(m) - logM1) / (logM2 - logM1)
			s := t * t * (3.0 - 2.0*t)
			teff = p1.Teff + (p2.Teff-p1.Teff)*s
			radius = p1.Radius + (p2.Radius-p1.Radius)*s
			lum = math.Pow(10, math.Log10(p1.Lum)+(math.Log10(p2.Lum)-math.Log10(p1.Lum))*s)
			return teff, radius, lum
		}
	}
	p := EmpiricalMSGrid[0]
	return p.Teff, p.Radius, p.Lum
}

// CalculateMSLifetimeGyr returns core hydrogen burning lifetime in Gigayears.
func CalculateMSLifetimeGyr(m float64) float64 {
	if m < 0.35 {
		return 12.0 * math.Pow(m, -2.75)
	}
	if m < 1.3 {
		w := (m - 0.35) / (1.3 - 0.35)
		return 12.0*math.Pow(m, -2.75)*(1-w) + 10.0*math.Pow(m, -2.5)*w
	}
	if m <= 8.0 {
		return 10.0 * math.Pow(m, -2.5)
	}
	return (35.0 * math.Pow(m/10.0, -1.35)) / 1000.0
}

func formatAgeGyrText(ageGyr float64) string {
	if ageGyr >= 1000 {
		return fmt.Sprintf("%.2f Tyr", ageGyr/1000.0)
	}
	return fmt.Sprintf("%.2f Gyr", ageGyr)
}

func formatWithCommas(n int) string {
	s := fmt.Sprintf("%d", n)
	if len(s) <= 3 {
		return s
	}
	neg := false
	if s[0] == '-' {
		neg = true
		s = s[1:]
	}
	rem := len(s) % 3
	var out []byte
	if neg {
		out = append(out, '-')
	}
	if rem > 0 {
		out = append(out, s[:rem]...)
		if len(s) > rem {
			out = append(out, ',')
		}
	}
	for i := rem; i < len(s); i += 3 {
		if i > rem {
			out = append(out, ',')
		}
		out = append(out, s[i:i+3]...)
	}
	return string(out)
}

// CalculateStellarEvolution computes the stellar evolutionary state for progenitor mass M0
// and progressPct in [0, 100].
func CalculateStellarEvolution(m0, progressPct float64) StellarEvolutionState {
	zamsTeff, _, zamsLum := InterpolateMS(m0)
	tMSGyr := CalculateMSLifetimeGyr(m0)

	var (
		phase             string
		ageGyr            float64
		ageText           string
		teff              = zamsTeff
		lum               = zamsLum
		currentMass       = m0
		isPulsating       bool
		isSupernova       bool
		isPlanetaryNebula bool
		nebulaRadiusAU    float64
		snShockRadiusAU   float64
		isRemnant         bool
		remnantType       *string
	)

	giantCapacity := 1.0 / (1.0 + math.Exp(-(m0-0.38)*16.0))

	if m0 >= 8.0 {
		tMSMyr := tMSGyr * 1000.0
		switch {
		case progressPct < 58.0:
			phase = "O/B Main Sequence"
			u := progressPct / 58.0
			ageGyr = (u * tMSMyr) / 1000.0
			ageText = fmt.Sprintf("%.2f Myr", u*tMSMyr)
			lum = zamsLum * (1.0 + 0.8*u)
			teff = zamsTeff * (1.0 - 0.12*u)
			currentMass = m0 * (1.0 - 0.15*u)
		case progressPct < 82.0:
			u := (progressPct - 58.0) / 24.0
			curMyr := tMSMyr + u*(tMSMyr*0.12)
			ageGyr = curMyr / 1000.0
			ageText = fmt.Sprintf("%.2f Myr", curMyr)
			lum = zamsLum * 2.2
			if u < 0.35 {
				phase = "Red Supergiant (RSG)"
				teff = 3450
			} else if u < 0.72 {
				loopProgress := (u - 0.35) / 0.37
				teff = 3450 + 4200*math.Sin(loopProgress*math.Pi)
				if teff >= 5000 && teff <= 6800 {
					phase = "Instability Strip (Cepheid Pulsator)"
					isPulsating = true
				} else {
					phase = "Blue Loop Supergiant"
				}
			} else {
				phase = "Wolf-Rayet Star (Stripped Core)"
				teff = 42000 + 30000*((u-0.72)/0.28)
			}
			currentMass = m0 * (0.85 - 0.4*u)
		case progressPct < 87.0:
			u := (progressPct - 82.0) / 5.0
			ageGyr = (tMSMyr * 1.12) / 1000.0
			ageText = fmt.Sprintf("+%d d (SN)", jsRoundInt(u*350))
			if m0 > 22 {
				phase = "Type Ib/c Core Collapse Supernova"
			} else {
				phase = "Type II Core Collapse Supernova"
			}
			isSupernova = true
			isRemnant = true
			isBH := m0 >= 22.0
			rt := "Neutron Star"
			if isBH {
				rt = "Black Hole"
				currentMass = 3.0 + (m0-22)*0.35
			} else {
				currentMass = 1.44
			}
			remnantType = &rt
			lum = 1e8*math.Pow(math.Sin(u*math.Pi), 0.5) + 1e4
			teff = 9500 - 4000*u
			snShockRadiusAU = u * 35.0
		default:
			u := (progressPct - 87.0) / 13.0
			ageGyr = (tMSMyr*1.12 + u*50.0) / 1000.0
			ageText = fmt.Sprintf("%.2f Gyr", ageGyr)
			isRemnant = true
			isBH := m0 >= 22.0
			rt := "Neutron Star"
			if isBH {
				rt = "Black Hole"
				currentMass = 3.0 + (m0-22)*0.35
				phase = "Stellar-Mass Black Hole"
				lum = 1e-6
				teff = 0
			} else {
				currentMass = 1.44
				phase = "Neutron Star / Pulsar"
				lum = 0.01 * math.Pow(1+u*4, -1.4)
				teff = 500000 * math.Pow(1+u*4, -0.3)
			}
			remnantType = &rt
			isPlanetaryNebula = true
			nebulaRadiusAU = 35.0 + u*45.0
		}
	} else {
		tPMSMyr := math.Max(10, 80*math.Pow(m0, -1.2))
		switch {
		case progressPct < 6.0:
			u := progressPct / 6.0
			ageGyr = (u * tPMSMyr) / 1000.0
			ageText = fmt.Sprintf("%.1f Myr", u*tPMSMyr)
			phase = "Protostellar Collapse (Hayashi Track)"
			lInit := zamsLum * (10.0 + 15.0*math.Pow(m0, 0.5))
			lum = lInit * math.Pow(zamsLum/lInit, u)
			teffInit := math.Min(zamsTeff, 3200)
			teff = teffInit + (zamsTeff-teffInit)*math.Pow(u, 1.5)
		case progressPct < 50.0:
			u := (progressPct - 6.0) / 44.0
			ageGyr = tPMSMyr/1000.0 + u*tMSGyr
			ageText = formatAgeGyrText(ageGyr)
			phase = "Main Sequence"
			lum = zamsLum * (1.0 + (0.85*giantCapacity+0.15)*math.Pow(u, 1.2))
			if giantCapacity < 0.2 {
				teff = zamsTeff + 400*(1-giantCapacity)*math.Pow(u, 1.5)
			} else {
				teff = zamsTeff * (1.0 - 0.08*u*giantCapacity)
			}
		case progressPct < 60.0:
			u := (progressPct - 50.0) / 10.0
			ageGyr = tMSGyr + u*(0.8*math.Pow(m0, -2.0))
			ageText = formatAgeGyrText(ageGyr)
			if giantCapacity > 0.3 {
				phase = "Subgiant Branch (SGB)"
				lSGB := zamsLum * (2.0 + 3.0*math.Pow(m0, 1.2))
				lum = zamsLum*1.85 + (lSGB-zamsLum*1.85)*u
				teff = zamsTeff*0.92 + (3900+(zamsTeff-3900)*0.2-zamsTeff*0.92)*u
			} else {
				phase = "Blue Dwarf Transition"
				lum = zamsLum * (1.15 + 0.35*u)
				teff = zamsTeff + 600*u
			}
		case progressPct < 70.0:
			u := (progressPct - 60.0) / 10.0
			ageGyr = tMSGyr + (0.8+u*0.6)*math.Pow(m0, -1.8)
			ageText = formatAgeGyrText(ageGyr)
			if giantCapacity > 0.3 {
				if u > 0.92 {
					phase = "RGB Tip (Helium Core Flash)"
				} else {
					phase = "Red Giant Branch (Shell H)"
				}
				lTip := 2800 * math.Pow(m0, 0.4) * giantCapacity
				lum = math.Max(zamsLum*4.0, zamsLum*4.0*math.Exp(u*math.Log(math.Max(10, lTip/(zamsLum*4.0)))))
				teff = 3900 - 900*math.Pow(u, 0.5)
				currentMass = m0 - 0.15*m0*u*giantCapacity
			} else {
				phase = "Blue Dwarf Phase"
				lum = zamsLum * 1.5
				teff = zamsTeff + 1200*u
			}
		case progressPct < 78.0:
			u := (progressPct - 70.0) / 8.0
			ageGyr = tMSGyr + (1.4+u*0.12)*math.Pow(m0, -1.5)
			ageText = formatAgeGyrText(ageGyr)
			if giantCapacity > 0.3 {
				phase = "Horizontal Branch / Red Clump"
				lum = (55*math.Pow(m0, 0.7) + 15*math.Sin(u*math.Pi)) * giantCapacity
				teff = 4700 + 400*math.Sin(u*math.Pi)
				currentMass = m0 - 0.2*m0*giantCapacity
			} else {
				phase = "Helium Dwarf Precursor"
				lum = zamsLum * 0.4 * (1 - 0.5*u)
				teff = zamsTeff + 1500
			}
		case progressPct < 85.0:
			u := (progressPct - 78.0) / 7.0
			ageGyr = tMSGyr + (1.52+u*0.025)*math.Pow(m0, -1.5)
			ageText = formatAgeGyrText(ageGyr)
			if giantCapacity > 0.3 {
				phase = "Asymptotic Giant (TP-AGB)"
				pulse := math.Max(0, math.Sin(u*math.Pi*6)) * 2500 * giantCapacity
				lum = 2200 + 3800*math.Pow(u, 0.8)*giantCapacity + pulse
				teff = 3100 - 200*u
				finalCoreMass := 0.5 + 0.12*math.Pow(m0, 0.6)
				currentMass = m0 - 0.2*m0 - (m0-0.2*m0-finalCoreMass)*u
			} else {
				phase = "Late Degenerate Contraction"
				lum = 0.05 * (1 - 0.5*u)
				teff = 4500
			}
		case progressPct < 89.0:
			u := (progressPct - 85.0) / 4.0
			ageGyr = tMSGyr + 1.55*math.Pow(m0, -1.5)
			if giantCapacity > 0.3 {
				ageText = "+" + formatWithCommas(jsRoundInt(u*25000)) + " yr Post-AGB"
				phase = "Post-AGB Core Unveiling (CSPN)"
				lum = 3600 * (1.0 - 0.5*u)
				teff = 3000 + (135000-3000)*math.Pow(u, 0.4)
				currentMass = 0.5 + 0.12*math.Pow(m0, 0.6)
				isPlanetaryNebula = true
				nebulaRadiusAU = u * 4.5
			} else {
				ageText = formatAgeGyrText(ageGyr)
				phase = "Helium White Dwarf"
				lum = 0.02 * (1 - 0.3*u)
				teff = 8500 * (1 - 0.2*u)
				currentMass = m0 * 0.95
			}
		default:
			u := (progressPct - 89.0) / 11.0
			coolingGyr := u * 8.0
			ageGyr = tMSGyr + 1.55*math.Pow(m0, -1.5) + coolingGyr
			ageText = formatAgeGyrText(ageGyr)
			phase = "Degenerate White Dwarf"
			isRemnant = true
			rt := "White Dwarf"
			remnantType = &rt
			if giantCapacity > 0.3 {
				currentMass = 0.5 + 0.12*math.Pow(m0, 0.6)
			} else {
				currentMass = m0 * 0.95
			}
			rWD := 0.0125 * math.Pow(currentMass/0.6, -1.0/3.0)
			gcMult := 0.4
			if giantCapacity > 0.3 {
				gcMult = 1.0
			}
			lum = 0.12 * math.Pow(1+coolingGyr*2.5, -1.3) * gcMult
			teff = math.Max(2200, TSun*math.Pow(lum/(rWD*rWD), 0.25))
		}
	}

	var radiusRsun, radiusKm float64
	if isRemnant {
		if remnantType != nil && *remnantType == "Black Hole" {
			radiusKm = 2.95 * currentMass
			radiusRsun = radiusKm / RSunKm
		} else if remnantType != nil && *remnantType == "Neutron Star" {
			radiusKm = 11.5
			radiusRsun = radiusKm / RSunKm
		} else {
			radiusRsun = 0.0125 * math.Pow(currentMass/0.6, -1.0/3.0)
			radiusKm = radiusRsun * RSunKm
		}
	} else {
		radiusRsun = math.Sqrt(math.Max(1e-6, lum)) / math.Pow(teff/TSun, 2)
		radiusKm = radiusRsun * RSunKm
	}
	radiusAU := radiusRsun * RSunAU

	mk := DeriveMorganKeenanClass(teff, math.Log10(math.Max(1e-6, lum)), radiusRsun, phase)

	var rInHZ, rOutHZ, snowLineAU float64
	if !isSupernova {
		rInHZ = math.Sqrt(math.Max(1e-6, lum) / SEffInner)
		rOutHZ = math.Sqrt(math.Max(1e-6, lum) / SEffOuter)
		snowLineAU = 2.7 * math.Sqrt(math.Max(1e-6, lum))
	}

	return StellarEvolutionState{
		Phase:             phase,
		SpectralMK:        mk.Full,
		SpectralDesc:      mk.Sub,
		AgeGyr:            ageGyr,
		AgeText:           ageText,
		L:                 lum,
		Teff:              teff,
		CurrentMass:       currentMass,
		RadiusRsun:        radiusRsun,
		RadiusAU:          radiusAU,
		RadiusKm:          radiusKm,
		RInHZ:             rInHZ,
		ROutHZ:            rOutHZ,
		SnowLineAU:        snowLineAU,
		IsPulsating:       isPulsating,
		IsSupernova:       isSupernova,
		IsPlanetaryNebula: isPlanetaryNebula,
		NebulaRadiusAU:    nebulaRadiusAU,
		SNShockRadiusAU:   snShockRadiusAU,
		IsRemnant:         isRemnant,
		RemnantType:       remnantType,
	}
}
