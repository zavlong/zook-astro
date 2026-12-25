package xenobiology

import "fmt"

func unicellularFloraArchetypes() []floraArchetypeConfig {
	return []floraArchetypeConfig{
		// 1. Terrestrial Soil Crust (Land only)
		{
			formCategory: PlantFormMat,
			growthForm:   "Terrestrial Biological Soil Crust & Algal Mat",
			habitatType:  "land",
			baseHeightM:  0.005,
			baseSpreadM:  6.0,
			nativeBiomes: []biomeRef{
				{id: 5, name: "Temperate Continental Basin"},
				{id: 4, name: "Lowland Silicate Plains"},
			},
			compatibleBiomeIDs: []int{3, 4, 5, 6},
			reproductionMethod: "Asexual binary fission and windborne desiccation-tolerant micro-cysts",
			fieldNote:          func(b string) string { return fmt.Sprintf("Spreads across exposed plains and regolith in %s as resilient, drought-tolerant biological soil crusts.", b) },
			adaptations: []string{
				"Dormant desiccation-tolerant cysts surviving prolonged dry spells",
				"Regolith grain adhesion trapping microscopic moisture pockets",
				"Direct atmospheric nitrogen fixation enriching barren soil",
			},
		},
		// 2. Continental Stromatolitic Mat (Land / Intertidal)
		{
			formCategory: PlantFormMat,
			growthForm:   "Continental Stromatolitic Algal Mat",
			habitatType:  "land",
			baseHeightM:  0.035,
			baseSpreadM:  4.5,
			nativeBiomes: []biomeRef{
				{id: 5, name: "Temperate Continental Basin"},
				{id: 3, name: "Coastal Alluvial Basin"},
			},
			compatibleBiomeIDs: []int{3, 4, 5},
			reproductionMethod: "Colonial budding and benthic extracellular slime accretion",
			fieldNote:          func(b string) string { return fmt.Sprintf("Forms layered, terraced microbial mats along shallow shores and basins across %s.", b) },
			adaptations: []string{
				"Polysaccharide slime matrices binding sediment into terraced ground crusts",
				"Dense pigment shielding filtering solar ultraviolet radiation",
				"Carbonate mineral precipitation consolidating loose silt into stone",
			},
		},
		// 3. Endolithic Biofilm (Land only - Arid/Badlands)
		{
			formCategory: PlantFormCushion,
			growthForm:   "Endolithic Radiotolerant Soil Biofilm",
			habitatType:  "land",
			baseHeightM:  0.002,
			baseSpreadM:  2.8,
			nativeBiomes: []biomeRef{
				{id: 4, name: "Lowland Silicate Plains"},
				{id: 9, name: "Arid Steppe / Scrub"},
				{id: 11, name: "High Plateau / Badlands"},
			},
			compatibleBiomeIDs: []int{4, 9, 10, 11, 16},
			reproductionMethod: "Microbial fragmentation and dormant spore dusting",
			fieldNote:          func(b string) string { return fmt.Sprintf("Shelters inside microscopic rock pores and fissures throughout %s, surviving extreme surface exposure.", b) },
			adaptations: []string{
				"Endolithic growth within silicate grains shielding against unbuffered radiation",
				"Extracellular enzyme secretion extracting phosphorus from basaltic rock",
				"Osmotic sugar synthesis buffering rapid daily temperature swings",
			},
		},
		// 4. Sub-Polar Cryophilic Biofilm (Polar/Tundra)
		{
			formCategory: PlantFormSpire,
			growthForm:   "Sub-Polar Cryophilic Algal Biofilm",
			habitatType:  "amphibious",
			baseHeightM:  0.004,
			baseSpreadM:  3.2,
			nativeBiomes: []biomeRef{
				{id: 8, name: "Polar Glacial Ice"},
				{id: 7, name: "Tundra / Permafrost"},
				{id: 6, name: "High-Latitude Rocky Steppe"},
			},
			compatibleBiomeIDs: []int{6, 7, 8, 13, 18, 21},
			reproductionMethod: "Cryo-dormant spore encapsulation in permafrost pores",
			fieldNote:          func(b string) string { return fmt.Sprintf("Cold-active microbial film colonizing snowpack, ice sheets, and permafrost in %s.", b) },
			adaptations: []string{
				"Cellular glycerol antifreeze preventing internal ice crystallization",
				"Sub-zero photosynthesis utilizing microscopic brine channels within ice",
				"Dark surface pigments absorbing solar thermal radiation to melt surrounding ice",
			},
		},
		// 5. Cryotectonic Nitrogen-Ice Extremophile Biofilm
		{
			formCategory: PlantFormMat,
			growthForm:   "Cryotectonic Nitrogen-Ice Extremophile Biofilm",
			habitatType:  "land",
			baseHeightM:  0.003,
			baseSpreadM:  5.5,
			nativeBiomes: []biomeRef{
				{id: 18, name: "Cryovolcanic Nitrogen Plains"},
				{id: 21, name: "Cryotectonic Ice Fissure (Linea)"},
			},
			compatibleBiomeIDs: []int{18, 21, 8, 7, 13},
			reproductionMethod: "Sub-surface cryo-dormant cysts expanding along tectonic fracture fissures",
			fieldNote:          func(b string) string { return fmt.Sprintf("Cryogenic microbial mat encrusting frozen nitrogen plains and tectonic linea fractures across %s.", b) },
			adaptations: []string{
				"Metabolism active down to 75 Kelvin utilizing cryogenic solvent eutectic mixtures",
				"Dense light-harvesting antenna complexes tuned to faint reflected solar photons",
				"Flexible liposome membranes remaining fluid in supercooled liquid nitrogen",
			},
		},
		// 6. Volcanic Fumarole Pyritic Biofilm
		{
			formCategory: PlantFormCushion,
			growthForm:   "Volcanic Fumarole Chemotrophic Biofilm",
			habitatType:  "land",
			baseHeightM:  0.006,
			baseSpreadM:  2.2,
			nativeBiomes: []biomeRef{
				{id: 15, name: "Active Lava Caldera & Fissure"},
				{id: 22, name: "Active Volcanic Shield & Lava Caldera"},
			},
			compatibleBiomeIDs: []int{14, 15, 22},
			reproductionMethod: "Thermal convective spore dusting propelled by volcanic vent plumes",
			fieldNote:          func(b string) string { return fmt.Sprintf("Chemosynthetic crust coating scalding basalt and sulfur fumaroles in %s.", b) },
			adaptations: []string{
				"Hyperthermophilic enzymes functional up to 410 Kelvin in sulfurous vents",
				"Chemosynthetic sulfur oxidation generating metabolic energy independent of sunlight",
				"Acid-neutralizing mineral shell shielding colonies from caustic volcanic fumes",
			},
		},
		// 7. Pelagic Marine Micro-Algae
		{
			formCategory: PlantFormKelp,
			growthForm:   "Pelagic Marine Micro-Algal Bloom",
			habitatType:  "aquatic",
			baseHeightM:  0.001,
			baseSpreadM:  18.0,
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{0, 1, 2, 17, 23},
			reproductionMethod: "Exponential asexual division in photic surface waters",
			fieldNote:          func(b string) string { return fmt.Sprintf("Free-floating micro-algae blooming in vast surface slicks across photic waters in %s.", b) },
			adaptations: []string{
				"Adjustable gas vacuoles regulating buoyancy within the photic zone",
				"Protective silica frustule shells resisting hydrodynamic shearing",
				"Bioluminescent flash responses deterring nocturnal micro-grazers",
			},
		},
		// 8. Coastal Phototrophic Mat
		{
			formCategory: PlantFormMat,
			growthForm:   "Estuarine Coastal Phototrophic Mat",
			habitatType:  "aquatic",
			baseHeightM:  0.015,
			baseSpreadM:  5.0,
			nativeBiomes: []biomeRef{
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 3, 23},
			reproductionMethod: "Horizontal gliding trichome filaments across intertidal silt",
			fieldNote:          func(b string) string { return fmt.Sprintf("Fibrous microbial mat binding tidal silt and shallow shoals across %s.", b) },
			adaptations: []string{
				"Mucilage sheaths buffering extreme salinity shifts across tidal cycles",
				"Dynamic pigment migration adapting to changing water depths",
				"Facultative anoxygenic metabolism when buried under storm silt",
			},
		},
		// 9. Floating Neuston Biofilm Sheet
		{
			formCategory: PlantFormMat,
			growthForm:   "Pelagic Floating Neuston Biofilm Sheet",
			habitatType:  "aquatic",
			baseHeightM:  0.002,
			baseSpreadM:  12.0,
			nativeBiomes: []biomeRef{
				{id: 1, name: "Deep Ocean"},
				{id: 23, name: "Algal Sea"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Surface surfactant budding propelled across pelagic wave crests",
			fieldNote:          func(b string) string { return fmt.Sprintf("Forms iridescent lipid biofilm slicks across open ocean currents in %s.", b) },
			adaptations: []string{
				"Hydrophobic lipid matrix keeping cell colonies floating on surface water tension",
				"UV-quenching photoprotective pigment shields protecting against unshielded pelagic sun",
				"Direct uptake of atmospheric aerosols and dissolved ocean nutrients",
			},
		},
		// 10. Abyssal Chemotrophic Biofilm
		{
			formCategory: PlantFormCushion,
			growthForm:   "Abyssal Chemotrophic Biofilm Crust",
			habitatType:  "aquatic",
			baseHeightM:  0.008,
			baseSpreadM:  3.5,
			nativeBiomes: []biomeRef{
				{id: 0, name: "Abyssal Trench"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{0, 1, 17},
			reproductionMethod: "Sub-sea mineral spore dispersal along seafloor hydrothermal currents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Chemosynthetic crust coating abyssal seabed basalt and hydrothermal rifts across %s.", b) },
			adaptations: []string{
				"Chemosynthetic sulfur oxidation generating metabolic energy in total darkness",
				"Piezophilic cell membranes functioning under thousands of atmospheres of pressure",
				"Metallic ion precipitation binding volcanic minerals into protective biofilms",
			},
		},
		// 11. Pelagic Noctilucent Dinoflagellate Swarm
		{
			formCategory: PlantFormSpire,
			growthForm:   "Pelagic Noctilucent Dinoflagellate Swarm",
			habitatType:  "aquatic",
			baseHeightM:  0.001,
			baseSpreadM:  20.0,
			nativeBiomes: []biomeRef{
				{id: 23, name: "Algal Sea"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Diurnal vertical migration and binary fission blooms in warm epipelagic currents",
			fieldNote:          func(b string) string { return fmt.Sprintf("Bioluminescent micro-flagellates flashing under tidal turbulence across %s.", b) },
			adaptations: []string{
				"Luciferin flash deterrence startling nocturnal planktivorous micro-grazers",
				"Positive phototaxis flagellar motors positioning cells at optimal light depths",
				"Photoprotective lipid stores shielding cellular structures from solar ultraviolet rays",
			},
		},
		// 12. Benthic Siliceous Diatomaceous Film
		{
			formCategory: PlantFormMat,
			growthForm:   "Benthic Siliceous Diatomaceous Film",
			habitatType:  "aquatic",
			baseHeightM:  0.003,
			baseSpreadM:  8.0,
			nativeBiomes: []biomeRef{
				{id: 2, name: "Continental Shelf / Shallows"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 2, 23},
			reproductionMethod: "Auxospore enlargement and benthic siliceous frustule division",
			fieldNote:          func(b string) string { return fmt.Sprintf("Dense benthic micro-algal film coating shallow seabed mineral sands in %s.", b) },
			adaptations: []string{
				"Nanostructured porous silica shells providing structural resilience under bottom currents",
				"Gliding motility along secreted polysaccharide tracks to avoid burial by sediment",
				"Broad-spectrum antenna pigments maximizing photon capture in murky water",
			},
		},
		// 13. Sub-Ice Cryophilic Phytoplankton Plume
		{
			formCategory: PlantFormMat,
			growthForm:   "Sub-Ice Cryophilic Phytoplankton Plume",
			habitatType:  "aquatic",
			baseHeightM:  0.002,
			baseSpreadM:  14.0,
			nativeBiomes: []biomeRef{
				{id: 8, name: "Polar Glacial Ice"},
				{id: 1, name: "Deep Ocean"},
			},
			compatibleBiomeIDs: []int{1, 8, 23},
			reproductionMethod: "Cryo-dormant spore plumes liberated along melting ice shelf margins",
			fieldNote:          func(b string) string { return fmt.Sprintf("Cold-hardy algal sheets adhering to submerged pack ice and polar ocean currents in %s.", b) },
			adaptations: []string{
				"Thermal hysteresis antifreeze proteins preventing ice crystallization inside cell walls",
				"Polyunsaturated fatty-acid membrane adaptations maintaining fluidity at 265 Kelvin",
				"Deep far-red harvesting pigments capturing faint light penetrating thick ice sheets",
			},
		},
		// 14. Deep Seafloor Hydrothermal Vent Biofilm
		{
			formCategory: PlantFormCushion,
			growthForm:   "Deep Seafloor Hydrothermal Vent Biofilm",
			habitatType:  "aquatic",
			baseHeightM:  0.012,
			baseSpreadM:  2.2,
			nativeBiomes: []biomeRef{
				{id: 0, name: "Abyssal Trench"},
				{id: 14, name: "Active Volcanic Caldera"},
			},
			compatibleBiomeIDs: []int{0, 1, 14, 15},
			reproductionMethod: "Thermal buoyant plume dispersal along seafloor hydrothermal circulation",
			fieldNote:          func(b string) string { return fmt.Sprintf("Chemosynthetic microbial carpets encrusting superheated mineral chimneys in %s.", b) },
			adaptations: []string{
				"Thermostable sulfur-oxidizing enzymes active up to 390 Kelvin near hydrothermal orifices",
				"Heavy metal precipitation into insoluble mineral matrices preventing cellular toxicity",
				"Chemoautotrophic ATP generation powered by dissolved volcanic hydrogen-sulfide",
			},
		},
		// 15. Intertidal Halophilic Extremophile Crust
		{
			formCategory: PlantFormMat,
			growthForm:   "Intertidal Halophilic Extremophile Crust",
			habitatType:  "amphibious",
			baseHeightM:  0.006,
			baseSpreadM:  4.5,
			nativeBiomes: []biomeRef{
				{id: 3, name: "Coastal Alluvial Basin"},
				{id: 2, name: "Continental Shelf / Shallows"},
			},
			compatibleBiomeIDs: []int{2, 3, 22},
			reproductionMethod: "Tidal wash spore dispersal and mucilage sheath expansion",
			fieldNote:          func(b string) string { return fmt.Sprintf("Resilient microbial crust binding hypersaline tidal flats and lagoons in %s.", b) },
			adaptations: []string{
				"High-density photoprotective pigments shielding against solar ultraviolet glare",
				"Osmolyte trehalose accumulation buffering cells against fluctuating marine salinity",
				"Desiccation-resistant spore sheets surviving complete low-tide sun-baking",
			},
		},
		// 16. Cryogenic Liquid Methane Micro-Bloom
		{
			formCategory: PlantFormMat,
			growthForm:   "Cryogenic Liquid Methane Micro-Bloom",
			habitatType:  "aquatic",
			baseHeightM:  0.002,
			baseSpreadM:  10.0,
			nativeBiomes: []biomeRef{
				{id: 17, name: "Hydrocarbon Methane Sea"},
			},
			compatibleBiomeIDs: []int{17, 1, 23},
			reproductionMethod: "Athermal hydrocarbon budding along methane sea thermoclines",
			fieldNote:          func(b string) string { return fmt.Sprintf("Non-aqueous photosynthetic blooms drifting through supercooled hydrocarbon oceans in %s.", b) },
			adaptations: []string{
				"Non-polar hydrocarbon-stable liposomes resisting dissolution in liquid methane",
				"Silica frustule buoyancy regulation keeping colonies in the photic epipelagic zone",
				"Deep infrared absorption complexes tuned to dim far-red twilight illumination",
			},
		},
	}
}
