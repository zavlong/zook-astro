package xenobiology

import "fmt"

func multicellularFungiArchetypes() []fungiArchetypeConfig {
	partA := multicellularFungiArchetypesA()
	partB := multicellularFungiArchetypesB()
	out := make([]fungiArchetypeConfig, 0, len(partA)+len(partB))
	out = append(out, partA...)
	out = append(out, partB...)
	return out
}

func multicellularFungiArchetypesA() []fungiArchetypeConfig {
	return []fungiArchetypeConfig{
		// 1. Bioluminescent Forest Gilled Parasol
		{
			formCategory: FungiFormCap,
			growthForm:   "Bioluminescent Parasol Gilled-Cap",
			habitatType:  "land",
			baseHeightM:  0.85,
			baseSpreadM:  0.7,
			trophicType:  "Saprotrophic Wood & Lignin Decomposer",
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 5, name: "Temperate Continental Basin"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 12},
			reproductionMethod: "Night-glowing basidiospores attracted by atmospheric air currents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Bioluminescent gilled cap carpeting forest humus and decomposing plant debris across %s.", b) },
			adaptations: []string{
				"Luciferin-driven enzymatic glow attracting nocturnal spore-dispersing microfauna",
				"Lignin-peroxidase enzymes dissolving tough woody cellulose fibers",
				"Hydrophobic cap cuticle shedding seasonal rainstorms",
			},
		},
		// 2. Woody Trunk Bracket Polypore
		{
			formCategory: FungiFormBracket,
			growthForm:   "Perennial Tiered Shelf-Polypore",
			habitatType:  "land",
			baseHeightM:  1.2,
			baseSpreadM:  1.6,
			trophicType:  "Lignicolous Heart-Rot Decomposer",
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 5, name: "Temperate Continental Basin"},
				{id: 6, name: "High-Latitude Rocky Steppe"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 6, 12},
			reproductionMethod: "Passive microscopic spore drift from downward-facing hymenial pores",
			fieldNote:          func(b string) string { return fmt.Sprintf("Hard, woody bracket shelves growing in horizontal tiers along living and fallen trunks in %s.", b) },
			adaptations: []string{
				"Dense chitinous crust resisting physical shearing and gnawing micro-pests",
				"High-efficiency pore tubes sheltering millions of developing spores",
				"Antifungal chemical secretions defending substrate territory from competitor molds",
			},
		},
		// 3. Giant Ballistic Spore Puffball
		{
			formCategory: FungiFormPuffball,
			growthForm:   "Giant Ostiolate Ballistic Puffball",
			habitatType:  "land",
			baseHeightM:  2.5,
			baseSpreadM:  2.2,
			trophicType:  "Soil Humus & Detrital Recycler",
			nativeBiomes: []biomeRef{
				{id: 5, name: "Temperate Continental Basin"},
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 9, name: "Arid Steppe / Scrub"},
			},
			compatibleBiomeIDs: []int{4, 5, 9, 11},
			reproductionMethod: "Pneumatic shockwave puffs discharging clouds of millions of spores",
			fieldNote:          func(b string) string { return fmt.Sprintf("Large bulbous puffball expanding on open ground in %s, puffing spores when triggered by wind or touch.", b) },
			adaptations: []string{
				"Flexible membranous peridium acting as a hydraulic bellows under atmospheric pressure changes",
				"Hydrophobic spore coating allowing windborne dispersal across hundreds of kilometers",
				"Rapid fruiting body inflation absorbing ground moisture after planetary rain events",
			},
		},
		// 4. Branching Antler Coral Fungus
		{
			formCategory: FungiFormCoral,
			growthForm:   "Branching Antler Clavarioid Coral",
			habitatType:  "land",
			baseHeightM:  0.65,
			baseSpreadM:  0.5,
			trophicType:  "Mycorrhizal Soil Symbiont",
			nativeBiomes: []biomeRef{
				{id: 6, name: "High-Latitude Rocky Steppe"},
				{id: 7, name: "Tundra / Permafrost"},
				{id: 5, name: "Temperate Continental Basin"},
			},
			compatibleBiomeIDs: []int{5, 6, 7, 12, 13},
			reproductionMethod: "External spore release along ascending antler branch surfaces",
			fieldNote:          func(b string) string { return fmt.Sprintf("Intricately branched coral-like fungus rising from moss beds and rocky soils in %s.", b) },
			adaptations: []string{
				"Multi-tiered vertical branches maximizing hymenial surface area in low-wind environments",
				"Glycerol-rich hyphae buffering against sub-zero polar freezing",
				"Deep mycelial tap-strands locking into rocky crevices",
			},
		},
		// 5. Deep Soil Mycorrhizal Rhizomorph Web
		{
			formCategory: FungiFormMycelialNet,
			growthForm:   "Subterranean Rhizomorph Communication Grid",
			habitatType:  "land",
			baseHeightM:  0.05,
			baseSpreadM:  25.0,
			trophicType:  "Mycorrhizal Mineral-Trading Network",
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 5, name: "Temperate Continental Basin"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 12},
			reproductionMethod: "Continuous underground hyphal runner expansion and nodular sclerotia",
			fieldNote:          func(b string) string { return fmt.Sprintf("Extensive underground network of cord-like mycelial cables linking root systems across %s.", b) },
			adaptations: []string{
				"Tubular rhizomorph conduits pumping mineral water and phosphorus across forest sectors",
				"Bio-electrical hyphal signaling relaying environmental stress cues between plant hosts",
				"Melanized protective outer sheath insulating mycelial conduits from parasitic microbes",
			},
		},
		// 6. Fluorescent Chalice Spore Cup
		{
			formCategory: FungiFormCup,
			growthForm:   "Fluorescent Cup & Chalice Ascocarp",
			habitatType:  "land",
			baseHeightM:  0.35,
			baseSpreadM:  0.4,
			trophicType:  "Riparian Leaf-Litter Saprobe",
			nativeBiomes: []biomeRef{
				{id: 3, name: "Coastal Alluvial Basin"},
				{id: 4, name: "Lowland Silicate Plains"},
			},
			compatibleBiomeIDs: []int{2, 3, 4, 5},
			reproductionMethod: "Hydro-ballistic spore shooting triggered by falling raindrops",
			fieldNote:          func(b string) string { return fmt.Sprintf("Vivid cup-shaped ascocarp nestled in moist silt and leaf litter in %s.", b) },
			adaptations: []string{
				"Elastic cup rim funneling droplet impacts to violently eject spore asci into air currents",
				"High-affinity water retention keeping hymenium hydrated during dry spells",
				"UV-fluorescent pigment layer deterring micro-slug grazers",
			},
		},
		// 7. Radiotrophic Melanin-Absorber
		{
			formCategory: FungiFormPuffball,
			growthForm:   "Radiotrophic Melano-Crust Fungus",
			habitatType:  "land",
			baseHeightM:  0.4,
			baseSpreadM:  1.5,
			trophicType:  "Radiotrophic Melanin-Synthesizing Mycota",
			nativeBiomes: []biomeRef{
				{id: 11, name: "High Plateau / Badlands"},
				{id: 16, name: "Regolith Impact Craterlands"},
				{id: 14, name: "Basalt Volcanic Crust"},
			},
			compatibleBiomeIDs: []int{9, 11, 14, 16},
			reproductionMethod: "Hardened melanized chlamydospores released during thermal updrafts",
			fieldNote:          func(b string) string { return fmt.Sprintf("Jet-black radiotrophic fungus growing in unshielded high-radiation plateaus in %s, converting cosmic rays into chemical energy.", b) },
			adaptations: []string{
				"Extremely dense melanin pigment converting ionizing gamma and UV flux into metabolic electron transfer",
				"Double-strand DNA repair chaperones operating continuously under intense cosmic rays",
				"Radical-scavenging carotenoid complexes preventing cellular oxidative stress",
			},
		},
		// 8. Lithotrophic Basalt Bio-Eroder
		{
			formCategory: FungiFormMycelialNet,
			growthForm:   "Endolithic Rock-Etching Mycelium",
			habitatType:  "land",
			baseHeightM:  0.02,
			baseSpreadM:  8.0,
			trophicType:  "Lithotrophic Basalt-Dissolving Bio-Eroder",
			nativeBiomes: []biomeRef{
				{id: 14, name: "Basalt Volcanic Crust"},
				{id: 15, name: "Active Lava Caldera & Fissure"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{9, 11, 14, 15, 16, 22},
			reproductionMethod: "Microscopic hyphal fragmentation within expanding rock cracks",
			fieldNote:          func(b string) string { return fmt.Sprintf("Rock-boring mycelium dissolving volcanic minerals and etching basaltic bedrock in %s.", b) },
			adaptations: []string{
				"Oxalic acid secretion dissolving iron and magnesium silicate minerals directly from lava rock",
				"Thermophilic chitin walls withstanding ground temperatures up to 370 Kelvin",
				"Endolithic micro-tunnels providing physical shelter from exterior weathering",
			},
		},
		// 9. Cryotectonic Sub-Zero Ice-Cup
		{
			formCategory: FungiFormCup,
			growthForm:   "Cryotectonic Sub-Zero Ice-Cup",
			habitatType:  "land",
			baseHeightM:  0.3,
			baseSpreadM:  0.4,
			trophicType:  "Cryophilic Nitrogen-Seep Saprobe",
			nativeBiomes: []biomeRef{
				{id: 21, name: "Cryotectonic Ice Fissure (Linea)"},
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Cryo-spores extruded into sub-glacial linea vents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Clusters along sub-surface ice fractures and cryotectonic rifts in %s, digesting aerosol organic fallout.", b) },
			adaptations: []string{
				"Cryo-protective trehalose sap preventing cell lysis down to 80 Kelvin",
				"Hyphal anchoring pads gripping nitrogen and methane ice crystals",
				"Enzymatic recycling of cryovolcanic organic deposits",
			},
		},
		// 10. Cryogenic Nitrogen-Plains Mycelial Felt
		{
			formCategory: FungiFormMycelialNet,
			growthForm:   "Cryogenic Nitrogen-Plains Mycelial Felt",
			habitatType:  "land",
			baseHeightM:  0.03,
			baseSpreadM:  18.0,
			trophicType:  "Sub-Zero Cryo-Polymer Decomposer",
			nativeBiomes: []biomeRef{
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
				{id: 21, name: "Cryotectonic Ice Fissure (Linea)"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Sub-ice hyphal runner expansion and cryo-dormant sclerotia",
			fieldNote:          func(b string) string { return fmt.Sprintf("Extensive frost-resistant mycelial web weaving through frozen nitrogen crusts in %s.", b) },
			adaptations: []string{
				"Flexible polyunsaturated fatty acid membranes remaining functional in liquid nitrogen",
				"Symbiotic exchange of trace ammonia and methane with cryo-lichens",
				"Melanized hyphal cables conducting geothermal heat pulses along tectonic rifts",
			},
		},
	}
}
