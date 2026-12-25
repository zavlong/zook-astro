package surface_model

func perturbSeaPalette(raw SolventSeaPalette, colorPrng PRNG) SolventSeaPalette {
	seaHue := (colorPrng() - 0.5) * 11.0
	seaSat := 0.93 + colorPrng()*0.14
	seaLit := 0.94 + colorPrng()*0.12
	seaWarmth := (colorPrng() - 0.5) * 6.0
	out := raw
	out.TrenchRgb = perturbRgbSlightly(raw.TrenchRgb, seaHue, seaSat, seaLit, seaWarmth*0.6)
	out.DeepRgb = perturbRgbSlightly(raw.DeepRgb, seaHue, seaSat, seaLit, seaWarmth)
	out.ShallowRgb = perturbRgbSlightly(raw.ShallowRgb, seaHue+(colorPrng()-0.5)*4.0, seaSat, seaLit, seaWarmth)
	out.HorizonTopHex = perturbHexSlightly(raw.HorizonTopHex, seaHue, seaSat, seaLit, seaWarmth)
	out.HorizonBotHex = perturbHexSlightly(raw.HorizonBotHex, seaHue, seaSat, seaLit, seaWarmth*0.7)
	return out
}

func perturbCrustPalette(raw CrustCompositionPalette, colorPrng PRNG) CrustCompositionPalette {
	crustHue := (colorPrng() - 0.5) * 13.0
	crustSat := 0.92 + colorPrng()*0.16
	crustLit := 0.94 + colorPrng()*0.12
	crustWarm := (colorPrng() - 0.5) * 8.0
	pHex := func(hex string, mult float64) string {
		return perturbHexSlightly(
			hex,
			(crustHue+(colorPrng()-0.5)*4.0)*mult,
			1.0+(crustSat-1.0)*mult,
			(crustLit+(colorPrng()-0.5)*0.04)*mult+(1.0-mult),
			crustWarm*mult,
		)
	}
	pRgb := func(rgb [3]int, mult float64) [3]int {
		return perturbRgbSlightly(
			rgb,
			(crustHue+(colorPrng()-0.5)*4.0)*mult,
			1.0+(crustSat-1.0)*mult,
			(crustLit+(colorPrng()-0.5)*0.04)*mult+(1.0-mult),
			crustWarm*mult,
		)
	}
	out := raw
	out.CraterlandHex = pHex(raw.CraterlandHex, 1.0)
	out.AlluvialHex = pHex(raw.AlluvialHex, 1.0)
	out.LowlandHex = pHex(raw.LowlandHex, 1.0)
	out.BasinHex = pHex(raw.BasinHex, 1.0)
	out.SteppeHex = pHex(raw.SteppeHex, 1.0)
	out.AridHex = pHex(raw.AridHex, 1.0)
	out.DuneHex = pHex(raw.DuneHex, 1.0)
	out.PlateauHex = pHex(raw.PlateauHex, 1.0)
	out.MountainHex = pHex(raw.MountainHex, 1.0)
	out.PeakHex = pHex(raw.PeakHex, 0.45)
	out.TundraHex = pHex(raw.TundraHex, 1.0)
	out.IceHex = pHex(raw.IceHex, 0.45)
	out.CryoPlainsHex = pHex(raw.CryoPlainsHex, 0.5)
	out.BasaltHex = pHex(raw.BasaltHex, 0.8)
	out.LowlandRgb = pRgb(raw.LowlandRgb, 1.0)
	out.PlateauRgb = pRgb(raw.PlateauRgb, 1.0)
	out.MountainRgb = pRgb(raw.MountainRgb, 1.0)
	out.PeakRgb = pRgb(raw.PeakRgb, 0.45)
	return out
}

func perturbFloraPalette(raw FloraPigmentPalette, colorPrng PRNG) FloraPigmentPalette {
	floraHue := (colorPrng() - 0.5) * 12.0
	floraSat := 0.92 + colorPrng()*0.16
	floraLit := 0.94 + colorPrng()*0.12
	if !raw.HasAnyLife {
		return raw
	}
	out := raw
	out.PlainsHex = perturbHexSlightly(raw.PlainsHex, floraHue, floraSat, floraLit, 0)
	out.WoodlandHex = perturbHexSlightly(raw.WoodlandHex, floraHue+(colorPrng()-0.5)*4.0, floraSat, floraLit, 0)
	out.TaigaHex = perturbHexSlightly(raw.TaigaHex, floraHue+(colorPrng()-0.5)*4.0, floraSat, floraLit, 0)
	out.MarshHex = perturbHexSlightly(raw.MarshHex, floraHue+(colorPrng()-0.5)*4.0, floraSat, floraLit, 0)
	out.LowRgb = perturbRgbSlightly(raw.LowRgb, floraHue, floraSat, floraLit, 0)
	out.HighRgb = perturbRgbSlightly(raw.HighRgb, floraHue, floraSat, floraLit, 0)
	return out
}

func perturbAtmospherePalette(raw AtmosphereCloudPalette, isNoSurface bool, colorPrng PRNG) AtmosphereCloudPalette {
	atmoMult := 0.4
	if isNoSurface {
		atmoMult = 1.0
	}
	ggHue := (colorPrng() - 0.5) * 15.0 * atmoMult
	ggSat := 1.0 + (colorPrng()-0.5)*0.18*atmoMult
	ggLit := 1.0 + (colorPrng()-0.5)*0.12*atmoMult
	ggWarm := (colorPrng() - 0.5) * 10.0 * atmoMult
	out := raw
	out.AtmoRgb = perturbRgbSlightly(raw.AtmoRgb, ggHue, ggSat, ggLit, ggWarm)
	out.BandLightRgb = perturbRgbSlightly(
		raw.BandLightRgb,
		ggHue+(colorPrng()-0.5)*6.0*atmoMult,
		ggSat,
		ggLit+(colorPrng()-0.5)*0.05*atmoMult,
		ggWarm*0.8,
	)
	out.BandDarkRgb = perturbRgbSlightly(
		raw.BandDarkRgb,
		ggHue+(colorPrng()-0.5)*6.0*atmoMult,
		ggSat*(0.96+colorPrng()*0.08),
		ggLit+(colorPrng()-0.5)*0.06*atmoMult,
		ggWarm,
	)
	out.CloudRgb = perturbRgbSlightly(raw.CloudRgb, ggHue*0.6, ggSat, ggLit, ggWarm*0.5)
	return out
}
