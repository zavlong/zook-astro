package ai_media

import (
	"fmt"
	"math"
	"strings"
)

// BuildPlanetSurfaceImagePrompt synthesizes a prompt for planetary surface vistas
// across `landscape-16-9`, `first-person-4-3`, and `orbital-panoramic` styles.
// Mirrors frontend `buildPlanetSurfaceImagePrompt` in `geminiImageGen.ts`.
func BuildPlanetSurfaceImagePrompt(params SurfacePromptParams) (prompt string, style string, recommendedAspect string) {
	planetName := strings.TrimSpace(params.PlanetName)
	if planetName == "" {
		planetName = "Exoplanet Prime"
	}
	planetClass := strings.TrimSpace(params.PlanetClass)
	if planetClass == "" {
		planetClass = "Terrestrial World"
	}
	biomeName := strings.TrimSpace(params.BiomeName)
	if biomeName == "" {
		biomeName = "Alien Plains"
	}
	elevationMeters := 100.0
	if params.ElevationMeters != nil {
		elevationMeters = *params.ElevationMeters
	}
	temperatureK := 288.0
	if params.TemperatureK != nil {
		temperatureK = *params.TemperatureK
	}
	pressureSet := params.PressureBar != nil
	pressureBar := 1.0
	if pressureSet {
		pressureBar = *params.PressureBar
	}
	solventKey := strings.TrimSpace(params.SolventKey)
	if solventKey == "" {
		solventKey = "H2O"
	}
	liquidCoveragePct := 70.0
	if params.LiquidCoveragePct != nil {
		liquidCoveragePct = *params.LiquidCoveragePct
	}
	cloudCoveragePct := 40.0
	if params.CloudCoveragePct != nil {
		cloudCoveragePct = *params.CloudCoveragePct
	}
	hostStarTeff := params.HostStarTeff
	if hostStarTeff <= 0 {
		hostStarTeff = 5778
	}
	timeOfDay := strings.TrimSpace(params.TimeOfDay)
	if timeOfDay == "" {
		timeOfDay = "afternoon"
	}

	style = strings.TrimSpace(params.Style)
	switch style {
	case SurfaceStyleFirstPerson4x3, SurfaceStyleOrbitalPanoramic:
	default:
		style = SurfaceStyleLandscape16x9
	}

	skyAndSun := "a bright yellow-white sun in a soft blue sky"
	switch {
	case hostStarTeff < 3500:
		skyAndSun = "a massive, brooding crimson-red dwarf sun hanging low on the horizon casting deep scarlet and purplish twilight across an obsidian-tinted sky"
	case hostStarTeff < 4800:
		skyAndSun = "a vibrant orange K-dwarf sun illuminating the alien sky with warm amber and peach hues"
	case hostStarTeff > 7500:
		skyAndSun = "a brilliant, harsh blue-white star casting razor-sharp shadows under a vibrant indigo sky"
	}

	tempC := int(math.Round(temperatureK - 273.15))
	climateDesc := fmt.Sprintf("temperate climate (%d°C)", tempC)
	if tempC < -40 {
		climateDesc = fmt.Sprintf("frigid cryogenic temperature (%d°C) with frost-covered rocks and crystal vapor", tempC)
	} else if tempC > 60 {
		climateDesc = fmt.Sprintf("scorching hyperthermal conditions (%d°C) with heat ripples and shimmering haze", tempC)
	}

	liquidDesc := ""
	if liquidCoveragePct > 0 {
		solvLow := strings.ToLower(solventKey)
		switch {
		case solventKey == "H2O":
			liquidDesc = "shorelines with clear alien water bodies reflecting the horizon"
		case strings.Contains(solvLow, "methane"):
			liquidDesc = "mirror-sheened lakes and rivers of liquid cryogenic hydrocarbons (methane-ethane)"
		case strings.Contains(solvLow, "ammonia"):
			liquidDesc = "calm turquoise basins of dense liquid ammonia-water brine"
		case strings.Contains(solvLow, "supercritical"):
			liquidDesc = "dense supercritical hydrothermal vapors and shimmering hyper-dense mist"
		}
	}

	bioDesc := "a barren, primordial geological landscape devoid of visible macroscopic life"
	if params.HasBiosphere {
		if summary := strings.TrimSpace(params.BiosphereSummary); summary != "" {
			bioDesc = fmt.Sprintf("flourishing with indigenous alien ecosystem: %s", summary)
		} else {
			bioDesc = "carpeted with exotic alien microbial mats, alien vegetation, and bizarre otherworldly fungal growths"
		}
	}

	biomeText := biomeName
	if sec := strings.TrimSpace(params.SecondaryBiomeName); sec != "" {
		biomeText = fmt.Sprintf("%s transitioning into %s", biomeName, sec)
	}

	var elevationDesc string
	switch {
	case elevationMeters > 2000:
		elevationDesc = fmt.Sprintf("high mountainous plateau at +%sm altitude", formatCleanFloat(elevationMeters))
	case elevationMeters < -100:
		elevationDesc = fmt.Sprintf("deep continental rift valley below sea level (%sm)", formatCleanFloat(elevationMeters))
	default:
		elevationDesc = fmt.Sprintf("coastal lowlands (+%sm elevation)", formatCleanFloat(elevationMeters))
	}

	tidallyLockedNote := ""
	if params.IsTidallyLocked {
		tidallyLockedNote = "Tidally locked world with an eternal, stationary sun frozen forever at the exact same point in the sky."
	}

	if style == SurfaceStyleFirstPerson4x3 {
		atmoPressure := "thin atmosphere"
		if pressureBar > 0 {
			atmoPressure = fmt.Sprintf("%s bar pressure", formatCleanFloat(pressureBar))
		}
		cloudLine := "Clear cloudless alien skies."
		if cloudCoveragePct > 0 {
			cloudLine = fmt.Sprintf("Cloud Deck: %s%% atmospheric cloud cover drifting overhead.", formatCleanFloat(cloudCoveragePct))
		}
		parts := []string{
			fmt.Sprintf("First-person ground-level exploration view looking outward across the surface of %s, a %s.", planetName, planetClass),
			fmt.Sprintf("Local Terrain: Standing directly in %s (%s), showing detailed ground textures of alien soil, mineral gravel, and rock formations.", biomeText, elevationDesc),
			fmt.Sprintf("Atmosphere & Sky: %s, illuminated by %s during %s.", atmoPressure, skyAndSun, timeOfDay),
			cloudLine,
		}
		if liquidDesc != "" {
			parts = append(parts, fmt.Sprintf("Hydrology: %s.", liquidDesc))
		}
		parts = append(parts, fmt.Sprintf("Biosphere: %s.", bioDesc), climateDesc)
		if tidallyLockedNote != "" {
			parts = append(parts, tidallyLockedNote)
		}
		parts = append(parts, "Cinematic aesthetic: Photorealistic surface rover / astronaut field view, natural wide-angle perspective, authentic planetary geology, cinematic volumetric lighting, 8k resolution, ultra-detailed textures.")
		return strings.Join(parts, " "), style, "4:3"
	}

	if style == SurfaceStyleOrbitalPanoramic {
		parts := []string{
			fmt.Sprintf("A sweeping low-orbit panoramic spacecraft photograph curving across the planetary limb of %s (%s).", planetName, planetClass),
			fmt.Sprintf("Planetary Surface & Topography: Broad continental expanses of %s viewed from high altitude over %s, revealing tectonic mountain belts, crater basins, and river deltas.", biomeText, elevationDesc),
			fmt.Sprintf("Atmospheric Limb & Illumination: Crisp Rayleigh-scattered atmospheric glow (%s bar) lit obliquely by %s near the terminator during %s.", formatCleanFloat(pressureBar), skyAndSun, timeOfDay),
		}
		if cloudCoveragePct > 0 {
			parts = append(parts, fmt.Sprintf("Cloud Systems: %s%% swirling synoptic cloud vortices and planetary weather bands.", formatCleanFloat(cloudCoveragePct)))
		}
		if liquidDesc != "" {
			parts = append(parts, fmt.Sprintf("Hydrosphere: Specular stellar glint across %s (%s%% planetary liquid coverage).", liquidDesc, formatCleanFloat(liquidCoveragePct)))
		}
		parts = append(parts,
			fmt.Sprintf("Biosphere Signature: %s.", bioDesc),
			fmt.Sprintf("Planetary Climate: %s.", climateDesc),
		)
		if tidallyLockedNote != "" {
			parts = append(parts, tidallyLockedNote)
		}
		parts = append(parts, "Style: Authentic ISS / deep-space probe wide panoramic photography against pitch-black starfield, zero artificial lens flares, scientific planetary albedo accuracy, 8k resolution, ultra-sharp detail.")
		return strings.Join(parts, " "), style, "16:9"
	}

	// Default: landscape-16-9
	parts := []string{
		fmt.Sprintf("A breathtaking cinematic wide-angle landscape photograph captured on the surface of %s (%s).", planetName, planetClass),
		fmt.Sprintf("Geological Setting: Sweeping vista of %s across %s, featuring dramatic alien topography, eroded mineral bluffs, and sweeping geological formations.", biomeText, elevationDesc),
		fmt.Sprintf("Celestial Lighting: Lit by %s, casting long cinematic shadows during %s.", skyAndSun, timeOfDay),
	}
	if cloudCoveragePct > 0 {
		parts = append(parts, fmt.Sprintf("Atmosphere: %s%% alien cloud decks with atmospheric light-scattering.", formatCleanFloat(cloudCoveragePct)))
	}
	if liquidDesc != "" {
		parts = append(parts, fmt.Sprintf("Liquid Features: Glistening %s.", liquidDesc))
	}
	parts = append(parts,
		fmt.Sprintf("Ecosystem & Flora: %s.", bioDesc),
		fmt.Sprintf("Planetary Conditions: %s, atmospheric density %s bar.", climateDesc, formatCleanFloat(pressureBar)),
	)
	if tidallyLockedNote != "" {
		parts = append(parts, tidallyLockedNote)
	}
	parts = append(parts, "Style: Ultra-high-resolution landscape photography, Hasselblad medium format camera clarity, breathtaking depth of field, realistic atmospheric perspective, 8k, Unreal Engine 5 nature render aesthetic.")
	return strings.Join(parts, " "), style, "16:9"
}
