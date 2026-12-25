package xenobiology

import "fmt"

func multicellularFloraArchetypesB() []floraArchetypeConfig {
	return []floraArchetypeConfig{
		// 13. Wetland Alluvial Mangrove / Siphon-Reef
		{
			formCategory: PlantFormFrond,
			growthForm:   "Alluvial Stilt-Frond & Pneumatophore Shrub",
			habitatType:  "amphibious",
			baseHeightM:  5.5,
			baseSpreadM:  4.0,
			nativeBiomes: []biomeRef{
				{id: 3, name: "Coastal Alluvial Basin"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{2, 3},
			reproductionMethod: "Viviparous hydrochorous propagules drifting on estuary tides",
			fieldNote:          func(b string) string { return fmt.Sprintf("Stilt-rooted shoreline shrub stabilizing tidal mudflats and coastal estuaries in %s.", b) },
			adaptations: []string{
				"Aerial breathing roots (pneumatophores) exchanging gases above waterlogged mud",
				"Foliar salt-excretion glands purging excess minerals",
				"Interlocking stilt-root matrix preventing shoreline sediment erosion",
			},
		},
		// 14. Volcanic Caldera Chemosynthetic Spire
		{
			formCategory: PlantFormSpire,
			growthForm:   "Chemosynthetic Chalcogenide Chimney-Lichen",
			habitatType:  "land",
			baseHeightM:  1.4,
			baseSpreadM:  0.9,
			nativeBiomes: []biomeRef{
				{id: 14, name: "Basalt Volcanic Crust"},
				{id: 15, name: "Active Lava Caldera & Fissure"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Thermal plume convective spore dispersers triggering upon basalt fracturing",
			fieldNote:          func(b string) string { return fmt.Sprintf("Chemosynthetic spire growing directly around geothermal vents and volcanic fissures in %s.", b) },
			adaptations: []string{
				"Thermophilic chaperone proteins remaining stable up to 395 Kelvin",
				"Chemosynthetic sulfur oxidation producing metabolic energy without light",
				"Vitreous silica outer sleeve shielding tissues from acidic volcanic fumes",
			},
		},
		// 15. Cryotectonic Ice-Frond Lithophyte
		{
			formCategory: PlantFormFrond,
			growthForm:   "Cryotectonic Ice-Fissure Siphon-Frond",
			habitatType:  "land",
			baseHeightM:  1.8,
			baseSpreadM:  2.4,
			nativeBiomes: []biomeRef{
				{id: 21, name: "Cryotectonic Ice Fissure (Linea)"},
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Sub-ice cryo-spore extrusion along tectonic stress lines",
			fieldNote:          func(b string) string { return fmt.Sprintf("Anchors deep within frozen cryotectonic chasms across %s, tapping trace sub-surface geothermal vapor.", b) },
			adaptations: []string{
				"Concentrated glycerol-trehalose antifreeze sap remaining fluid at 80 Kelvin",
				"High-tensile fibrous holdfasts locking into cryogenic ice fissures",
				"Low-albedo foliage absorbing diffuse infrared thermal radiation from sub-surface vents",
			},
		},
		// 16. Nitrogen-Plains Cryo-Cushion
		{
			formCategory: PlantFormCushion,
			growthForm:   "Nitrogen-Pore Cryo-Succulent Cushion",
			habitatType:  "land",
			baseHeightM:  0.35,
			baseSpreadM:  1.6,
			nativeBiomes: []biomeRef{
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
				{id: 8, name: "Polar Glacial Ice"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Desiccated nitrogen-frost resistant cysts dispersed on cryo-wind updrafts",
			fieldNote:          func(b string) string { return fmt.Sprintf("Forms dense, frost-tolerant succulent domes across cryogenic plains in %s, insulated by micro-cellular gas pockets.", b) },
			adaptations: []string{
				"Cellular nitrogen-gas insulating chambers preventing core freeze-fracture",
				"Osmotic cryo-protectants maintaining membrane flexibility in liquid nitrogen",
				"Silica-reinforced exterior crust shedding drifting nitrogen snow",
			},
		},
		// 17. Sub-Zero Glacial Siphon-Spire
		{
			formCategory: PlantFormSpire,
			growthForm:   "Glacial Sublimation Siphon-Spire",
			habitatType:  "land",
			baseHeightM:  5.2,
			baseSpreadM:  1.2,
			nativeBiomes: []biomeRef{
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
				{id: 13, name: "Alpine Glacial Peaks"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 13},
			reproductionMethod: "Sublimation-triggered spore ejection propelled by expanding sub-ice gases",
			fieldNote:          func(b string) string { return fmt.Sprintf("Erect crystalline spire capturing ambient atmospheric sublimation vapors across frigid plains in %s.", b) },
			adaptations: []string{
				"Vitreous mineral flutes channeling ambient geothermal sublimation vapors",
				"Internal counter-current heat exchangers retaining central stalk warmth",
				"Hexagonal ice-crystal shedding architecture preventing structural collapse",
			},
		},
		// 18. Cryogenic Thallus-Mat
		{
			formCategory: PlantFormMat,
			growthForm:   "Cryogenic Nitrogen-Frost Crust-Lichen",
			habitatType:  "land",
			baseHeightM:  0.04,
			baseSpreadM:  4.8,
			nativeBiomes: []biomeRef{
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
				{id: 21, name: "Cryotectonic Ice Fissure (Linea)"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Cryo-fragmentation and drifting thallus scale dispersal",
			fieldNote:          func(b string) string { return fmt.Sprintf("Sprawling cryophilic lichen thallus encrusting nitrogen ice and fracture margins across %s.", b) },
			adaptations: []string{
				"Symbiotic cold-active algae and fungal hyphae sharing metabolic antifreeze",
				"Direct uptake of sublimating nitrogen and methane vapors",
				"Micro-adhesion thalli etching directly into solid water-ice bedrock",
			},
		},
		// 19. Creeping Tundra Permafrost-Frond
		{
			formCategory: PlantFormFrond,
			growthForm:   "Creeping Tundra Permafrost-Frond",
			habitatType:  "land",
			baseHeightM:  0.75,
			baseSpreadM:  1.9,
			nativeBiomes: []biomeRef{
				{id: 7, name: "Tundra / Permafrost"},
				{id: 6, name: "High-Latitude Rocky Steppe"},
			},
			compatibleBiomeIDs: []int{6, 7, 8, 13, 18, 21},
			reproductionMethod: "Subterranean permafrost runner rhizomes and cryogenic seeds",
			fieldNote:          func(b string) string { return fmt.Sprintf("Low-creeping woody shrub anchoring into frozen permafrost across %s, resisting severe glacial winds.", b) },
			adaptations: []string{
				"Prostrate mat growth habit hugging the ground beneath howling sub-zero blizzards",
				"Deep anchor taproots locking into permanently frozen ground",
				"Hairy cuticular pubescence trapping an insulating layer of still air",
			},
		},
		// 20. Vitreous Basalt Cushion-Lithophyte
		{
			formCategory: PlantFormCushion,
			growthForm:   "Vitreous Basalt Cushion-Lithophyte",
			habitatType:  "land",
			baseHeightM:  0.4,
			baseSpreadM:  1.2,
			nativeBiomes: []biomeRef{
				{id: 14, name: "Basalt Volcanic Crust"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Pyrophytic thermal spore pods bursting when exposed to lava radiant heat",
			fieldNote:          func(b string) string { return fmt.Sprintf("Heat-tolerant mineralized cushion adhering to warm basaltic volcanic rock in %s.", b) },
			adaptations: []string{
				"Heat-shock chaperone proteins preventing protein denaturation up to 385 Kelvin",
				"Fused silicate dermal scales deflecting falling volcanic cinders",
				"Direct chemosynthetic assimilation of volcanic mineral leachate",
			},
		},
		// 21. Pyritic Caldera Vapor-Spire
		{
			formCategory: PlantFormSpire,
			growthForm:   "Pyritic Caldera Vapor-Spire",
			habitatType:  "land",
			baseHeightM:  4.0,
			baseSpreadM:  1.0,
			nativeBiomes: []biomeRef{
				{id: 15, name: "Active Lava Caldera & Fissure"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Convective gas plume spore dispersal along active caldera vents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Towering mineralized chimney harvesting sulfurous volcanic exhalations around active calderas in %s.", b) },
			adaptations: []string{
				"Heavy pyrite and sulfur mineral sheath resisting boiling volcanic steam",
				"Endolithic vascular tubules filtering hydrogen sulfide from caldera vents",
				"Thermal gradient harvesting converting heat differentials into metabolic energy",
			},
		},
		// 22. Pyrophytic Basalt Ash-Fern
		{
			formCategory: PlantFormFrond,
			growthForm:   "Pyrophytic Basalt Ash-Fern",
			habitatType:  "land",
			baseHeightM:  1.6,
			baseSpreadM:  1.5,
			nativeBiomes: []biomeRef{
				{id: 14, name: "Basalt Volcanic Crust"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Heat-resistant dust spores rooting rapidly in fresh volcanic tephra",
			fieldNote:          func(b string) string { return fmt.Sprintf("Rapidly colonizes fresh mineral tephra and basaltic lava crusts in %s.", b) },
			adaptations: []string{
				"Silica-reinforced stipes standing erect in scorching volcanic ashfalls",
				"Rapid-germination root runners binding loose volcanic tephra into soil",
				"Acid-neutralizing sap buffering high sulfur dioxide levels",
			},
		},
		// 23. Columnar Taproot Desert Spire
		{
			formCategory: PlantFormSpire,
			growthForm:   "Columnar Taproot Desert Spire",
			habitatType:  "land",
			baseHeightM:  7.5,
			baseSpreadM:  1.5,
			nativeBiomes: []biomeRef{
				{id: 10, name: "Hyper-Arid Dunes / Desert"},
				{id: 9, name: "Arid Steppe / Scrub"},
			},
			compatibleBiomeIDs: []int{9, 10, 11, 16},
			reproductionMethod: "Windblown winged desert seeds carried on high thermal updrafts",
			fieldNote:          func(b string) string { return fmt.Sprintf("Towering succulent spire drilling deep taproots into arid bedrock throughout %s.", b) },
			adaptations: []string{
				"Vertical fluted column minimizing direct midday solar exposure",
				"Subterranean taproot drilling tens of meters to reach deep groundwater aquifers",
				"Dense mucilaginous water storage core buffering multi-year hyper-arid droughts",
			},
		},
		// 24. Silicate Impact-Glass Litho-Mat
		{
			formCategory: PlantFormMat,
			growthForm:   "Silicate Impact-Glass Litho-Mat",
			habitatType:  "land",
			baseHeightM:  0.05,
			baseSpreadM:  3.2,
			nativeBiomes: []biomeRef{
				{id: 16, name: "Regolith Impact Craterlands"},
				{id: 11, name: "High Plateau / Badlands"},
			},
			compatibleBiomeIDs: []int{9, 10, 11, 16},
			reproductionMethod: "Windborne desiccated soredia flakes coating meteorite impact ejecta",
			fieldNote:          func(b string) string { return fmt.Sprintf("Vitreous lichen mat binding fractured impact regolith and breccia across %s.", b) },
			adaptations: []string{
				"Extracellular enzyme secretion extracting potassium and iron from impact melt rock",
				"Reflective silvery silica cuticle deflecting extreme unshielded desert sunlight",
				"Suspended animation dormancy reviving instantly upon trace humidity condensation",
			},
		},
		// 25. Pelagic Hydrocarbon Methane-Wrack
		{
			formCategory: PlantFormKelp,
			growthForm:   "Pelagic Hydrocarbon Methane-Wrack",
			habitatType:  "aquatic",
			baseHeightM:  15.0,
			baseSpreadM:  3.5,
			nativeBiomes: []biomeRef{
				{id: 17, name: "Hydrocarbon Methane Sea"},
			},
			compatibleBiomeIDs: []int{17, 1, 23},
			reproductionMethod: "Cryogenic non-aqueous zoospores propelled along methane ocean thermoclines",
			fieldNote:          func(b string) string { return fmt.Sprintf("Non-aqueous photosynthetic wrack drifting through cryogenic hydrocarbon seas in %s.", b) },
			adaptations: []string{
				"Lipid bilayer membranes stable in liquid methane down to 90 Kelvin",
				"Polycyclic aromatic hydrocarbon pigments absorbing dim far-red photons",
				"Silica frustule structural stipes resisting cryogenic fluid shear",
			},
		},
	}
}
