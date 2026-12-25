package galaxy

import (
	"fmt"
	"math"

	"github.com/zookastro/backend-go/internal/engines/prng"
	"github.com/zookastro/backend-go/internal/engines/sector"
)

var galaxyNebulaNames = []string{
	"Carina Starburst Complex",
	"Tarantula Ionization Nursery",
	"Orion H-II Emission Complex",
	"Rosette Molecular Cloud",
	"Eagle Star-Forming Nebula",
	"Lagoon Photo-Ionized Cloud",
	"Trifid Relativistic Gas Complex",
	"Omega Starburst Cloud",
	"Cygnus-OB Emission Cloud",
	"Vela Ionized Shroud",
	"Perseus Starburst Veil",
	"Centaurus Primordial Cloud",
}

// ComputeSectorConstituentColor mirrors computeSectorConstituentColor in galaxyGen.ts.
func ComputeSectorConstituentColor(
	secSeed int64,
	meanAge, ageRange float64,
	ageDistribution string,
	metallicityMean, density float64,
) string {
	if density < 0.025 {
		return GetSectorColorByAge(meanAge, density)
	}
	secRng := prng.New(secSeed)
	const nSamples = 14

	var sumR, sumG, sumB, totalWeight float64
	for i := 0; i < nSamples; i++ {
		u := secRng.Next()
		var mass float64
		overflow := math.Max(0, density-1.0)
		heavyStarChance := math.Min(0.82, 0.10+overflow*0.30)

		if overflow > 0 && secRng.Next() < heavyStarChance {
			mass = 3.8 + math.Pow(secRng.Next(), 1.2)*(18.0+overflow*22.0)
		} else {
			if u < 0.08 {
				mass = 0.08 + (u*0.04)/0.08
			} else if u < 0.58 {
				mass = 0.12 + math.Pow((u-0.08)/0.5, 1.4)*0.38
			} else if u < 0.88 {
				mass = 0.50 + math.Pow((u-0.58)/0.3, 1.2)*0.75
			} else if u < 0.97 {
				mass = 1.25 + math.Pow((u-0.88)/0.09, 1.3)*1.55
			} else {
				mass = 2.8 + math.Pow((u-0.97)/0.03, 2.0)*22.2
			}
			if overflow > 0 {
				mass *= 1.0 + overflow*1.45
			}
		}

		var starAge float64
		if ageDistribution == "uniform" {
			starAge = sector.Clamp(meanAge+(secRng.Next()-0.5)*ageRange, 0.08, 12.8)
		} else {
			sigma := math.Max(0.3, ageRange/2.2)
			if secRng.Next() < 0.28 {
				starAge = sector.Clamp(meanAge+(secRng.Next()-0.5)*ageRange, 0.08, 12.8)
			} else {
				starAge = sector.Clamp(meanAge+secRng.NextGaussian(0, sigma), 0.08, 12.8)
			}
		}

		feh := sector.Clamp(metallicityMean+secRng.NextGaussian(0, 0.12), -1.8, 0.5)

		lum := 1.0
		teff := 5778.0
		if mass < 0.075 {
			lum = 2e-5 * math.Pow(mass/0.05, 2.6)
			teff = 1800
		} else {
			var Lz, Rz float64
			if mass < 0.43 {
				Lz = 0.23 * math.Pow(mass, 2.3)
				Rz = math.Pow(mass, 0.85)
			} else if mass < 2.0 {
				Lz = 0.7 * math.Pow(mass, 4.0)
				Rz = 0.89 * math.Pow(mass, 0.82)
			} else {
				Lz = 1.15 * math.Pow(mass, 3.5)
				Rz = 0.92 * math.Pow(mass, 0.62)
			}
			rW := math.Exp(-math.Pow(math.Log10(mass)/0.45, 2))
			Lz *= math.Pow(10, -0.18*feh*rW)
			Rz *= math.Pow(10, 0.06*feh)

			tMS := sector.Clamp(10.0*(mass/Lz)*math.Pow(mass, 1.35), 0.004, 5000.0)
			tau := starAge / tMS
			if tau > 1.15 {
				if mass < 8.0 {
					tc := math.Max(0.005, starAge-1.15*tMS)
					lum = 0.08 * math.Pow(tc, -1.4)
					teff = 12000
				} else {
					lum = 1e-5
					teff = 90000
				}
			} else if tau <= 1.0 {
				lum = Lz * (1.0 + 0.42*tau + 0.32*tau*tau)
				rad := Rz * (1.0 + 0.25*tau + 0.14*math.Pow(tau, 3))
				teff = (5778.0 * math.Pow(lum, 0.25)) / math.Sqrt(rad)
			} else {
				f2 := math.Min(1.0, (tau-1.05)/0.1)
				lum = Lz * 2.35 * math.Pow(35.0, f2)
				teff = sector.Clamp(4600-1200*f2, 3100, 4800)
			}
		}

		var r, g, b float64 = 255, 255, 255
		switch {
		case teff >= 25000:
			r, g, b = 155, 176, 255
		case teff >= 10000:
			r, g, b = 170, 191, 255
		case teff >= 7400:
			r, g, b = 202, 215, 255
		case teff >= 6000:
			r, g, b = 248, 247, 255
		case teff >= 5200:
			r, g, b = 255, 244, 234
		case teff >= 3850:
			r, g, b = 255, 170, 85
		case teff >= 3000:
			r, g, b = 255, 68, 56
		case teff >= 2200:
			r, g, b = 230, 25, 25
		default:
			r, g, b = 200, 16, 46
		}

		weight := math.Max(1e-4, lum)
		sumR += weight * r
		sumG += weight * g
		sumB += weight * b
		totalWeight += weight
	}

	if totalWeight <= 0 {
		return "#60a5fa"
	}
	hex := sector.RGBToHex(
		sector.JSRound(sumR/totalWeight),
		sector.JSRound(sumG/totalWeight),
		sector.JSRound(sumB/totalWeight),
	)
	if density > 1.0 {
		desat := math.Min(0.96, math.Pow((density-1.0)/2.0, 0.85)*0.95)
		hex = sector.DesaturateToWhite(hex, desat)
	}
	return hex
}

// GetSectorColorByAge mirrors getSectorColorByAge in galaxyGen.ts.
func GetSectorColorByAge(ageGyr, density float64) string {
	var baseColor string
	switch {
	case ageGyr < 1.2:
		baseColor = "#00d2ff"
	case ageGyr < 2.0:
		baseColor = "#38bdf8"
	case ageGyr < 3.2:
		baseColor = "#60a5fa"
	case ageGyr < 4.8:
		baseColor = "#facc15"
	case ageGyr < 6.8:
		baseColor = "#fb923c"
	case ageGyr < 8.8:
		baseColor = "#ef4444"
	default:
		baseColor = "#dc2626"
	}
	if density > 1.0 {
		desat := math.Min(0.96, math.Pow((density-1.0)/2.0, 0.85)*0.95)
		return sector.DesaturateToWhite(baseColor, desat)
	}
	return baseColor
}

// GetSectorOpacityByDensity mirrors getSectorOpacityByDensity in galaxyGen.ts.
func GetSectorOpacityByDensity(density float64) float64 {
	if density <= 0.015 {
		return 0.02
	}
	scaled := math.Min(1.0, density/0.85)
	opacity := 0.03 + 0.93*math.Pow(scaled, 1.25)
	return sector.RoundFixed(sector.Clamp(opacity, 0.02, 0.98), 3)
}

func getRegionName(morphology GalaxyMorphology, rNorm, density float64, isArm bool) string {
	if morphology == MorphologyEmpty && density <= 0.005 {
		return "Uncharted Empty Void"
	}
	if density <= 0.005 {
		return "Empty Sector Slot"
	}
	if density >= 2.0 {
		return "Hyper-Dense Stellar Nexus"
	}
	if density >= 1.15 {
		return "Massive Starburst Overdensity"
	}
	if rNorm > 1.25 && density < 0.04 {
		return "Intergalactic Void"
	}
	if rNorm > 0.92 {
		return "Galactic Halo Fringe"
	}
	if rNorm < 0.16 {
		return "Galactic Core Bulge"
	}
	switch morphology {
	case MorphologySpiral, MorphologyBarredSpiral:
		if isArm && density > 0.40 {
			return "Spiral Arm Starburst"
		}
		if isArm {
			return "Spiral Arm Ridge"
		}
		if rNorm < 0.45 {
			return "Inner Galactic Disk"
		}
		return "Inter-Arm Disk"
	case MorphologyRing:
		if math.Abs(rNorm-0.72) < 0.15 {
			return "Collisional Starburst Ring"
		}
		if rNorm < 0.35 {
			return "Nuclear Core"
		}
		return "Outer Ring Void"
	case MorphologyElliptical:
		if rNorm < 0.35 {
			return "Spheroidal Core"
		}
		if rNorm < 0.75 {
			return "Dense Elliptical Mantle"
		}
		return "Diffuse Stellar Envelope"
	case MorphologyIrregular:
		if density > 0.45 {
			return "Turbulent Starburst Knot"
		}
		return "Chaotic Tidal Stream"
	default:
		return "Outer Rim Expanse"
	}
}

// GenerateGalaxyGiantStars mirrors generateGalaxyGiantStars in galaxyGen.ts.
func GenerateGalaxyGiantStars(density, _ float64, seed any, hexRadius float64) []GalaxyGiantStar {
	if hexRadius <= 0 {
		hexRadius = 26
	}
	densityPct := int(sector.JSRound(density * 100))
	count := densityPct / 10
	if count <= 0 {
		return []GalaxyGiantStar{}
	}

	rng := prng.New(prng.SeedFromString(fmt.Sprintf("GIANT-%v-%d", seed, count)))
	stars := make([]GalaxyGiantStar, 0, count)
	maxW := (math.Sqrt(3) / 2) * hexRadius * 0.80
	maxH := hexRadius * 0.80

	for i := 0; i < count; i++ {
		mass := sector.RoundFixed(10.0+rng.Next()*40.0, 1)
		relX, relY := 0.0, 0.0
		for attempt := 0; attempt < 30; attempt++ {
			rx := (rng.Next()*2 - 1) * maxW
			ry := (rng.Next()*2 - 1) * maxH
			if math.Abs(ry) <= (hexRadius*0.80)-math.Abs(rx)/math.Sqrt(3) {
				relX = sector.RoundFixed(rx, 1)
				relY = sector.RoundFixed(ry, 1)
				break
			}
		}

		roll := rng.Next()
		var spectralType, colorHex, glowColor string
		var spectralCat sector.SpectralCategory
		var size float64

		if roll < 0.55 {
			if mass >= 28 {
				spectralType = fmt.Sprintf("O%dIa", int(math.Floor(rng.Next()*6+3)))
				spectralCat = sector.SpectralOB
				colorHex, glowColor, size = "#93c5fd", "#38bdf8", 1.6
			} else {
				spectralType = fmt.Sprintf("B%dIb", int(math.Floor(rng.Next()*8)))
				spectralCat = sector.SpectralOB
				colorHex, glowColor, size = "#bae6fd", "#60a5fa", 1.4
			}
		} else if roll < 0.78 {
			subRoll := rng.Next()
			if subRoll < 0.55 {
				spectralType = fmt.Sprintf("M%dIa Red Supergiant", int(math.Floor(rng.Next()*4)))
				spectralCat = sector.SpectralKM
				colorHex, glowColor, size = "#f87171", "#ef4444", 1.8
			} else if subRoll < 0.80 {
				spectralType = "LBV Hypergiant"
				spectralCat = sector.SpectralOB
				colorHex, glowColor, size = "#22d3ee", "#06b6d4", 1.9
			} else {
				spectralType = "F8Ia Yellow Supergiant"
				spectralCat = sector.SpectralAF
				colorHex, glowColor, size = "#fde047", "#eab308", 1.5
			}
		} else {
			remRoll := rng.Next()
			if remRoll < 0.40 {
				spectralType = "Wolf-Rayet (WR)"
				spectralCat = sector.SpectralOB
				colorHex, glowColor, size = "#a78bfa", "#818cf8", 1.3
			} else if remRoll < 0.75 {
				spectralType = "Pulsar / Neutron Star"
				spectralCat = sector.SpectralRemnant
				colorHex, glowColor, size = "#67e8f9", "#06b6d4", 1.1
			} else {
				spectralType = "Stellar Black Hole"
				spectralCat = sector.SpectralRemnant
				colorHex, glowColor, size = "#c084fc", "#9333ea", 1.2
			}
		}

		stars = append(stars, GalaxyGiantStar{
			ID:           fmt.Sprintf("GS-%v-%d", seed, i+1),
			RelX:         relX,
			RelY:         relY,
			Mass:         mass,
			SpectralType: spectralType,
			SpectralCat:  spectralCat,
			ColorHex:     colorHex,
			GlowColor:    glowColor,
			Size:         size,
		})
	}
	return stars
}
