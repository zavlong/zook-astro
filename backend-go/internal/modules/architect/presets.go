package architect

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

// DefaultScaling returns the standard Stellaris radial scaling law.
func DefaultScaling() SystemScaling {
	return SystemScaling{Scale: 50, Exponent: 0.667, Offset: 0}
}

// ArchitectClassColors maps Stellaris/Architect celestial class keys to display hex colors.
func ArchitectClassColors() map[string]string {
	return map[string]string{
		"pc_b_star": "#7ea4ff", "pc_a_star": "#b4c9ff", "pc_f_star": "#f5f7ff",
		"pc_g_star": "#fff2a1", "pc_k_star": "#ffb56b", "pc_m_star": "#ff6b6b",
		"pc_white_dwarf": "#d4ebf2", "pc_neutron_star": "#00ffff", "pc_black_hole": "#3a2050",
		"pc_continental": "#3ba55d", "pc_ocean": "#2b7fff", "pc_arid": "#e09848",
		"pc_desert": "#f0c058", "pc_savannah": "#c4aa48", "pc_tropical": "#2ea070",
		"pc_arctic": "#c8e2ff", "pc_alpine": "#8a9fa8", "pc_tundra": "#788878",
		"pc_gas_giant": "#d9a05b", "pc_ice_giant": "#5bc4d9", "pc_molten": "#ff4820",
		"pc_barren": "#8c7e72", "pc_barren_cold": "#647285", "pc_toxic": "#84cc16",
		"pc_frozen": "#a5f3fc", "belt": "#94a3b8",
	}
}

// CelestialClasses returns the catalog of selectable Architect body classes.
func CelestialClasses() []CelestialClassMeta {
	return []CelestialClassMeta{
		{Value: "pc_continental", Label: "Continental (Habitable)", Category: "Terrestrial"},
		{Value: "pc_ocean", Label: "Ocean World", Category: "Terrestrial"},
		{Value: "pc_arid", Label: "Arid World", Category: "Terrestrial"},
		{Value: "pc_desert", Label: "Desert World", Category: "Terrestrial"},
		{Value: "pc_savannah", Label: "Savannah World", Category: "Terrestrial"},
		{Value: "pc_tropical", Label: "Tropical Jungle", Category: "Terrestrial"},
		{Value: "pc_arctic", Label: "Arctic World", Category: "Terrestrial"},
		{Value: "pc_alpine", Label: "Alpine World", Category: "Terrestrial"},
		{Value: "pc_tundra", Label: "Tundra World", Category: "Terrestrial"},
		{Value: "pc_gas_giant", Label: "Gas Giant (Jupiter/Saturn-class)", Category: "Jovian"},
		{Value: "pc_ice_giant", Label: "Ice Giant (Neptune-class)", Category: "Jovian"},
		{Value: "pc_molten", Label: "Molten World (Volcanic)", Category: "Inhospitable"},
		{Value: "pc_barren", Label: "Barren Rock (Mercury-like)", Category: "Inhospitable"},
		{Value: "pc_barren_cold", Label: "Barren Cold (Moon-like)", Category: "Inhospitable"},
		{Value: "pc_toxic", Label: "Toxic Greenhouse (Venus-like)", Category: "Inhospitable"},
		{Value: "pc_frozen", Label: "Deep Frozen Glacial", Category: "Inhospitable"},
		{Value: "belt", Label: "Asteroid Debris Belt", Category: "Belt"},
		{Value: "pc_b_star", Label: "Star: B-Class Blue Giant", Category: "Stellar"},
		{Value: "pc_a_star", Label: "Star: A-Class White Star", Category: "Stellar"},
		{Value: "pc_f_star", Label: "Star: F-Class Yellow-White", Category: "Stellar"},
		{Value: "pc_g_star", Label: "Star: G-Class Solar Analog", Category: "Stellar"},
		{Value: "pc_k_star", Label: "Star: K-Class Orange Dwarf", Category: "Stellar"},
		{Value: "pc_m_star", Label: "Star: M-Class Red Dwarf", Category: "Stellar"},
		{Value: "pc_white_dwarf", Label: "Star: White Dwarf Remnant", Category: "Stellar"},
		{Value: "pc_neutron_star", Label: "Star: Pulsar / Neutron Star", Category: "Stellar"},
		{Value: "pc_black_hole", Label: "Star: Micro Black Hole", Category: "Stellar"},
	}
}

// ComputeClusterGeometry mirrors frontend `computeClusterGeometry`.
func ComputeClusterGeometry(starClasses []string) []GalaxyStarNode {
	count := len(starClasses)
	if count <= 1 {
		cls := "pc_g_star"
		if count == 1 && starClasses[0] != "" {
			cls = starClasses[0]
		}
		return []GalaxyStarNode{{DX: 0, DY: 0, DZ: 0, Class: cls, Size: 3.2}}
	}
	if count == 2 {
		return []GalaxyStarNode{
			{DX: -2.8, DY: 0, DZ: 0.5, Class: starClasses[0], Size: 3.0},
			{DX: 2.8, DY: 0, DZ: -0.5, Class: starClasses[1], Size: 2.4},
		}
	}
	if count == 3 {
		r := 3.6
		return []GalaxyStarNode{
			{DX: 0, DY: -r, DZ: 0.8, Class: starClasses[0], Size: 3.0},
			{DX: -r * 0.866, DY: r * 0.5, DZ: -0.4, Class: starClasses[1], Size: 2.5},
			{DX: r * 0.866, DY: r * 0.5, DZ: -0.4, Class: starClasses[2], Size: 2.2},
		}
	}
	if count == 4 {
		d := 3.8
		return []GalaxyStarNode{
			{DX: 0, DY: -d, DZ: 0.5, Class: starClasses[0], Size: 2.8},
			{DX: d, DY: 0, DZ: -0.5, Class: starClasses[1], Size: 2.6},
			{DX: 0, DY: d, DZ: 0.5, Class: starClasses[2], Size: 2.3},
			{DX: -d, DY: 0, DZ: -0.5, Class: starClasses[3], Size: 2.1},
		}
	}
	outerCount := count - 1
	ringRadius := 5.0
	res := make([]GalaxyStarNode, 0, count)
	res = append(res, GalaxyStarNode{DX: 0, DY: 0, DZ: 0, Class: starClasses[0], Size: 3.2, IsCenter: true})
	for i := 0; i < outerCount; i++ {
		theta := (float64(i)*math.Pi*2)/float64(outerCount) - math.Pi/2
		cls := starClasses[i+1]
		if cls == "" {
			cls = "pc_m_star"
		}
		res = append(res, GalaxyStarNode{
			DX:       math.Cos(theta) * ringRadius,
			DY:       math.Sin(theta) * ringRadius,
			DZ:       math.Sin(float64(i)*1.5) * 1.2,
			Class:    cls,
			Size:     math.Max(1.6, 2.6-float64(i)*0.12),
			IsCenter: false,
		})
	}
	return res
}

// CalculatePlanetSize mirrors frontend `calculatePlanetSize`.
func CalculatePlanetSize(rEarth, mEarth float64) int {
	const rJup = 11.209
	const sqrtMJup = 17.828
	var x float64
	isFromRadius := true
	if !math.IsNaN(rEarth) && rEarth > 0 {
		x = rEarth
	} else if !math.IsNaN(mEarth) && mEarth > 0 {
		x = math.Sqrt(mEarth)
		isFromRadius = false
	}
	if x <= 0 {
		return 14
	}
	threshold := rJup
	if !isFromRadius {
		threshold = sqrtMJup
	}
	var calc float64
	if x < threshold {
		calc = 18 * math.Pow(x, 0.3)
	} else {
		calc = 40 * math.Pow(x/threshold, 0.3)
	}
	sz := int(math.Round(calc))
	if sz < 6 {
		return 6
	}
	if sz > 45 {
		return 45
	}
	return sz
}

// ComputeRadialDistances computes cumulative & delta Stellaris orbit distances for an ArchitectSystem.
func ComputeRadialDistances(sys ArchitectSystem) ArchitectSystem {
	scale := sys.Scaling.Scale
	exp := sys.Scaling.Exponent
	offset := sys.Scaling.Offset
	if scale == 0 {
		scale = 50
	}
	if exp == 0 {
		exp = 0.667
	}
	running := offset
	bodies := make([]CelestialBody, len(sys.Bodies))
	for i, b := range sys.Bodies {
		exact := scale*math.Pow(math.Max(0.001, b.SMA), exp) + offset
		step := int(math.Round(exact - running))
		if step < 1 {
			step = 1
		}
		running = exact
		b.TotalDist = int(math.Round(exact))
		b.StepDelta = step
		bodies[i] = b
	}
	sys.Bodies = bodies
	return sys
}

var whitespaceRe = regexp.MustCompile(`\s+`)

// GenerateArchitectStellarisScript compiles a 4-tier ArchitectSystem into a Stellaris solar_system_initializer.
func GenerateArchitectStellarisScript(sys ArchitectSystem) string {
	sys = ComputeRadialDistances(sys)
	s := sys.Scaling
	if s.Scale == 0 {
		s = DefaultScaling()
	}
	cleanName := func(raw string) string {
		return whitespaceRe.ReplaceAllString(strings.TrimSpace(raw), "_")
	}

	var b strings.Builder
	b.WriteString("# Generated by Zook Astro-Architect v2.0\n")
	fmt.Fprintf(&b, "# Conversion Model: r = %s * (a_AU ^ %s) + %s\n\n", fmtJSFloat(s.Scale), fmtJSFloat(s.Exponent), fmtJSFloat(s.Offset))
	fmt.Fprintf(&b, "%s = {\n", sys.ID)
	fmt.Fprintf(&b, "\tname = \"NAME_%s\"\n", cleanName(sys.Star.Name))
	fmt.Fprintf(&b, "\tclass = \"%s\"\n\n", sys.Star.Class)

	b.WriteString("\tplanet = {\n")
	fmt.Fprintf(&b, "\t\tname = \"NAME_%s\"\n", cleanName(sys.Star.Name))
	fmt.Fprintf(&b, "\t\tclass = \"%s\"\n", sys.Star.Class)
	b.WriteString("\t\torbit_distance = 0\n\t\torbit_angle = 1\n")
	fmt.Fprintf(&b, "\t\tsize = %d\n\t\thas_ring = no\n\t}\n\n", sys.Star.Size)

	if sys.Hierarchy == "circumbinary" && sys.Star2 != nil {
		dist := sys.Star2.Dist
		if dist == 0 {
			dist = 14
		}
		b.WriteString("\t# Close Circumbinary Companion\n\tplanet = {\n")
		fmt.Fprintf(&b, "\t\tname = \"NAME_%s\"\n", cleanName(sys.Star2.Name))
		fmt.Fprintf(&b, "\t\tclass = \"%s\"\n", sys.Star2.Class)
		fmt.Fprintf(&b, "\t\torbit_distance = %s\n\t\torbit_angle = 180\n", fmtJSFloat(dist))
		fmt.Fprintf(&b, "\t\tsize = %d\n\t\thas_ring = no\n\t}\n\n", sys.Star2.Size)
	}

	for _, body := range sys.Bodies {
		if body.Type == "belt" {
			rad := body.TotalDist
			if rad == 0 {
				rad = 20
			}
			fmt.Fprintf(&b, "\t# Asteroid Belt: %s AU (Radius: %d)\n\tasteroid_belt = {\n\t\ttype = \"rocky_asteroid_belt\"\n\t\tradius = %d\n\t}\n\n", fmtJSFloat(body.SMA), rad, rad)
			continue
		}
		step := body.StepDelta
		if step == 0 {
			step = 10
		}
		total := body.TotalDist
		if total == 0 {
			total = 30
		}
		fmt.Fprintf(&b, "\t# %s: %s AU (Step: %d | Cumulative: %d)\n\tplanet = {\n", body.Name, fmtJSFloat(body.SMA), step, total)
		fmt.Fprintf(&b, "\t\tname = \"NAME_%s\"\n\t\tclass = \"%s\"\n\t\tsize = %d\n\t\torbit_distance = %d\n\t\torbit_angle = { min = 0 max = 360 }\n", cleanName(body.Name), body.Type, body.Size, step)
		if body.Ring {
			b.WriteString("\t\thas_ring = yes\n")
		}
		for _, m := range body.Moons {
			b.WriteString("\n\t\tmoon = {\n")
			fmt.Fprintf(&b, "\t\t\tname = \"NAME_%s\"\n\t\t\tclass = \"%s\"\n\t\t\tsize = %d\n\t\t\torbit_distance = %s\n\t\t\torbit_angle = { min = 0 max = 360 }\n", cleanName(m.Name), m.Type, m.Size, fmtJSFloat(m.Dist))
			for _, sm := range m.Moons {
				b.WriteString("\n\t\t\tmoon = {\n")
				fmt.Fprintf(&b, "\t\t\t\tname = \"NAME_%s\"\n\t\t\t\tclass = \"%s\"\n\t\t\t\tsize = %d\n\t\t\t\torbit_distance = %s\n\t\t\t\torbit_angle = { min = 0 max = 360 }\n\t\t\t}\n", cleanName(sm.Name), sm.Type, sm.Size, fmtJSFloat(sm.Dist))
			}
			b.WriteString("\t\t}\n")
		}
		b.WriteString("\t}\n\n")
	}
	b.WriteByte('}')
	return b.String()
}

// PresetsCatalog bundles the built-in Architect presets, initial galaxy graph, and class metadata.
type PresetsCatalog struct {
	Systems        map[string]ArchitectSystem `json:"systems"`
	GalaxySystems  []GalaxySystemNode         `json:"galaxySystems"`
	Hyperlanes     []Hyperlane                `json:"hyperlanes"`
	ClassColors    map[string]string          `json:"classColors"`
	CelestialClass []CelestialClassMeta       `json:"celestialClasses"`
}

// DefaultPresetsCatalog returns the 12 iconic preset systems and 16-node Local Bubble galaxy graph.
func DefaultPresetsCatalog() PresetsCatalog {
	sc := DefaultScaling()
	presets := map[string]ArchitectSystem{
		"sol": {
			ID: "sol_system_initializer", GalaxyID: "sol", Hierarchy: "single", Scaling: sc,
			Star:  StarConfig{Name: "Sol", Class: "pc_g_star", Size: 30},
			Star2: &StarConfig{Name: "Companion B", Class: "pc_k_star", Size: 20, Dist: 14},
			Bodies: []CelestialBody{
				{ID: "b1", Name: "Mercury", SMA: 0.387, Type: "pc_barren", Size: 14, Speed: 1.6},
				{ID: "b2", Name: "Venus", SMA: 0.723, Type: "pc_toxic", Size: 18, Speed: 1.2},
				{ID: "b3", Name: "Earth", SMA: 1.0, Type: "pc_continental", Size: 19, Speed: 1.0, Moons: []CelestialMoon{{ID: "m1", Name: "Luna", Type: "pc_barren_cold", Size: 8, Dist: 3.5}}},
				{ID: "b4", Name: "Mars", SMA: 1.524, Type: "pc_desert", Size: 16, Speed: 0.8, Moons: []CelestialMoon{{ID: "m2", Name: "Phobos", Type: "pc_barren_cold", Size: 5, Dist: 2.2}, {ID: "m3", Name: "Deimos", Type: "pc_barren_cold", Size: 4, Dist: 3.6}}},
				{ID: "b5", Name: "Main Asteroid Belt", SMA: 2.7, Type: "belt", Size: 4, Speed: 0.5},
				{ID: "b6", Name: "Jupiter", SMA: 5.204, Type: "pc_gas_giant", Size: 40, Speed: 0.4, Ring: true, Moons: []CelestialMoon{
					{ID: "m4", Name: "Io", Type: "pc_molten", Size: 8, Dist: 3.2},
					{ID: "m5", Name: "Europa", Type: "pc_frozen", Size: 7, Dist: 4.8},
					{ID: "m6", Name: "Ganymede", Type: "pc_frozen", Size: 11, Dist: 6.5},
					{ID: "m7", Name: "Callisto", Type: "pc_barren_cold", Size: 10, Dist: 8.5},
				}},
				{ID: "b7", Name: "Saturn", SMA: 9.582, Type: "pc_gas_giant", Size: 36, Speed: 0.3, Ring: true, Moons: []CelestialMoon{
					{ID: "m8", Name: "Titan", Type: "pc_toxic", Size: 10, Dist: 5.0, Moons: []CelestialSubMoon{{ID: "sm1", Name: "Titan Sub-Probe Alpha", Type: "pc_barren_cold", Size: 3, Dist: 2.0}}},
					{ID: "m9", Name: "Enceladus", Type: "pc_frozen", Size: 6, Dist: 3.0},
				}},
				{ID: "b8", Name: "Uranus", SMA: 19.2, Type: "pc_ice_giant", Size: 28, Speed: 0.22, Ring: true},
				{ID: "b9", Name: "Neptune", SMA: 30.05, Type: "pc_ice_giant", Size: 28, Speed: 0.18, Moons: []CelestialMoon{{ID: "m10", Name: "Triton", Type: "pc_frozen", Size: 8, Dist: 4.2}}},
				{ID: "b10", Name: "Kuiper Belt Ring", SMA: 39.5, Type: "belt", Size: 5, Speed: 0.12},
			},
		},
		"alphacentauri": {
			ID: "alpha_centauri_system_initializer", GalaxyID: "alphacentauri", Hierarchy: "circumbinary", Scaling: sc,
			Star:  StarConfig{Name: "α Centauri A (Rigil Kentaurus)", Class: "pc_g_star", Size: 30},
			Star2: &StarConfig{Name: "α Centauri B (Toliman)", Class: "pc_k_star", Size: 24, Dist: 16},
			Bodies: []CelestialBody{
				{ID: "ac1", Name: "Inner Circumbinary Dust", SMA: 1.25, Type: "belt", Size: 3, Speed: 1.3},
				{ID: "ac2", Name: "Centauri Primary I", SMA: 2.15, Type: "pc_desert", Size: 17, Speed: 1.0},
				{ID: "ac3", Name: "Centauri Habitable Prime", SMA: 3.4, Type: "pc_continental", Size: 21, Speed: 0.8, Moons: []CelestialMoon{{ID: "acm1", Name: "Chiron", Type: "pc_barren_cold", Size: 7, Dist: 3.8}}},
				{ID: "ac4", Name: "Proxima Centauri (Companion)", SMA: 26.0, Type: "pc_m_star", Size: 16, Speed: 0.22, Moons: []CelestialMoon{{ID: "pm1", Name: "Proxima b", Type: "pc_ocean", Size: 18, Dist: 3.5}, {ID: "pm2", Name: "Proxima d", Type: "pc_molten", Size: 13, Dist: 2.0}}},
			},
		},
		"sirius": {
			ID: "sirius_system_initializer", GalaxyID: "sirius", Hierarchy: "s_type_binary", Scaling: sc,
			Star:  StarConfig{Name: "Sirius A", Class: "pc_a_star", Size: 34},
			Star2: &StarConfig{Name: "Sirius B (White Dwarf)", Class: "pc_white_dwarf", Size: 14, Dist: 14},
			Bodies: []CelestialBody{
				{ID: "s1", Name: "Inner Ash Belt", SMA: 0.85, Type: "belt", Size: 4, Speed: 1.4},
				{ID: "s2", Name: "Sirius Ab", SMA: 1.85, Type: "pc_desert", Size: 17, Speed: 1.1},
				{ID: "s3", Name: "Sirius Ac", SMA: 3.1, Type: "pc_continental", Size: 20, Speed: 0.85, Moons: []CelestialMoon{{ID: "sm_m1", Name: "Sirius Ac I", Type: "pc_barren_cold", Size: 7, Dist: 5}}},
				{ID: "s4", Name: "Sirius Ad", SMA: 4.9, Type: "pc_barren", Size: 14, Speed: 0.65},
				{ID: "s5", Name: "Sirius B (The Pup)", SMA: 19.8, Type: "pc_white_dwarf", Size: 16, Speed: 0.28, Moons: []CelestialMoon{{ID: "sm_m2", Name: "Graveyard Remnants", Type: "pc_barren_cold", Size: 6, Dist: 4}}},
			},
		},
		"procyon": {
			ID: "procyon_system_initializer", GalaxyID: "procyon", Hierarchy: "s_type_binary", Scaling: sc,
			Star:  StarConfig{Name: "Procyon A", Class: "pc_f_star", Size: 32},
			Star2: &StarConfig{Name: "Procyon B", Class: "pc_white_dwarf", Size: 13, Dist: 14},
			Bodies: []CelestialBody{
				{ID: "pr1", Name: "Procyon Ab", SMA: 0.42, Type: "pc_molten", Size: 14, Speed: 1.55},
				{ID: "pr2", Name: "Procyon Ac", SMA: 0.88, Type: "pc_barren", Size: 17, Speed: 1.15},
				{ID: "pr3", Name: "Procyon Ad", SMA: 1.65, Type: "pc_toxic", Size: 19, Speed: 0.85},
				{ID: "pr4", Name: "Procyon B", SMA: 15.0, Type: "pc_white_dwarf", Size: 14, Speed: 0.3},
			},
		},
		"epsiloneridani": {
			ID: "epsilon_eridani_initializer", GalaxyID: "epsiloneridani", Hierarchy: "single", Scaling: sc,
			Star: StarConfig{Name: "Epsilon Eridani", Class: "pc_k_star", Size: 26},
			Bodies: []CelestialBody{
				{ID: "ee1", Name: "Epsilon Eridani I", SMA: 0.28, Type: "pc_molten", Size: 13, Speed: 1.75},
				{ID: "ee2", Name: "Epsilon Eridani II", SMA: 0.58, Type: "pc_arid", Size: 17, Speed: 1.25},
				{ID: "ee3", Name: "Inner Warm Asteroid Belt", SMA: 3.0, Type: "belt", Size: 4, Speed: 0.6},
				{ID: "ee4", Name: "AEgir (b)", SMA: 3.48, Type: "pc_gas_giant", Size: 38, Speed: 0.52, Ring: true},
			},
		},
		"gliese667": {
			ID: "gliese_667_initializer", GalaxyID: "gliese667", Hierarchy: "circumbinary", Scaling: sc,
			Star:  StarConfig{Name: "Gliese 667 A", Class: "pc_k_star", Size: 25},
			Star2: &StarConfig{Name: "Gliese 667 B", Class: "pc_k_star", Size: 23, Dist: 14},
			Bodies: []CelestialBody{
				{ID: "g1", Name: "Circumbinary Dust Belt", SMA: 22.0, Type: "belt", Size: 4, Speed: 0.22},
				{ID: "g2", Name: "Gliese 667 C", SMA: 52.0, Type: "pc_m_star", Size: 16, Speed: 0.08, Moons: []CelestialMoon{{ID: "gm1", Name: "Gliese 667 Cb", Type: "pc_molten", Size: 14, Dist: 4.5}, {ID: "gm2", Name: "Gliese 667 Cc (Super-Earth)", Type: "pc_continental", Size: 18, Dist: 3.0}}},
			},
		},
		"castor": {
			ID: "castor_system_initializer", GalaxyID: "castor", Hierarchy: "single", Scaling: SystemScaling{Scale: 45, Exponent: 0.667, Offset: 0},
			Star: StarConfig{Name: "Castor Aa", Class: "pc_a_star", Size: 32},
			Bodies: []CelestialBody{
				{ID: "c1", Name: "Castor Ab", SMA: 0.12, Type: "pc_m_star", Size: 12, Speed: 2.8},
				{ID: "c2", Name: "Castor B", SMA: 24.5, Type: "pc_a_star", Size: 30, Speed: 0.2, Moons: []CelestialMoon{{ID: "c2m", Name: "Castor Bb", Type: "pc_m_star", Size: 11, Dist: 4.0}}},
				{ID: "c3", Name: "Castor C (YY Gem)", SMA: 56.0, Type: "pc_m_star", Size: 15, Speed: 0.07, Moons: []CelestialMoon{{ID: "c3m", Name: "YY Geminorum B", Type: "pc_m_star", Size: 14, Dist: 3.5}}},
			},
		},
		"arcturus": {
			ID: "arcturus_system_initializer", GalaxyID: "arcturus", Hierarchy: "single", Scaling: SystemScaling{Scale: 45, Exponent: 0.667, Offset: 0},
			Star: StarConfig{Name: "Arcturus", Class: "pc_k_star", Size: 42},
			Bodies: []CelestialBody{
				{ID: "ar1", Name: "Engulfment Rim", SMA: 0.35, Type: "belt", Size: 4, Speed: 2.2},
				{ID: "ar2", Name: "Arcturus b", SMA: 1.1, Type: "pc_molten", Size: 12, Speed: 1.4},
				{ID: "ar3", Name: "Arcturus e (Sanctuary)", SMA: 13.2, Type: "pc_continental", Size: 22, Speed: 0.42},
			},
		},
		"kepler90": {
			ID: "kepler_90_initializer", GalaxyID: "kepler90", Hierarchy: "single", Scaling: SystemScaling{Scale: 80, Exponent: 0.75, Offset: 5},
			Star: StarConfig{Name: "Kepler-90", Class: "pc_g_star", Size: 30},
			Bodies: []CelestialBody{
				{ID: "k1", Name: "Kepler-90b", SMA: 0.074, Type: "pc_molten", Size: 16, Speed: 2.5},
				{ID: "k2", Name: "Kepler-90c", SMA: 0.089, Type: "pc_molten", Size: 16, Speed: 2.3},
				{ID: "k3", Name: "Kepler-90i", SMA: 0.123, Type: "pc_toxic", Size: 16, Speed: 2.0},
				{ID: "k4", Name: "Kepler-90d", SMA: 0.32, Type: "pc_continental", Size: 23, Speed: 1.4},
				{ID: "k5", Name: "Kepler-90e", SMA: 0.42, Type: "pc_continental", Size: 22, Speed: 1.2},
				{ID: "k6", Name: "Kepler-90f", SMA: 0.48, Type: "pc_ocean", Size: 23, Speed: 1.1},
				{ID: "k7", Name: "Kepler-90g", SMA: 0.71, Type: "pc_gas_giant", Size: 36, Speed: 0.9, Ring: true},
				{ID: "k8", Name: "Kepler-90h", SMA: 1.01, Type: "pc_gas_giant", Size: 42, Speed: 0.7},
			},
		},
		"trappist1": {
			ID: "trappist1_system_initializer", GalaxyID: "trappist1", Hierarchy: "single", Scaling: SystemScaling{Scale: 200, Exponent: 1.0, Offset: 10},
			Star: StarConfig{Name: "TRAPPIST-1", Class: "pc_m_star", Size: 14},
			Bodies: []CelestialBody{
				{ID: "t1", Name: "TRAPPIST-1b", SMA: 0.0115, Type: "pc_molten", Size: 19, Speed: 2.2},
				{ID: "t2", Name: "TRAPPIST-1c", SMA: 0.0158, Type: "pc_barren", Size: 19, Speed: 1.8},
				{ID: "t3", Name: "TRAPPIST-1d", SMA: 0.0223, Type: "pc_continental", Size: 17, Speed: 1.4},
				{ID: "t4", Name: "TRAPPIST-1e (Earth-like)", SMA: 0.0293, Type: "pc_continental", Size: 18, Speed: 1.1},
				{ID: "t5", Name: "TRAPPIST-1f", SMA: 0.0385, Type: "pc_frozen", Size: 18, Speed: 0.9},
				{ID: "t6", Name: "TRAPPIST-1g", SMA: 0.0469, Type: "pc_frozen", Size: 19, Speed: 0.7},
			},
		},
		"denebola": {
			ID: "denebola_system_initializer", GalaxyID: "denebola", Hierarchy: "single", Scaling: sc,
			Star: StarConfig{Name: "Denebola", Class: "pc_a_star", Size: 32},
			Bodies: []CelestialBody{
				{ID: "d1", Name: "Scorched Dust Ring", SMA: 0.6, Type: "belt", Size: 4, Speed: 1.5},
				{ID: "d2", Name: "Unity", SMA: 2.65, Type: "pc_continental", Size: 20, Speed: 0.7},
				{ID: "d3", Name: "Debris Belt", SMA: 8.0, Type: "belt", Size: 5, Speed: 0.4},
				{ID: "d4", Name: "Outer Giant", SMA: 18.0, Type: "pc_gas_giant", Size: 36, Speed: 0.2},
			},
		},
		"sgra": {
			ID: "sagittarius_a_star_initializer", GalaxyID: "sgra", Hierarchy: "single", Scaling: SystemScaling{Scale: 35, Exponent: 0.6, Offset: 15},
			Star: StarConfig{Name: "Sagittarius A*", Class: "pc_black_hole", Size: 48},
			Bodies: []CelestialBody{
				{ID: "sg1", Name: "Relativistic Accretion Ring", SMA: 0.45, Type: "belt", Size: 6, Speed: 3.5},
				{ID: "sg2", Name: "S2 Stellar Tracer", SMA: 4.8, Type: "pc_b_star", Size: 24, Speed: 1.2},
				{ID: "sg3", Name: "X-Ray Pulsar Beacon", SMA: 12.0, Type: "pc_neutron_star", Size: 16, Speed: 0.8},
				{ID: "sg4", Name: "Tidal Disruption Cloud", SMA: 28.0, Type: "belt", Size: 5, Speed: 0.35},
			},
		},
	}

	galaxySystems := []GalaxySystemNode{
		{ID: "sgra", Name: "Sagittarius A*", X: 0, Y: 0, Z: 0, PresetKey: ptrString("sgra"), Desc: "Galactic Center Supermassive Core", Stars: []GalaxyStarNode{{DX: 0, DY: 0, DZ: 0, Class: "pc_black_hole", Size: 5.5, IsCenter: true}}},
		{ID: "sol", Name: "Sol", X: -160, Y: 190, Z: 12, PresetKey: ptrString("sol"), Desc: "Solar Core System (8 Planets)", Stars: []GalaxyStarNode{{DX: 0, DY: 0, DZ: 0, Class: "pc_g_star", Size: 3.4}}},
		{ID: "alphacentauri", Name: "α Centauri", X: -148, Y: 202, Z: 10, PresetKey: ptrString("alphacentauri"), Desc: "Trinary System (G2V + K1V + M5.5V)", Stars: ComputeClusterGeometry([]string{"pc_g_star", "pc_k_star", "pc_m_star"})},
		{ID: "sirius", Name: "Sirius", X: -178, Y: 172, Z: -8, PresetKey: ptrString("sirius"), Desc: "Binary Star (A0V + DA2 White Dwarf)", Stars: ComputeClusterGeometry([]string{"pc_a_star", "pc_white_dwarf"})},
		{ID: "procyon", Name: "Procyon", X: -136, Y: 176, Z: 15, PresetKey: ptrString("procyon"), Desc: "Binary Star (F5IV Subgiant + White Dwarf)", Stars: ComputeClusterGeometry([]string{"pc_f_star", "pc_white_dwarf"})},
		{ID: "epsiloneridani", Name: "ε Eridani", X: -190, Y: 215, Z: -18, PresetKey: ptrString("epsiloneridani"), Desc: "Active K2V Orange Dwarf + Asteroid Rings", Stars: ComputeClusterGeometry([]string{"pc_k_star"})},
		{ID: "gliese667", Name: "Gliese 667", X: -110, Y: 130, Z: 22, PresetKey: ptrString("gliese667"), Desc: "Trinary System (K3V + K5V + M1.5V)", Stars: ComputeClusterGeometry([]string{"pc_k_star", "pc_k_star", "pc_m_star"})},
		{ID: "castor", Name: "Castor", X: -210, Y: 140, Z: -12, PresetKey: ptrString("castor"), Desc: "Sextuple System (Castor A+B+C)", Stars: ComputeClusterGeometry([]string{"pc_a_star", "pc_a_star", "pc_m_star", "pc_m_star", "pc_m_star", "pc_m_star"})},
		{ID: "arcturus", Name: "Arcturus", X: -90, Y: 250, Z: 35, PresetKey: ptrString("arcturus"), Desc: "K1.5III Swollen Orange Giant", Stars: ComputeClusterGeometry([]string{"pc_k_star"})},
		{ID: "kepler90", Name: "Kepler-90", X: -260, Y: 70, Z: -25, PresetKey: ptrString("kepler90"), Desc: "8-Planet Resonant Solar Analog", Stars: ComputeClusterGeometry([]string{"pc_g_star"})},
		{ID: "trappist1", Name: "TRAPPIST-1", X: -230, Y: 260, Z: -15, PresetKey: ptrString("trappist1"), Desc: "Ultra-Cool M-Dwarf (7 Terrestrial Worlds)", Stars: ComputeClusterGeometry([]string{"pc_m_star"})},
		{ID: "denebola", Name: "Denebola", X: -60, Y: 290, Z: 28, PresetKey: ptrString("denebola"), Desc: "A3V Debris Disk Star", Stars: ComputeClusterGeometry([]string{"pc_a_star"})},
		{ID: "vega", Name: "Vega", X: -30, Y: 190, Z: 14, PresetKey: nil, Desc: "Luminous A0V Standard Star", Stars: ComputeClusterGeometry([]string{"pc_a_star"})},
		{ID: "altair", Name: "Altair", X: 20, Y: 160, Z: -10, PresetKey: nil, Desc: "Rapid Rotator (A7V)", Stars: ComputeClusterGeometry([]string{"pc_a_star"})},
		{ID: "barnard", Name: "Barnard's Star", X: -164, Y: 197, Z: 8, PresetKey: nil, Desc: "High Proper Motion M4V Red Dwarf", Stars: ComputeClusterGeometry([]string{"pc_m_star"})},
		{ID: "alnitak", Name: "Alnitak", X: -280, Y: 310, Z: -40, PresetKey: nil, Desc: "O9.7Ib Massive Blue Supergiant Binary", Stars: ComputeClusterGeometry([]string{"pc_b_star", "pc_b_star"})},
	}

	hyperlanes := []Hyperlane{
		{"sol", "alphacentauri"}, {"sol", "sirius"}, {"sol", "procyon"}, {"sol", "epsiloneridani"},
		{"alphacentauri", "barnard"}, {"barnard", "sol"}, {"sirius", "castor"}, {"procyon", "arcturus"},
		{"arcturus", "denebola"}, {"epsiloneridani", "trappist1"}, {"castor", "kepler90"}, {"kepler90", "alnitak"},
		{"trappist1", "alnitak"}, {"gliese667", "vega"}, {"vega", "altair"}, {"gliese667", "sgra"}, {"procyon", "gliese667"},
	}

	return PresetsCatalog{
		Systems:        presets,
		GalaxySystems:  galaxySystems,
		Hyperlanes:     hyperlanes,
		ClassColors:    ArchitectClassColors(),
		CelestialClass: CelestialClasses(),
	}
}
