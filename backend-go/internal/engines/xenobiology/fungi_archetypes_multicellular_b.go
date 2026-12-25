package xenobiology

import "fmt"

func multicellularFungiArchetypesB() []fungiArchetypeConfig {
	return []fungiArchetypeConfig{
		// 11. Glacial Cryo-Puffball
		{
			formCategory: FungiFormPuffball,
			growthForm:   "Glacial Cryo-Puffball",
			habitatType:  "land",
			baseHeightM:  0.9,
			baseSpreadM:  1.1,
			trophicType:  "Cryo-Dormant Spore Reservoired Saprobe",
			nativeBiomes: []biomeRef{
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
				{id: 8, name: "Polar Glacial Ice"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Sublimation-triggered ostiole rupture releasing cold-active spores",
			fieldNote:          func(b string) string { return fmt.Sprintf("Elastic, frozen puffball releasing clouds of cryo-protected spores during rare sublimative warming periods in %s.", b) },
			adaptations: []string{
				"Elastic freeze-tolerant peridium expanding under nitrogen vapor expansion",
				"Vitreous spore coatings resisting cosmic rays during cryogenic dormancy",
				"Glycerol hydrogel interior preventing brittle fracture in glacial blizzards",
			},
		},
		// 12. Sub-Glacial Shelf-Bracket
		{
			formCategory: FungiFormBracket,
			growthForm:   "Sub-Glacial Shelf-Bracket",
			habitatType:  "land",
			baseHeightM:  0.6,
			baseSpreadM:  0.9,
			trophicType:  "Glacial Ice-Matrix Endolith",
			nativeBiomes: []biomeRef{
				{id: 21, name: "Cryotectonic Ice Fissure (Linea)"},
				{id: 8, name: "Polar Glacial Ice"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Downward pore ejection into cryogenic ice chasms",
			fieldNote:          func(b string) string { return fmt.Sprintf("Hardened bracket conk protruding from vertical ice walls and linea fissures in %s.", b) },
			adaptations: []string{
				"Biomineralized silica-chitin shell anchored directly into bedrock ice",
				"Downward-directed spore tubes sheltered from raging surface ice winds",
				"Extracellular ice-structuring proteins sculpting micro-pockets in the ice shelf",
			},
		},
		// 13. Volcanic Fumarole Pyritic Coral
		{
			formCategory: FungiFormCoral,
			growthForm:   "Volcanic Fumarole Pyritic Coral Fungus",
			habitatType:  "land",
			baseHeightM:  1.2,
			baseSpreadM:  0.8,
			trophicType:  "Chemosynthetic Sulfur-Oxidizing Geothermal Mycota",
			nativeBiomes: []biomeRef{
				{id: 15, name: "Active Lava Caldera & Fissure"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Scalding hydrothermal steam jet spore ejection",
			fieldNote:          func(b string) string { return fmt.Sprintf("Sulfur-encrusted antler coral thriving at the edges of active volcanic vents and calderas in %s.", b) },
			adaptations: []string{
				"Thermostable enzymes withstanding temperatures up to 390 Kelvin",
				"Pyritic mineral sleeves shielding hyphae from acid gas erosion",
				"Chemolithotrophic energy derivation from gaseous volcanic hydrogen sulfide",
			},
		},
		// 14. Caldera Tephra Basalt-Cup
		{
			formCategory: FungiFormCup,
			growthForm:   "Caldera Tephra Basalt-Cup",
			habitatType:  "land",
			baseHeightM:  0.25,
			baseSpreadM:  0.35,
			trophicType:  "Pyrophytic Mineral Saprobe",
			nativeBiomes: []biomeRef{
				{id: 14, name: "Basalt Volcanic Crust"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Heat-activated asci catapulting spores across lava flows",
			fieldNote:          func(b string) string { return fmt.Sprintf("Heat-resistant cup fungus colonizing warm basaltic fissures and volcanic cinder fields in %s.", b) },
			adaptations: []string{
				"Heat-triggered spore dehiscence activating after fresh lava flows cool below 360 K",
				"Vitreous silicate lining preserving moisture on scorching basalt crusts",
				"Direct chemical leaching of iron and sulfur from volcanic tephra",
			},
		},
		// 15. Hyper-Arid Stalked Dune-Puffball
		{
			formCategory: FungiFormPuffball,
			growthForm:   "Hyper-Arid Stalked Dune-Puffball",
			habitatType:  "land",
			baseHeightM:  1.5,
			baseSpreadM:  0.6,
			trophicType:  "Desiccation-Tolerant Sand Saprobe",
			nativeBiomes: []biomeRef{
				{id: 10, name: "Hyper-Arid Dunes / Desert"},
				{id: 9, name: "Arid Steppe / Scrub"},
			},
			compatibleBiomeIDs: []int{9, 10, 11, 16},
			reproductionMethod: "Sand-scouring wind erosion tearing apical ostiole pore",
			fieldNote:          func(b string) string { return fmt.Sprintf("Stalked desert puffball elevating its spore chamber above shifting sands in %s.", b) },
			adaptations: []string{
				"Rigid fibrous stalk lifting spore head above blowing dune grit",
				"Anhydrobiotic spore cells surviving decades without liquid moisture",
				"Subterranean hyphal anchor stabilizing dune sand grains into cohesive soil",
			},
		},
		// 16. Impact-Breccia Lithotrophic Mycelium
		{
			formCategory: FungiFormMycelialNet,
			growthForm:   "Impact-Breccia Lithotrophic Mycelium",
			habitatType:  "land",
			baseHeightM:  0.02,
			baseSpreadM:  14.0,
			trophicType:  "Lithotrophic Regolith Bio-Eroder",
			nativeBiomes: []biomeRef{
				{id: 16, name: "Regolith Impact Craterlands"},
				{id: 11, name: "High Plateau / Badlands"},
			},
			compatibleBiomeIDs: []int{9, 10, 11, 16},
			reproductionMethod: "Endolithic hyphal mining and drought-resistant chlamydospores",
			fieldNote:          func(b string) string { return fmt.Sprintf("Network of rock-penetrating hyphae mining trace minerals within porous regolith in %s.", b) },
			adaptations: []string{
				"Endolithic acid-boring hyphae fracturing shock-metamorphosed mineral grains",
				"Radiation-absorbing carotenoid and melanin sheaths guarding against cosmic rays",
				"Hygroscopic cell wall polymers adsorbing micro-droplets of atmospheric dew",
			},
		},
		// 17. Pelagic Marine Snow Saprobe
		{
			formCategory: FungiFormMycelialNet,
			growthForm:   "Pelagic Marine Snow Mycelial Veil",
			habitatType:  "aquatic",
			baseHeightM:  0.1,
			baseSpreadM:  12.0,
			trophicType:  "Pelagic Marine Detrital Saprobe",
			nativeBiomes: []biomeRef{
				{id: 1, name: "Deep Ocean"},
				{id: 23, name: "Algal Sea"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{0, 1, 2, 17, 23},
			reproductionMethod: "Hydrochorous flagellated zoospores swimming on marine thermocline currents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Sprawling, translucent mycelial veils intercepting falling organic debris in ocean photic zones across %s.", b) },
			adaptations: []string{
				"Web-like mucilage net intercepting sinking phytoplankton detritus and marine snow",
				"Extracellular alginate-lyase enzymes rapidly liquefying marine organic particles",
				"Lipid buoyancy micro-vesicles keeping hyphal veils suspended at optimal depths",
			},
		},
		// 18. Abyssal Hydrothermal Vent Sulfur Fungus
		{
			formCategory: FungiFormCoral,
			growthForm:   "Abyssal Vent Mineralized Hyphal Chimney",
			habitatType:  "aquatic",
			baseHeightM:  2.8,
			baseSpreadM:  0.9,
			trophicType:  "Chemotrophic Sulfide-Oxidizing Vent Mycota",
			nativeBiomes: []biomeRef{
				{id: 0, name: "Abyssal Trench"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{0, 1, 17},
			reproductionMethod: "High-pressure hydrothermal vent plume spore discharge",
			fieldNote:          func(b string) string { return fmt.Sprintf("Chemotrophic mineralized chimney fungus growing around seafloor spreading rifts and thermal vents in %s.", b) },
			adaptations: []string{
				"Chemosynthetic sulfur oxidation sustaining metabolism in total abyssal darkness",
				"Barophilic cell membranes maintaining integrity under 800 atmospheres of hydrostatic pressure",
				"Metallic sulfide-reinforced chitin sleeve insulating from thermal vent scalding",
			},
		},
		// 19. Pelagic Floating Sargassum-Associated Bracket
		{
			formCategory: FungiFormBracket,
			growthForm:   "Pelagic Floating Kelp-Bracket Fungus",
			habitatType:  "aquatic",
			baseHeightM:  0.4,
			baseSpreadM:  0.8,
			trophicType:  "Marine Macro-Algae Saprotroph",
			nativeBiomes: []biomeRef{
				{id: 1, name: "Deep Ocean"},
				{id: 23, name: "Algal Sea"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Mucilaginous water-borne spores attaching to floating macro-algae fronds",
			fieldNote:          func(b string) string { return fmt.Sprintf("Waterproof bracket fungus growing on floating kelp rafts and surface vegetation across %s.", b) },
			adaptations: []string{
				"Gas-filled chambered tissue keeping bracket conks floating on open sea swells",
				"Extreme salt-tolerant osmolytes maintaining cellular water balance in seawater",
				"Active digestion of dying kelp blades without harming healthy photosynthetic tissue",
			},
		},
		// 20. Sub-Ice Cryophilic Sea-Yeast & Brine-Mold
		{
			formCategory: FungiFormCup,
			growthForm:   "Sub-Ice Cryophilic Inverted Spore Cup",
			habitatType:  "aquatic",
			baseHeightM:  0.25,
			baseSpreadM:  0.35,
			trophicType:  "Sub-Ice Cryophilic Detrital Saprobe",
			nativeBiomes: []biomeRef{
				{id: 8, name: "Polar Glacial Ice"},
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{8, 1, 2, 21},
			reproductionMethod: "Brine-channel spore drift along underside of polar pack ice",
			fieldNote:          func(b string) string { return fmt.Sprintf("Inverted spore cups clinging to the submerged underside of polar sea ice and ice shelves in %s.", b) },
			adaptations: []string{
				"High-concentration glycerol and antifreeze proteins preventing cell freezing down to 260 K",
				"Adhesive hyphal holdfasts embedding firmly into sub-ice micro-brine channels",
				"Digestive enzymes active at sub-zero temperatures recycling dead cryo-algae",
			},
		},
		// 21. Pelagic Bioluminescent Bubble-Puff
		{
			formCategory: FungiFormPuffball,
			growthForm:   "Pelagic Floating Bioluminescent Bubble-Puff",
			habitatType:  "aquatic",
			baseHeightM:  0.7,
			baseSpreadM:  0.9,
			trophicType:  "Bioluminescent Marine Planktonic Saprobe",
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Bioluminescent spore clouds released upon contact with marine fauna",
			fieldNote:          func(b string) string { return fmt.Sprintf("Floating globular puffball drifting in warm ocean currents in %s, glowing brightly when agitated.", b) },
			adaptations: []string{
				"Persistent buoyancy provided by metabolically produced methane/nitrogen gas sacs",
				"Bioluminescent blue-green flashes startling predators and illuminating passing detritus",
				"Hydro-pneumatic spore expulsion dispersing clouds of zoospores into the photic zone",
			},
		},
	}
}
