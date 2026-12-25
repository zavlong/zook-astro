package xenobiology

import "fmt"

func multicellularFloraArchetypes(g, pBar float64) []floraArchetypeConfig {
	partA := multicellularFloraArchetypesA(g, pBar)
	partB := multicellularFloraArchetypesB()
	out := make([]floraArchetypeConfig, 0, len(partA)+len(partB))
	out = append(out, partA...)
	out = append(out, partB...)
	return out
}

func multicellularFloraArchetypesA(g, pBar float64) []floraArchetypeConfig {
	treeForm := "Arborescent Vascular Canopy Tree"
	treeH := 22.0
	treeS := 9.0
	if g < 0.6 {
		treeForm = "Towering Low-Gravity Mega-Canopy"
		treeH = 48.0
		treeS = 16.0
	} else if g > 1.4 {
		treeForm = "Buttressed Ground-Hug Canopy"
		treeH = 4.2
		treeS = 7.5
	}

	treeRepro := "Hydro-pneumatic spore capsules dispersed on seasonal trade winds"
	if pBar > 2.5 {
		treeRepro = "Buoyant aeroplanktonic seed-balloons riding dense air currents"
	} else if pBar < 0.4 {
		treeRepro = "Explosive ballistic dehiscence launching hardened seed-casings"
	}

	treeAdapt1 := "Thick fibrous trunk buttressing supporting heavy upper canopy boughs"
	if g > 1.2 {
		treeAdapt1 = "Broad buttressed base and dense fibrous stipe supporting high lateral load"
	} else if g < 0.7 {
		treeAdapt1 = "Slender, towering trunk architecture taking advantage of low gravity"
	}

	treeAdapt3 := "Waxy outer cuticle minimizing transpiration moisture loss"
	if pBar > 2.0 {
		treeAdapt3 = "Aerodynamic cuticular flutes resisting dense atmospheric wind shear"
	}

	return []floraArchetypeConfig{
		// 1. Dominant Arboreal / High Canopy Tree
		{
			formCategory: PlantFormTree,
			growthForm:   treeForm,
			habitatType:  "land",
			baseHeightM:  treeH,
			baseSpreadM:  treeS,
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 5, name: "Temperate Continental Basin"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 12},
			reproductionMethod: treeRepro,
			fieldNote:          func(b string) string { return fmt.Sprintf("Forms expansive forest canopies across %s, supporting heavy upper foliage with deep anchoring root networks.", b) },
			adaptations: []string{
				treeAdapt1,
				"Layered horizontal foliage tiers maximizing diffuse light capture",
				treeAdapt3,
			},
		},
		// 2. Understory Frond / Shrub
		{
			formCategory: PlantFormFrond,
			growthForm:   "Broadleaf Siphon-Frond Understory Shrub",
			habitatType:  "land",
			baseHeightM:  2.8,
			baseSpreadM:  2.2,
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 5, name: "Temperate Continental Basin"},
				{id: 3, name: "Coastal Alluvial Basin"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 6},
			reproductionMethod: "Hydraulic siphon-gametes released in riparian humidity",
			fieldNote:          func(b string) string { return fmt.Sprintf("A shade-tolerant understory shrub widespread in %s, colonizing forest floors through creeping root systems.", b) },
			adaptations: []string{
				"Broad, high-surface-area fronds capturing filtered understory light",
				"Subterranean rhizome network sharing water and nutrients across colonies",
				"Bio-synthetic alkaloids protecting tender foliage from micro-herbivores",
			},
		},
		// 3. Resilient Ground Cover / Succulent Cushion
		{
			formCategory: PlantFormCushion,
			growthForm:   "Succulent Cushion-Dome Lithophyte",
			habitatType:  "land",
			baseHeightM:  0.45,
			baseSpreadM:  1.8,
			nativeBiomes: []biomeRef{
				{id: 9, name: "Arid Steppe / Scrub"},
				{id: 11, name: "High Plateau / Badlands"},
				{id: 10, name: "Hyper-Arid Dunes / Desert"},
			},
			compatibleBiomeIDs: []int{9, 10, 11, 16},
			reproductionMethod: "Creeping clonal runners with subterranean nutrient corms",
			fieldNote:          func(b string) string { return fmt.Sprintf("Compact, dome-shaped succulent thriving on rocky outcrops and arid plains in %s.", b) },
			adaptations: []string{
				"Geometric cushion dome minimizing thermal stress and moisture loss",
				"Acid-secreting root hairs extracting mineral nutrients from silicate bedrock",
				"Internal water-storage tissue maintaining turgor through extended droughts",
			},
		},
		// 4. Boreal / Cold Plateau Needle-Fern
		{
			formCategory: PlantFormSpire,
			growthForm:   "Spire Needle-Fern / Columnar Autotroph",
			habitatType:  "land",
			baseHeightM:  11.0,
			baseSpreadM:  2.8,
			nativeBiomes: []biomeRef{
				{id: 6, name: "High-Latitude Rocky Steppe"},
				{id: 7, name: "Tundra / Permafrost"},
			},
			compatibleBiomeIDs: []int{6, 7, 12, 13},
			reproductionMethod: "Hardened cryo-dormant spore nodules buried in permafrost",
			fieldNote:          func(b string) string { return fmt.Sprintf("Tall columnar autotroph inhabiting cold taiga and permafrost in %s, built to shed heavy precipitation.", b) },
			adaptations: []string{
				"Glycerol-based antifreeze metabolites preventing intra-cellular ice damage",
				"Narrow spire silhouette shedding accumulated snow and frozen precipitation",
				"Resin-coated needle cuticle resisting frostbite and drying winds",
			},
		},
		// 5. Pioneer Mat Lichen
		{
			formCategory: PlantFormMat,
			growthForm:   "Symbiotic Crust-Lichen & Biofilm Carpet",
			habitatType:  "land",
			baseHeightM:  0.08,
			baseSpreadM:  3.5,
			nativeBiomes: []biomeRef{
				{id: 16, name: "Regolith Impact Craterlands"},
				{id: 6, name: "High-Latitude Rocky Steppe"},
				{id: 11, name: "High Plateau / Badlands"},
			},
			compatibleBiomeIDs: []int{6, 9, 11, 16},
			reproductionMethod: "Direct fragmentation and desiccated windborne soredia dust",
			fieldNote:          func(b string) string { return fmt.Sprintf("Resilient ground-hugging lichen carpeting exposed rock and regolith in %s, establishing early organic soil.", b) },
			adaptations: []string{
				"Radiation-repair enzymes buffering intense solar and cosmic radiation",
				"Anhydrobiotic dormancy allowing decades-long survival in drought conditions",
				"Direct atmospheric moisture adsorption without requiring liquid surface water",
			},
		},
		// 6. Coastal / Marine Pelagic Kelp
		{
			formCategory: PlantFormKelp,
			growthForm:   "Pelagic Marine Siphon-Kelp Reef",
			habitatType:  "aquatic",
			baseHeightM:  18.0,
			baseSpreadM:  6.0,
			nativeBiomes: []biomeRef{
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Bioluminescent flagellated gametes released during planetary spring tides",
			fieldNote:          func(b string) string { return fmt.Sprintf("Large submerged kelp forming dense floating meadows and coastal reefs throughout %s.", b) },
			adaptations: []string{
				"Internal gas bladders keeping photosynthetic fronds buoyant in surface waters",
				"Elastic hydraulic stipe dissipating high-energy coastal wave turbulence",
				"Active cellular filtration concentrating trace dissolved minerals from seawater",
			},
		},
		// 7. Floating Sargassum-like Pelagic Raft
		{
			formCategory: PlantFormMat,
			growthForm:   "Pelagic Floating Kelp-Raft & Surface Canopy",
			habitatType:  "aquatic",
			baseHeightM:  0.8,
			baseSpreadM:  14.0,
			nativeBiomes: []biomeRef{
				{id: 1, name: "Deep Ocean"},
				{id: 23, name: "Algal Sea"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Vegetative thallus fragmentation drifting along global ocean gyres",
			fieldNote:          func(b string) string { return fmt.Sprintf("Expansive free-floating macro-algal rafts drifting across open ocean gyres in %s, forming floating canopy ecosystems.", b) },
			adaptations: []string{
				"Pneumatic lipid-vacuole rafts maintaining vast surface canopies on open seas",
				"Intertwined branching thalli resisting oceanic shear and storm swells",
				"Foliar salt-excretion pores preventing mineral crust crystallization",
			},
		},
		// 8. Abyssal Hydrothermal Vent Chemotroph
		{
			formCategory: PlantFormSpire,
			growthForm:   "Abyssal Chalcogenide Chimney-Lichen",
			habitatType:  "aquatic",
			baseHeightM:  3.2,
			baseSpreadM:  1.1,
			nativeBiomes: []biomeRef{
				{id: 0, name: "Abyssal Trench"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{0, 1},
			reproductionMethod: "Thermal plume convective spore dispersers triggering along rift fissures",
			fieldNote:          func(b string) string { return fmt.Sprintf("Mineralized chimney autotroph colonizing seafloor hydrothermal vents and tectonic rifts in %s.", b) },
			adaptations: []string{
				"Chemosynthetic sulfur and iron oxidation producing metabolic energy in pitch blackness",
				"Thermophilic proteins stable in superheated vent effluent",
				"Heavy pyritic mineral sleeve withstanding crushing abyssal hydrostatic pressure",
			},
		},
		// 9. Floating Tendril-Ribbon Hydrophyte
		{
			formCategory: PlantFormKelp,
			growthForm:   "Pelagic Tendril-Ribbon Hydrophyte",
			habitatType:  "aquatic",
			baseHeightM:  28.0,
			baseSpreadM:  4.5,
			nativeBiomes: []biomeRef{
				{id: 1, name: "Deep Ocean"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Pelagic zoospore swarms drifting on deep photic currents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Immense trailing ribbons floating through oceanic photic currents in %s, trailing dozens of meters below the surface.", b) },
			adaptations: []string{
				"Ultra-flexible collagenous stipes trailing in ocean currents without snapping",
				"Bioluminescent warning flashes deterring deep pelagic herbivores",
				"High-efficiency diffuse light-harvesting complexes tuned to deep photic layers",
			},
		},
		// 10. Sub-Ice Cryophilic Hanging Frond
		{
			formCategory: PlantFormFrond,
			growthForm:   "Sub-Ice Cryophilic Hanging Frond",
			habitatType:  "aquatic",
			baseHeightM:  2.4,
			baseSpreadM:  3.0,
			nativeBiomes: []biomeRef{
				{id: 8, name: "Polar Glacial Ice"},
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{8, 1, 2, 21},
			reproductionMethod: "Sub-ice micro-spores carried on frigid sub-glacial currents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Inverted photosynthetic frond anchoring to the underside of polar sea ice and ice shelves in %s.", b) },
			adaptations: []string{
				"Holdfast organ anchoring directly into sub-ice micro-brine channels",
				"Concentrated polyol and glycerol sap preventing tissue freeze-lysis",
				"Extremely sensitive low-light pigments capturing weak solar rays filtered through sea ice",
			},
		},
		// 11. Pelagic Floating Bulb-Cushion
		{
			formCategory: PlantFormCushion,
			growthForm:   "Pelagic Floating Bulb-Cushion",
			habitatType:  "aquatic",
			baseHeightM:  0.6,
			baseSpreadM:  1.8,
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Budding buoyant daughter spherules detached by surface wave action",
			fieldNote:          func(b string) string { return fmt.Sprintf("Buoyant globular colonies clustering into floating mats across tropical surface currents in %s.", b) },
			adaptations: []string{
				"Cellular hydrocarbon-filled chambers providing persistent surface buoyancy",
				"Hydrophobic outer membrane shedding excess water to maximize sunlight exposure",
				"Symbiotic nitrogen-fixing bacteria embedded in internal fibrous chambers",
			},
		},
		// 12. Benthic Marine Siphon-Fan
		{
			formCategory: PlantFormFrond,
			growthForm:   "Benthic Marine Siphon-Fan",
			habitatType:  "aquatic",
			baseHeightM:  3.5,
			baseSpreadM:  2.8,
			nativeBiomes: []biomeRef{
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Planktonic flagellated gametes released during planetary spring tides",
			fieldNote:          func(b string) string { return fmt.Sprintf("Fan-shaped benthic autotroph anchored to submerged rocks and continental shallows across %s.", b) },
			adaptations: []string{
				"Perforated flabellum blade allowing tidal water flow without detachment",
				"Calcified base anchoring securely into marine bedrock and reefs",
				"Elastic siphon tubules channeling nutrient-rich bottom currents",
			},
		},
	}
}
