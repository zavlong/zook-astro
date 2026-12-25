package xenobiology

import "fmt"

func unicellularFungiArchetypes() []fungiArchetypeConfig {
	return []fungiArchetypeConfig{
		// 1. Soil Biofilm Sugar-Fermenting Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Soil Biofilm Budding Sugar-Yeast",
			habitatType:  "land",
			baseHeightM:  0.003,
			baseSpreadM:  1.5,
			trophicType:  "Saprotrophic Biofilm Sugar Fermenter",
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 5, name: "Temperate Continental Basin"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 6, 12},
			reproductionMethod: "Asexual budding and thick-walled desiccation-tolerant chlamydospores",
			fieldNote:          func(b string) string { return fmt.Sprintf("Microscopic colonies forming sticky, gelatinous biofilms across moist soil in %s, fermenting algal exudates.", b) },
			adaptations: []string{
				"Rapid colonial budding consuming simple monosaccharides exuded by microbial mats",
				"Extracellular slime secretion binding mineral grains into cohesive moisture-retaining crusts",
				"Enzymatic invertases hydrolyzing foreign polysaccharide chains under low oxygen",
			},
		},
		// 2. Endolithic Basalt Micro-Fungus
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Endolithic Rock-Dissolving Pin-Mold",
			habitatType:  "land",
			baseHeightM:  0.0015,
			baseSpreadM:  0.8,
			trophicType:  "Chemolithotrophic Mineral Dissolver",
			nativeBiomes: []biomeRef{
				{id: 9, name: "Arid Steppe / Scrub"},
				{id: 11, name: "High Plateau / Badlands"},
			},
			compatibleBiomeIDs: []int{4, 9, 10, 11, 16},
			reproductionMethod: "Micro-conidial fragmentation through microscopic rock fissures",
			fieldNote:          func(b string) string { return fmt.Sprintf("Shelters within microscopic pores of basalt and mineral rocks in %s, etching stone surfaces.", b) },
			adaptations: []string{
				"Oxalic and citric acid exosecretion dissolving mineral silicates to release trace phosphorus",
				"Endolithic hyphal tunneling protecting delicate cell membranes from harsh solar radiation",
				"Anhydrous dormancy states surviving centuries of complete desiccation",
			},
		},
		// 3. Aquatic Zoosporic Chytrid
		{
			formCategory: FungiFormYeast,
			growthForm:   "Pelagic Zoosporic Flagellated Chytrid",
			habitatType:  "aquatic",
			baseHeightM:  0.002,
			baseSpreadM:  2.2,
			trophicType:  "Pelagic Micro-Algal Saprobe & Parasitoid",
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 17, 23},
			reproductionMethod: "Chemotactic uniflagellate zoospores swarming photic algal blooms",
			fieldNote:          func(b string) string { return fmt.Sprintf("Microscopic uniflagellated fungi swimming through oceanic waters in %s, recycling dead phytoplankton.", b) },
			adaptations: []string{
				"Single posterior whiplash flagellum granting active directional motility in the photic zone",
				"Rhizoidal anchoring tufts penetrating unicellular algal cell walls to digest cytoplasm",
				"Resting sporangia sinking to oceanic benthos during nutrient depletion",
			},
		},
		// 4. Hydrothermal Chemosynthetic Vent Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Barophilic Abyssal Chimney Yeast",
			habitatType:  "aquatic",
			baseHeightM:  0.006,
			baseSpreadM:  1.0,
			trophicType:  "Barophilic Chemosynthetic Sulfur-Saprobe",
			nativeBiomes: []biomeRef{
				{id: 1, name: "Deep Ocean"},
				{id: 14, name: "Active Volcanic Caldera"},
			},
			compatibleBiomeIDs: []int{1, 14, 15, 23},
			reproductionMethod: "Thermal-tolerant budding clusters coating superheated mineral crusts",
			fieldNote:          func(b string) string { return fmt.Sprintf("Dense microbial mats encrusting hydrothermal chimneys and seafloor vents in %s.", b) },
			adaptations: []string{
				"Thermostable heat-shock chaperones maintaining enzymatic folding up to 395 Kelvin",
				"Enzymatic hydrogen-sulfide oxidation providing ATP in pitch-black abyssal depths",
				"Heavy barophilic membrane lipids rigid under hundreds of atmospheres of hydrostatic pressure",
			},
		},
		// 5. Cryophilic Ice-Slush Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Cryophilic Brine-Slush Micro-Yeast",
			habitatType:  "amphibious",
			baseHeightM:  0.002,
			baseSpreadM:  2.8,
			trophicType:  "Cryotrophic Brine-Channel Decomposer",
			nativeBiomes: []biomeRef{
				{id: 8, name: "Polar Glacial Ice"},
				{id: 7, name: "Tundra / Permafrost"},
			},
			compatibleBiomeIDs: []int{6, 7, 8, 13, 18, 21},
			reproductionMethod: "Cryo-dormant spore encapsulation in microscopic interstitial brine pockets",
			fieldNote:          func(b string) string { return fmt.Sprintf("Survives within liquid brine veins inside polar ice sheets and permafrost in %s.", b) },
			adaptations: []string{
				"High intracellular concentrations of trehalose and glycerol acting as non-toxic biological antifreeze",
				"Polyunsaturated membrane phospholipids preserving fluid transport at sub-zero temperatures",
				"Extracellular ice-binding proteins preventing recrystallization from shearing cellular membranes",
			},
		},
		// 6. Volcanic Regolith Radiotrophic Mold
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Melanized Radiotrophic Ash-Mold",
			habitatType:  "land",
			baseHeightM:  0.005,
			baseSpreadM:  0.9,
			trophicType:  "Radiotrophic Regolith Micro-Decomposer",
			nativeBiomes: []biomeRef{
				{id: 14, name: "Active Volcanic Caldera"},
				{id: 15, name: "Basaltic Volcanic Field"},
			},
			compatibleBiomeIDs: []int{4, 11, 14, 15},
			reproductionMethod: "High-altitude micro-spores carried in volcanic convection columns",
			fieldNote:          func(b string) string { return fmt.Sprintf("Velvety black micro-mold coating volcanic scoria and radioactive mineral deposits in %s.", b) },
			adaptations: []string{
				"Dense cross-linked melanins converting ionizing gamma and UV flux into metabolic electron transport",
				"High sulfur-dioxide tolerance allowing colonization of active fumaroles and cinder fields",
				"Rapid scavenging of heavy metals to immobilize toxic ions in insoluble chitinous complexes",
			},
		},
		// 7. Intertidal Coastal Mucilage Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Intertidal Halotolerant Mucilage-Yeast",
			habitatType:  "amphibious",
			baseHeightM:  0.004,
			baseSpreadM:  3.5,
			trophicType:  "Halophilic Mucilage Fermenter",
			nativeBiomes: []biomeRef{
				{id: 3, name: "Coastal Alluvial Basin"},
				{id: 2, name: "Shallow Inland Sea"},
			},
			compatibleBiomeIDs: []int{2, 3, 22},
			reproductionMethod: "Tide-swept colonial slime fragmentation along intertidal mudflats",
			fieldNote:          func(b string) string { return fmt.Sprintf("Forms shimmering, iridescent slicks over tidal flats and coastal lagoons in %s.", b) },
			adaptations: []string{
				"High potassium-accumulation pumps equilibrating intracellular osmotic pressure against brine",
				"Mucilaginous biofilm sheath resisting tidal scour and periodic atmospheric desiccation",
				"Metabolism tuned to ferment complex polysaccharides produced by shallow-water microbial mats",
			},
		},
		// 8. Sub-Surface Sediment Micro-Mold
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Interstitial Sediment Beaded Micro-Mold",
			habitatType:  "land",
			baseHeightM:  0.003,
			baseSpreadM:  1.6,
			trophicType:  "Humic Acid Micro-Saprotroph",
			nativeBiomes: []biomeRef{
				{id: 5, name: "Temperate Continental Basin"},
				{id: 4, name: "Lowland Silicate Plains"},
			},
			compatibleBiomeIDs: []int{3, 4, 5},
			reproductionMethod: "Beaded hyphal chains dispersing via soil pore water capillary action",
			fieldNote:          func(b string) string { return fmt.Sprintf("Creeps through subterranean pore networks and moist sedimentary grains across %s.", b) },
			adaptations: []string{
				"Sub-millimeter hyphal filaments navigating microscopic void spaces between silicate grains",
				"Excretion of non-specific peroxidases breaking down refractory abiotic and biotic organic matter",
				"Facultative anaerobic metabolism operating efficiently in oxygen-depleted sub-surface layers",
			},
		},
		// 9. Pelagic Planktonic Colonial Chytrid
		{
			formCategory: FungiFormYeast,
			growthForm:   "Pelagic Colonial Micro-Chytrid Sphere",
			habitatType:  "aquatic",
			baseHeightM:  0.0025,
			baseSpreadM:  3.8,
			trophicType:  "Marine Planktonic Detrital Saprobe",
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Synchronous zoospore liberation keyed to diurnal planetary illumination",
			fieldNote:          func(b string) string { return fmt.Sprintf("Drifts in open ocean waters throughout %s, breaking down sinking microbial detritus.", b) },
			adaptations: []string{
				"Microscopic lipid droplet accumulation providing neutral buoyancy within the upper water column",
				"Esterase and protease secretion dissolving floating organic particulate carbon before it sinks",
				"Chemoreceptive surface proteins detecting chemical plumes trailing behind microbial colonies",
			},
		},
		// 10. Desiccation-Resistant Desert Micro-Mold
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Xerophilic Desert Crust Micro-Mold",
			habitatType:  "land",
			baseHeightM:  0.0018,
			baseSpreadM:  1.1,
			trophicType:  "Xerophilic Desiccation-Resistant Micro-Saprobe",
			nativeBiomes: []biomeRef{
				{id: 9, name: "Arid Steppe / Scrub"},
				{id: 10, name: "Hyper-Arid Sand Dunes"},
			},
			compatibleBiomeIDs: []int{4, 9, 10, 11, 16},
			reproductionMethod: "Extremely durable micro-spores carried on planetary dust storms",
			fieldNote:          func(b string) string { return fmt.Sprintf("Binds with desert varnishes and windblown dust in %s, surviving prolonged droughts.", b) },
			adaptations: []string{
				"Vitreous glassy cytoplasmic state during desiccation preventing protein denaturation",
				"Hydrophobic spore walls allowing years of suspended animation in dry sand dunes",
				"Rapid metabolic restart within minutes of atmospheric dew condensation or rare rain events",
			},
		},
		// 11. Pelagic Bioluminescent Mucilage-Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Pelagic Bioluminescent Mucilage-Yeast",
			habitatType:  "aquatic",
			baseHeightM:  0.003,
			baseSpreadM:  4.5,
			trophicType:  "Bioluminescent Marine Planktonic Saprobe",
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Bioluminescent colonial budding drifting along oceanic convergence zones",
			fieldNote:          func(b string) string { return fmt.Sprintf("Bioluminescent yeast forming glowing pelagic mucilage veils in %s, consuming dying micro-algae.", b) },
			adaptations: []string{
				"Luciferin-luciferase flashes startling filter-feeding microfauna",
				"Mucilaginous envelope binding suspended marine snow into digestive aggregates",
				"Buoyancy-regulating lipid vacuoles maintaining station within the photic zone",
			},
		},
		// 12. Sub-Ice Cryophilic Chytrid
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Sub-Ice Cryophilic Anchor-Chytrid",
			habitatType:  "aquatic",
			baseHeightM:  0.002,
			baseSpreadM:  3.0,
			trophicType:  "Sub-Ice Cryophilic Detrital Saprobe",
			nativeBiomes: []biomeRef{
				{id: 8, name: "Polar Glacial Ice"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 8, 21, 23},
			reproductionMethod: "Brine-channel zoospore drift beneath polar ice sheets",
			fieldNote:          func(b string) string { return fmt.Sprintf("Cryophilic micro-fungus anchoring into submerged polar ice matrices in %s, breaking down cryo-algal detritus.", b) },
			adaptations: []string{
				"High polyol and trehalose antifreeze preventing cytoplasmic freezing down to 255 Kelvin",
				"Chitinous micro-rhizoids anchoring into interstitial sub-ice brine channels",
				"Psychrophilic proteases active at sub-zero temperatures",
			},
		},
		// 13. Abyssal Trench Mineral Micro-Mold
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Abyssal Trench Mineral-Boring Micro-Mold",
			habitatType:  "aquatic",
			baseHeightM:  0.0015,
			baseSpreadM:  1.8,
			trophicType:  "Chemotrophic Sulfide-Oxidizing Vent Mycota",
			nativeBiomes: []biomeRef{
				{id: 0, name: "Abyssal Trench"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{0, 1, 17},
			reproductionMethod: "Hydrothermal convection spore plumes circulating through deep ocean trenches",
			fieldNote:          func(b string) string { return fmt.Sprintf("Endolithic micro-fungus boring into basalt and mineral chimneys across %s.", b) },
			adaptations: []string{
				"Enzymatic sulfide oxidation harvesting energy in total aphotic darkness",
				"Barophilic cellular membranes withstanding over 1,000 atmospheres of hydrostatic pressure",
				"Acid-secreting hyphal tips boring into mineral basalt to harvest iron and sulfur",
			},
		},
		// 14. Cryogenic Hydrocarbon Lipophilic Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Cryogenic Hydrocarbon Lipophilic Yeast",
			habitatType:  "aquatic",
			baseHeightM:  0.002,
			baseSpreadM:  5.0,
			trophicType:  "Cryotrophic Hydrocarbon Detrital Saprobe",
			nativeBiomes: []biomeRef{
				{id: 17, name: "Hydrocarbon Methane Sea"},
			},
			compatibleBiomeIDs: []int{17, 1, 23},
			reproductionMethod: "Cryogenic budding along liquid methane thermoclines",
			fieldNote:          func(b string) string { return fmt.Sprintf("Thrives in non-aqueous cryogenic seas in %s, degrading organic tholins and hydrocarbon precipitates.", b) },
			adaptations: []string{
				"Non-polar lipid bilayers retaining structural flexibility in liquid methane and ethane at 95 Kelvin",
				"Lipophilic extracellular enzymes solubilizing atmospheric tholin particulates",
				"Athermal budding pathways functional under extreme planetary cold",
			},
		},
		// 15. Thermophilic Caldera Fumarole Micro-Yeast
		{
			formCategory: FungiFormYeast,
			growthForm:   "Thermophilic Caldera Fumarole Micro-Yeast",
			habitatType:  "aquatic",
			baseHeightM:  0.003,
			baseSpreadM:  1.2,
			trophicType:  "Barophilic Chemosynthetic Sulfur-Saprobe",
			nativeBiomes: []biomeRef{
				{id: 15, name: "Active Lava Caldera & Fissure"},
				{id: 14, name: "Active Volcanic Caldera"},
			},
			compatibleBiomeIDs: []int{0, 1, 14, 15},
			reproductionMethod: "Superheated steam jet spore dispersal along active caldera vents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Hyperthermophilic yeast encrusting hydrothermal fissures and active volcanic vents in %s.", b) },
			adaptations: []string{
				"Thermostable shock proteins preventing enzyme denaturing up to 400 Kelvin",
				"Sulfur-reducing metabolic pathways operating independent of light and oxygen",
				"Heavy pyritic biomineralized cell walls buffering against caustic sulfuric acid",
			},
		},
		// 16. Intertidal Biofilm Parasitoid Pin-Mold
		{
			formCategory: FungiFormMicroMold,
			growthForm:   "Intertidal Biofilm Parasitoid Pin-Mold",
			habitatType:  "amphibious",
			baseHeightM:  0.0025,
			baseSpreadM:  2.4,
			trophicType:  "Halophilic Mucilage Fermenter",
			nativeBiomes: []biomeRef{
				{id: 3, name: "Coastal Alluvial Basin"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{2, 3, 22},
			reproductionMethod: "Tidal surge spore scattering across intertidal algal mats",
			fieldNote:          func(b string) string { return fmt.Sprintf("Forms delicate micro-mold networks across intertidal cyanobacterial mats in %s.", b) },
			adaptations: []string{
				"Euryhaline osmoregulation adjusting to dramatic salinity fluctuations between tides",
				"Hydrophobic sporangial stalks elevating spores above receding tidal wash",
				"Chitinous micro-rhizoids penetrating host microbial sheath polymers",
			},
		},
	}
}
