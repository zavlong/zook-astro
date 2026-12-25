package surface_model

import (
	"fmt"
	"math"
	"strings"
)

// SampleSurfacePoint samples exact telemetry at (lat, lon) matching surfaceGenMath.ts 1:1.
func SampleSurfacePoint(
	model *PlanetarySurfaceModel,
	planet PlanetInput,
	moon *MoonInput,
	lat, lon float64,
) SurfacePointTelemetry {
	ab := extractActiveBody(planet, moon)
	clampedLat := clampF(lat, -90, 90)
	normalizedLon := math.Mod(math.Mod(lon+180.0, 360.0)+360.0, 360.0) - 180.0

	y := int(math.Floor(clampF(90.0-clampedLat, 0, 179)))
	x := int(math.Floor(clampF(normalizedLon+180.0, 0, 359)))
	idx := y*gridWidth + x

	hNorm := float64(model.Hypsometry[idx])
	volcVal := float64(model.VolcanoGrid[idx])
	biomeID := int(model.BiomeGrid[idx])
	isOcean := !model.IsNoSurface && IsWaterOceanBiomeID(biomeID)
	isLavaOcean := !model.IsNoSurface && IsLavaOceanBiomeID(biomeID)
	isIceCell := biomeID == 8 || biomeID == 13 || biomeID == 18 || biomeID == 21
	isFrozenSea := !model.IsNoSurface && !model.IsIcyWorld && model.HasLiquid &&
		!isOcean && !isLavaOcean && (isIceCell || biomeID == 14) &&
		hNorm <= model.SeaLevelNormalized && volcVal < 0.35
	isBoiledSeaBasin := !model.IsNoSurface && !model.IsIcyWorld && model.HasLiquid &&
		!isOcean && !isLavaOcean && !isFrozenSea && biomeID == 10 &&
		hNorm <= model.SeaLevelNormalized && volcVal < 0.35

	elevationKm := 0.0
	if !model.IsNoSurface {
		if isOcean || isLavaOcean || isBoiledSeaBasin {
			var depthRatio float64
			if hNorm < model.SeaLevelNormalized {
				depthRatio = math.Max(0.02, (model.SeaLevelNormalized-hNorm)/math.Max(0.001, model.SeaLevelNormalized))
			} else if biomeID == 1 || biomeID == 25 {
				depthRatio = 0.25
			} else if biomeID == 0 || biomeID == 24 {
				depthRatio = 0.55
			} else {
				depthRatio = 0.08
			}
			elevationKm = toFixed(depthRatio*model.MinElevationKm, 2)
		} else if isFrozenSea {
			elevationKm = 0.01
		} else {
			altRatio := math.Max(0.01, (hNorm-model.SeaLevelNormalized)/math.Max(0.001, 1.0-model.SeaLevelNormalized))
			elevationKm = toFixed(altRatio*model.MaxElevationKm, 2)
		}
	}

	tK := jsRound(float64(model.TemperatureGrid[idx]))
	tC := jsRound(float64(tK) - 273.15)

	biomeDef := FindBiome(biomeID)
	biomeName := biomeDef.Name
	biomeColor := ResolveSolidBiomeColorHex(biomeID, model.FloraPalette, model.CompositionPalette)

	switch {
	case model.IsNoSurface:
		stormInt := float64(model.FractureGrid[idx])
		stormCode := float64(model.CraterGrid[idx])
		cVal := float64(model.CloudGrid[idx])
		sc := ResolveGasGiantStormColors(model.AtmospherePalette, model.IsSupercritical, model.IsIceGiant)
		switch {
		case stormInt > 0.26 && stormCode >= 0.70:
			biomeName = sc.GreatOvalName
			biomeColor = rgbToHex(sc.CoreRgb)
		case stormInt > 0.22 && stormCode >= 0.50:
			biomeName = "Turbulent Storm Collar & Wake Eddies"
			biomeColor = rgbToHex(sc.CollarRgb)
		case stormInt > 0.22 && stormCode >= 0.30:
			biomeName = "Convective Supercell & Lightning Plume"
			biomeColor = rgbToHex(sc.SupercellRgb)
		case stormInt > 0.22 && stormCode >= 0.15:
			biomeName = "Circumpolar Cyclonic Vortex"
			biomeColor = rgbToHex(sc.PolarRgb)
		default:
			biomeName = model.AtmospherePalette.ClassLabel
			biomeColor = rgbToHex(lerpRgbTuple(model.AtmospherePalette.BandDarkRgb, model.AtmospherePalette.BandLightRgb, cVal))
		}
	case volcVal > 1.1:
		biomeName = "Active Volcanic Lava Caldera"
		biomeColor = "#fbbf24"
	case volcVal > 0.38:
		biomeName = "Volcanic Shield Cone"
		biomeColor = "#4a2518"
	case isLavaOcean:
		pal := model.SeaPalette
		usePal := pal.SolventKey == "Silicate Magma"
		switch biomeID {
		case 24:
			biomeName = "Abyssal Magma Trench"
			biomeColor = "#7a1204"
			if usePal {
				biomeColor = rgbToHex(pal.TrenchRgb)
			}
		case 25:
			biomeName = "Deep Magma Ocean"
			biomeColor = "#c82d08"
			if usePal {
				biomeColor = rgbToHex(pal.DeepRgb)
			}
		default:
			biomeName = "Shallow Magma Sea"
			biomeColor = "#f56a12"
			if usePal {
				biomeColor = rgbToHex(pal.ShallowRgb)
			}
		}
	case isOcean:
		pal := model.SeaPalette
		fp := model.FloraPalette
		isAmmoniaLife := pal.SolventKey == "NH3-H2O" && fp.HasAnyLife
		isElevatedMeltPond := model.IsIcyWorld && hNorm >= model.SeaLevelNormalized
		solventLabel := pal.SolventKey
		switch pal.SolventKey {
		case "H2O", "H2O + CO2":
			solventLabel = "Water"
		case "NH3-H2O":
			solventLabel = "Ammonia"
		case "CH4-C2H6":
			solventLabel = "Hydrocarbon"
		}
		if biomeID == 23 && fp.HasAnyLife {
			if isAmmoniaLife {
				biomeName = "Ammoniated Algal Sea"
			} else {
				biomeName = "Algal Sea"
			}
			biomeColor = rgbToHex([3]int{
				jsRound(float64(pal.ShallowRgb[0])*0.42 + float64(fp.LowRgb[0])*0.58),
				jsRound(float64(pal.ShallowRgb[1])*0.42 + float64(fp.LowRgb[1])*0.58),
				jsRound(float64(pal.ShallowRgb[2])*0.42 + float64(fp.LowRgb[2])*0.58),
			})
		} else if isElevatedMeltPond && (pal.SolventKey == "H2O" || pal.SolventKey == "H2O + CO2") {
			if biomeID == 1 {
				biomeName = "Deep Meltwater Lake"
				biomeColor = rgbToHex(pal.DeepRgb)
			} else {
				biomeName = "Surface Meltwater Patch"
				biomeColor = rgbToHex(pal.ShallowRgb)
			}
		} else if biomeID == 0 {
			biomeName = fmt.Sprintf("Abyssal %s Trench", solventLabel)
			biomeColor = rgbToHex(pal.TrenchRgb)
		} else if biomeID == 1 {
			biomeName = fmt.Sprintf("Deep %s Ocean", solventLabel)
			biomeColor = rgbToHex(pal.DeepRgb)
		} else {
			biomeName = fmt.Sprintf("Shallow %s Sea", solventLabel)
			biomeColor = rgbToHex(pal.ShallowRgb)
		}
	case isBoiledSeaBasin:
		biomeName = "Desiccated Evaporite Desert Basin"
	case biomeID == 15:
		if model.FractureGrid[idx] > 0.22 {
			biomeName = "Active Magma Rift & Lava Surface"
		} else {
			biomeName = "Molten Silicate Magma Surface"
		}
		biomeColor = "#ffa21a"
	case biomeID == 14 && isFrozenSea && (model.IsMoltenWorld || model.SeaPalette.SolventKey == "Silicate Magma"):
		biomeName = "Solidified Magma Sea"
	case biomeID == 8 || biomeID == 13:
		isTholinIce := model.SeaPalette.SolventKey == "NH3-H2O" ||
			model.SeaPalette.SolventKey == "CH4-C2H6" ||
			strings.Contains(model.CompositionPalette.CompositionLabel, "Tholin")
		isEqIceBelt := model.IsInvertedInsolation && math.Abs(clampedLat) < 40
		if isFrozenSea {
			if isEqIceBelt {
				if isTholinIce {
					biomeName = "Equatorial Tholin Sea Ice Belt"
				} else {
					biomeName = "Equatorial Sea Ice Belt"
				}
			} else if isTholinIce {
				biomeName = "Tholin-Coated Sea Ice"
			} else {
				biomeName = "Frozen Sea Ice"
			}
		} else if model.HasLiquid && !model.IsIcyWorld {
			if biomeID == 13 {
				if isTholinIce {
					biomeName = "Tholin-Coated Glacial Peaks"
				} else {
					biomeName = "Alpine Glacial Peaks"
				}
			} else if isEqIceBelt {
				if isTholinIce {
					biomeName = "Equatorial Tholin Ice Belt"
				} else {
					biomeName = "Equatorial Glacial Ice Belt"
				}
			} else if isTholinIce {
				biomeName = "Tholin-Coated Ice Sheet"
			} else {
				biomeName = "Glacial Ice Sheet"
			}
		} else if biomeID == 8 && isEqIceBelt {
			if isTholinIce {
				biomeName = "Equatorial Tholin Ice Belt"
			} else {
				biomeName = "Equatorial Glacial Ice Belt"
			}
		} else {
			biomeName = biomeDef.Name
		}
	case biomeID >= 3 && biomeID <= 6:
		fp := model.FloraPalette
		isAmmoniaLife := model.SeaPalette.SolventKey == "NH3-H2O" && fp.HasAnyLife
		isUni := model.IsUnicellularOnly
		if fp.HasAnyLife {
			switch biomeID {
			case 3:
				biomeColor = fp.MarshHex
				if isUni {
					if isAmmoniaLife {
						biomeName = "Cryo-Ammonia Coastal Algal Mat Basin"
					} else {
						biomeName = "Coastal Algal Mat Basin"
					}
				} else if isAmmoniaLife {
					biomeName = "Cryo-Ammonia Coastal Marsh"
				} else {
					biomeName = "Coastal Marsh & Mangrove Forest"
				}
			case 4:
				biomeColor = fp.PlainsHex
				if isUni {
					if isAmmoniaLife {
						biomeName = "Cryo-Ammonia Microbial Soil Crust"
					} else {
						biomeName = "Microbial Soil Crust / Algal Steppe"
					}
				} else if isAmmoniaLife {
					biomeName = "Cryo-Ammonia Grassland"
				} else {
					biomeName = "Grassland"
				}
			case 5:
				biomeColor = fp.WoodlandHex
				if isUni {
					if isAmmoniaLife {
						biomeName = "Cryo-Ammonia Algal Plains"
					} else {
						biomeName = "Algal Plains"
					}
				} else if isAmmoniaLife {
					biomeName = "Cryo-Ammonia Forest"
				} else {
					biomeName = "Forest"
				}
			default:
				biomeColor = fp.TaigaHex
				isEqCool := model.IsInvertedInsolation && math.Abs(clampedLat) < 40
				if isUni {
					if isAmmoniaLife {
						if isEqCool {
							biomeName = "Cryo-Ammonia Equatorial Cool Algal Plains"
						} else {
							biomeName = "Cryo-Ammonia Sub-Polar Algal Plains"
						}
					} else if isEqCool {
						biomeName = "Equatorial Cool Algal Plains"
					} else {
						biomeName = "Sub-Polar Algal Plains"
					}
				} else if isAmmoniaLife {
					biomeName = "Cryo-Ammonia Boreal Forest"
				} else {
					biomeName = "Boreal Forest"
				}
			}
		} else {
			biomeName = biomeDef.Name
		}
	case (model.IsIcyWorld || isFrozenSea) && isIceCell && model.FractureGrid[idx] > 0.28:
		isTholinIce := model.SeaPalette.SolventKey == "NH3-H2O" ||
			model.SeaPalette.SolventKey == "CH4-C2H6" ||
			strings.Contains(model.CompositionPalette.CompositionLabel, "Tholin")
		if isTholinIce {
			biomeName = "Tholin-Stained Cryotectonic Fissure"
			biomeColor = "#6e3219"
		} else {
			biomeName = "Cryotectonic Ice Fissure"
			biomeColor = "#3b7ea1"
		}
	case model.IsIcyWorld && !isIceCell:
		biomeName = fmt.Sprintf("Exposed Silicate Bedrock \u00e2\u0080\u0094 %s", biomeDef.Name)
	case model.CraterGrid[idx] > 0.35:
		biomeName = fmt.Sprintf("%s (Impact Crater)", biomeDef.Name)
	default:
		biomeName = biomeDef.Name
	}

	p0 := 0.0
	if model.IsNoSurface {
		p0 = 100.0
	} else if ab.pressureBar != nil {
		p0 = *ab.pressureBar
	}
	scaleHeightKm := math.Max(2.0, (8.314*float64(tK))/(0.029*ab.gravityG*9.81*1000.0))
	pressureBar := toFixed(p0*math.Exp(-math.Max(0, elevationKm/2.5)/scaleHeightKm), 3)

	hemisphere := "Southern"
	if clampedLat >= 0 {
		hemisphere = "Northern"
	}
	var prefix string
	switch {
	case model.IsNoSurface:
		if model.FractureGrid[idx] > 0.26 && model.CraterGrid[idx] >= 0.70 {
			prefix = "Anticyclonic Oval"
		} else if model.FractureGrid[idx] > 0.22 && model.CraterGrid[idx] >= 0.30 {
			prefix = "Supercell Vortex"
		} else if model.FractureGrid[idx] > 0.22 {
			prefix = "Polar Vortex"
		} else {
			prefix = "Zonal Band"
		}
	case volcVal > 0.38:
		prefix = "Tholus / Mons"
	case isOcean:
		prefix = "Mare"
	case model.FractureGrid[idx] > 0.25:
		if model.IsMoltenWorld {
			prefix = "Rima"
		} else {
			prefix = "Linea"
		}
	case model.CraterGrid[idx] > 0.35:
		prefix = "Crater"
	case elevationKm > 7.5:
		prefix = "Mons"
	case elevationKm > 2.5:
		prefix = "Planum"
	default:
		prefix = "Vallis"
	}
	featureName := fmt.Sprintf("%s %s (Lat %d\u00c2\u00b0, Lon %d\u00c2\u00b0)", prefix, hemisphere, jsRound(clampedLat), jsRound(normalizedLon))

	return SurfacePointTelemetry{
		Lat:             clampedLat,
		Lon:             normalizedLon,
		ElevationMeters: jsRound(elevationKm * 1000.0),
		ElevationKm:     elevationKm,
		IsOcean:         isOcean,
		TemperatureK:    tK,
		TemperatureC:    tC,
		PressureBar:     pressureBar,
		Biome:           biomeName,
		BiomeColor:      biomeColor,
		FeatureName:     featureName,
	}
}
