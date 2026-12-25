package surface_model

import "math"

// ObliquityClimateProfile mirrors obliquityClimate.ts 1:1.
type ObliquityClimateProfile struct {
	RawTiltDeg            float64
	EffectiveObliquityDeg float64
	TropicLatDeg          float64
	PolarCircleLatDeg     float64
	IsInvertedInsolation  bool
	InversionBlend        float64
	ClimateRegime         string
	InsolationByDeg       [91]float32
	SeasonalSwingByDeg    [91]float32
	MinInsol              float64
	MaxInsol              float64
}

func smoothstep(edge0, edge1, x float64) float64 {
	t := clampF((x-edge0)/math.Max(1e-6, edge1-edge0), 0, 1)
	return t * t * (3.0 - 2.0*t)
}

// FoldEffectiveObliquityDeg folds any axial tilt [0..360] (including retrograde > 90°)
// into climatic obliquity [0..90] using IEEE-754 modulo semantics matching JS.
func FoldEffectiveObliquityDeg(rawTiltDeg float64) float64 {
	raw := rawTiltDeg
	if math.IsNaN(raw) || math.IsInf(raw, 0) {
		raw = 0
	}
	norm := math.Mod(math.Mod(raw, 360.0)+360.0, 360.0)
	folded := norm
	if norm > 180.0 {
		folded = 360.0 - norm
	}
	if folded > 90.0 {
		return 180.0 - folded
	}
	return folded
}

// ComputeObliquityClimateProfile computes annual-mean insolation S(phi, eps) via 16-point
// midpoint quadrature over solar longitude lambda in (0, pi).
func ComputeObliquityClimateProfile(rawTiltDeg float64, isTidallyLocked bool) ObliquityClimateProfile {
	raw := rawTiltDeg
	if math.IsNaN(raw) || math.IsInf(raw, 0) {
		raw = 0
	}
	effectiveObliquityDeg := FoldEffectiveObliquityDeg(raw)
	epsRad := (effectiveObliquityDeg * math.Pi) / 180.0
	sinEps := math.Sin(epsRad)

	tropicLatDeg := effectiveObliquityDeg
	polarCircleLatDeg := 90.0 - effectiveObliquityDeg
	isInvertedInsolation := !isTidallyLocked && effectiveObliquityDeg >= 54.0
	inversionBlend := smoothstep(42.0, 66.0, effectiveObliquityDeg)

	var climateRegime string
	switch {
	case isTidallyLocked:
		climateRegime = "Tidally Locked Substellar Climate"
	case effectiveObliquityDeg < 8.0:
		climateRegime = "Zero-Season Steep-Gradient Climate"
	case effectiveObliquityDeg < 35.0:
		climateRegime = "Temperate Three-Cell Seasonal Climate"
	case effectiveObliquityDeg < 54.0:
		climateRegime = "High-Obliquity Extreme-Season Climate"
	default:
		climateRegime = "Inverted-Insolation Climate (Warm Poles / Cool Equator)"
	}

	const N = 16
	var sinDecls [N * 2]float64
	var cosDecls [N * 2]float64
	for i := 0; i < N; i++ {
		lambda := ((float64(i) + 0.5) / float64(N)) * math.Pi
		sd := sinEps * math.Sin(lambda)
		cd := math.Sqrt(math.Max(0, 1.0-sd*sd))
		sinDecls[i*2] = sd
		cosDecls[i*2] = cd
		sinDecls[i*2+1] = -sd
		cosDecls[i*2+1] = cd
	}

	var insolByDeg [91]float32
	var swingByDeg [91]float32
	minInsol := math.Inf(1)
	maxInsol := math.Inf(-1)
	invPi4 := 4.0 / math.Pi
	invSamples := 1.0 / float64(N*2)

	for latDeg := 0; latDeg <= 90; latDeg++ {
		phi := (float64(latDeg) * math.Pi) / 180.0
		sinPhi := math.Sin(phi)
		cosPhi := math.Cos(phi)
		sum := 0.0
		sMin := math.Inf(1)
		sMax := math.Inf(-1)

		for k := 0; k < N*2; k++ {
			sinD := sinDecls[k]
			cosD := cosDecls[k]
			denom := cosPhi * cosD
			var H0 float64
			if denom < 1e-9 {
				if sinPhi*sinD > 0 {
					H0 = math.Pi
				} else {
					H0 = 0
				}
			} else {
				cosH0 := clampF(-(sinPhi*sinD)/denom, -1, 1)
				H0 = math.Acos(cosH0)
			}
			sDay := invPi4 * (H0*sinPhi*sinD + denom*math.Sin(H0))
			sum += sDay
			if sDay < sMin {
				sMin = sDay
			}
			if sDay > sMax {
				sMax = sDay
			}
		}

		sMean := sum * invSamples
		insolByDeg[latDeg] = float32(sMean)
		swingByDeg[latDeg] = float32(math.Max(0, sMax-sMin))
		if sMean < minInsol {
			minInsol = sMean
		}
		if sMean > maxInsol {
			maxInsol = sMean
		}
	}

	return ObliquityClimateProfile{
		RawTiltDeg:            raw,
		EffectiveObliquityDeg: effectiveObliquityDeg,
		TropicLatDeg:          tropicLatDeg,
		PolarCircleLatDeg:     polarCircleLatDeg,
		IsInvertedInsolation:  isInvertedInsolation,
		InversionBlend:        inversionBlend,
		ClimateRegime:         climateRegime,
		InsolationByDeg:       insolByDeg,
		SeasonalSwingByDeg:    swingByDeg,
		MinInsol:              minInsol,
		MaxInsol:              maxInsol,
	}
}

// SampleObliquityInsolation linearly interpolates the precomputed annual-mean insolation LUT.
func SampleObliquityInsolation(profile ObliquityClimateProfile, absLatDeg float64) float64 {
	clamped := clampF(absLatDeg, 0, 90)
	lo := int(math.Floor(clamped))
	hi := lo + 1
	if hi > 90 {
		hi = 90
	}
	f := clamped - float64(lo)
	return float64(profile.InsolationByDeg[lo])*(1.0-f) + float64(profile.InsolationByDeg[hi])*f
}

// ComputeObliquityCirculationMoisture computes obliquity-coupled atmospheric circulation moisture anomaly.
func ComputeObliquityCirculationMoisture(effAbsLat, rotHours float64, profile ObliquityClimateProfile) float64 {
	tilt := profile.EffectiveObliquityDeg
	inv := profile.InversionBlend

	if rotHours < 16.0 {
		zonalBands := math.Cos(((effAbsLat*math.Pi)/180.0)*5.5) * (0.22 * (1.0 - 0.35*inv))
		polarShift := math.Exp(-math.Pow((effAbsLat-70.0)/16.0, 2))*0.16 -
			math.Exp(-math.Pow(effAbsLat/18.0, 2))*0.14
		return zonalBands + inv*polarShift
	}

	if rotHours > 96.0 {
		std := math.Exp(-math.Pow(effAbsLat/38.0, 2))*0.24 -
			math.Exp(-math.Pow((effAbsLat-72.0)/18.0, 2))*0.26
		invTerm := math.Exp(-math.Pow((effAbsLat-68.0)/20.0, 2))*0.26 -
			math.Exp(-math.Pow(effAbsLat/26.0, 2))*0.26
		return (1.0-inv)*std + inv*invTerm
	}

	itczWidth := 10.5 + tilt*0.22
	itczAmp := math.Max(0.14, 0.30-tilt*0.0022)
	hadleyCenter := 22.0 + tilt*0.28
	hadleyWidth := 9.5 + tilt*0.16
	hadleyAmp := math.Max(0.16, 0.38-tilt*0.003)
	ferrelCenter := math.Min(68.0, 49.0+tilt*0.22)
	ferrelWidth := 13.5 + tilt*0.06

	std := math.Exp(-math.Pow(effAbsLat/itczWidth, 2))*itczAmp -
		math.Exp(-math.Pow((effAbsLat-hadleyCenter)/hadleyWidth, 2))*hadleyAmp +
		math.Exp(-math.Pow((effAbsLat-ferrelCenter)/ferrelWidth, 2))*0.18

	invTerm := -math.Exp(-math.Pow(effAbsLat/22.0, 2))*0.28 +
		math.Exp(-math.Pow((effAbsLat-68.0)/18.0, 2))*0.26 +
		math.Exp(-math.Pow((effAbsLat-38.0)/14.0, 2))*0.08

	return (1.0-inv)*std + inv*invTerm
}

// ComputeObliquityCloudEnvelope computes the obliquity-coupled cloud-belt envelope.
func ComputeObliquityCloudEnvelope(effAbsLat, rotHours float64, profile ObliquityClimateProfile) float64 {
	tilt := profile.EffectiveObliquityDeg
	inv := profile.InversionBlend

	if rotHours > 96.0 {
		stdHood := 0.82 +
			0.22*math.Exp(-math.Pow(effAbsLat/28.0, 2)) +
			0.18*math.Exp(-math.Pow((effAbsLat-78.0)/14.0, 2))
		invHood := 0.82 +
			0.28*math.Exp(-math.Pow((effAbsLat-68.0)/20.0, 2)) -
			0.20*math.Exp(-math.Pow(effAbsLat/24.0, 2))
		return (1.0-inv)*stdHood + inv*invHood
	}

	itczWidth := 8.5 + tilt*0.18
	itczAmp := math.Max(0.14, 0.36-tilt*0.0025)
	clearCenter := 22.5 + tilt*0.28
	clearWidth := 9.0 + tilt*0.14
	clearAmp := math.Max(0.12, 0.28-tilt*0.002)
	ferrelCenter := math.Min(68.0, 49.0+tilt*0.22)
	ferrelWidth := 14.0 + tilt*0.06

	stdEnv := 0.76 +
		math.Exp(-math.Pow(effAbsLat/itczWidth, 2))*itczAmp -
		math.Exp(-math.Pow((effAbsLat-clearCenter)/clearWidth, 2))*clearAmp +
		math.Exp(-math.Pow((effAbsLat-ferrelCenter)/ferrelWidth, 2))*0.26

	invEnv := 0.76 -
		math.Exp(-math.Pow(effAbsLat/22.0, 2))*0.26 +
		math.Exp(-math.Pow((effAbsLat-68.0)/18.0, 2))*0.32 +
		math.Exp(-math.Pow((effAbsLat-38.0)/14.0, 2))*0.10

	return (1.0-inv)*stdEnv + inv*invEnv
}
