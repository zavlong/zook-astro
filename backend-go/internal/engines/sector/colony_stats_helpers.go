package sector

import (
	"fmt"
	"math"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// ColonyPopulationStats mirrors ColonyPopulationStats in colonyStatsGen.ts.
type ColonyPopulationStats struct {
	Total                int64   `json:"total"`
	TotalFormatted       string  `json:"totalFormatted"`
	OrbitalCrew          int64   `json:"orbitalCrew"`
	OrbitalCrewFormatted string  `json:"orbitalCrewFormatted"`
	GrowthRatePct        float64 `json:"growthRatePct"`
	UrbanizationPct      int     `json:"urbanizationPct"`
	HabitabilityPct      int     `json:"habitabilityPct"`
	HabitatMode          string  `json:"habitatMode"`
	StabilityPct         int     `json:"stabilityPct"`
	MoralePct            int     `json:"moralePct"`
}

// ColonyTechStats mirrors ColonyTechStats in colonyStatsGen.ts.
type ColonyTechStats struct {
	Tier           int      `json:"tier"`
	TierRoman      string   `json:"tierRoman"`
	TechLevel      float64  `json:"techLevel"`
	KardashevIndex string   `json:"kardashevIndex"`
	PhysicsRp      int      `json:"physicsRp"`
	EngineeringRp  int      `json:"engineeringRp"`
	SocietyRp      int      `json:"societyRp"`
	TotalRp        int      `json:"totalRp"`
	AutomationPct  int      `json:"automationPct"`
	Breakthroughs  []string `json:"breakthroughs"`
}

// ColonyResourceFlows mirrors ColonyResourceFlows in colonyStatsGen.ts.
type ColonyResourceFlows struct {
	Energy        int    `json:"energy"`
	Minerals      int    `json:"minerals"`
	Alloys        int    `json:"alloys"`
	Food          int    `json:"food"`
	ConsumerGoods int    `json:"consumerGoods"`
	Exotics       int    `json:"exotics"`
	ExoticLabel   string `json:"exoticLabel"`
}

// ColonyEconomyStats mirrors ColonyEconomyStats in colonyStatsGen.ts.
type ColonyEconomyStats struct {
	GDPBillions         float64             `json:"gdpBillions"`
	GDPFormatted        string              `json:"gdpFormatted"`
	GDPPerCapitaCr      int                 `json:"gdpPerCapitaCr"`
	NetBalanceBillions  float64             `json:"netBalanceBillions"`
	NetBalanceFormatted string              `json:"netBalanceFormatted"`
	InfrastructureClass string              `json:"infrastructureClass"`
	InfrastructureScore int                 `json:"infrastructureScore"`
	Flows               ColonyResourceFlows `json:"flows"`
	PrimaryExports      []string            `json:"primaryExports"`
}

// ColonyStatusReport mirrors ColonyStatusReport in colonyStatsGen.ts.
type ColonyStatusReport struct {
	StationName      string                `json:"stationName"`
	StationArchetype string                `json:"stationArchetype"`
	HostName         string                `json:"hostName"`
	HostClass        string                `json:"hostClass"`
	IsMoon           bool                  `json:"isMoon"`
	Designation      string                `json:"designation"`
	Empire           SectorEmpire          `json:"empire"`
	ColonyAgeYears   int                   `json:"colonyAgeYears"`
	Population       ColonyPopulationStats `json:"population"`
	Tech             ColonyTechStats       `json:"tech"`
	Economy          ColonyEconomyStats    `json:"economy"`
}

// ColonyClaimInfo carries empire claim details for GenerateColonyStatusReport.
type ColonyClaimInfo struct {
	Empire      SectorEmpire `json:"empire"`
	Key         string       `json:"key"`
	Designation string       `json:"designation"`
}

// FormatColonyPop mirrors formatColonyPop in colonyStatsGen.ts.
func FormatColonyPop(n float64) string {
	if math.IsNaN(n) || math.IsInf(n, 0) || n <= 0 {
		return "0"
	}
	if n >= 1e9 {
		if n >= 1e10 {
			return fmt.Sprintf("%.1fB", n/1e9)
		}
		return fmt.Sprintf("%.2fB", n/1e9)
	}
	if n >= 1e6 {
		if n >= 1e8 {
			return fmt.Sprintf("%.0fM", n/1e6)
		}
		return fmt.Sprintf("%.1fM", n/1e6)
	}
	if n >= 1e3 {
		if n >= 1e5 {
			return fmt.Sprintf("%.0fK", n/1e3)
		}
		return fmt.Sprintf("%.1fK", n/1e3)
	}
	return fmt.Sprintf("%d", int64(JSRound(n)))
}

// FormatGalacticCredits mirrors formatGalacticCredits in colonyStatsGen.ts.
func FormatGalacticCredits(billions float64) string {
	abs := math.Abs(billions)
	sign := ""
	if billions < 0 {
		sign = "-"
	}
	if abs >= 1000 {
		if abs >= 10000 {
			return fmt.Sprintf("%s%.1f T Cr", sign, abs/1000)
		}
		return fmt.Sprintf("%s%.2f T Cr", sign, abs/1000)
	}
	if abs >= 1 {
		if abs >= 100 {
			return fmt.Sprintf("%s%.0f B Cr", sign, abs)
		}
		return fmt.Sprintf("%s%.1f B Cr", sign, abs)
	}
	m := int(JSRound(abs * 1000))
	if m < 1 {
		m = 1
	}
	return fmt.Sprintf("%s%d M Cr", sign, m)
}

// GetStationArchetypeLabel mirrors getStationArchetypeLabel in colonyStatsGen.ts.
func GetStationArchetypeLabel(designation string) string {
	switch designation {
	case "Capital":
		return "Imperial Citadel Starbase"
	case "Mining Outpost":
		return "Orbital Ore Refinery & Mass-Driver"
	case "Research Station":
		return "Deep-Space Observatory & Xenology Array"
	case "Industrial Hub":
		return "Orbital Drydock Shipyard & Foundry"
	case "Agri-World":
		return "Orbital Hydroponic Bio-Dome Hub"
	case "Tourism Station":
		return "Orbital Panorama Resort & Vista Ring"
	case "Trade Station":
		return "Interstellar Free-Port & Cargo Exchange"
	default:
		return "Stanford Torus Ring Station"
	}
}

var callsignNouns = map[string][]string{
	"Capital":          {"Citadel", "Aegis", "Crown", "Sovereign", "Highspire", "Throne"},
	"Colony":           {"Haven", "Spire", "Torus", "Anchor", "Horizon", "Landing"},
	"Mining Outpost":   {"Refinery", "Foundry", "Driver", "Bore", "Shaft", "Rig"},
	"Research Station": {"Observatory", "Array", "Archive", "Prism", "Lens", "Nexus"},
	"Industrial Hub":   {"Drydock", "Forge", "Gantry", "Works", "Anvil", "Yard"},
	"Agri-World":       {"Arbor", "Canopy", "Verdant", "Bio-Ring", "Terrace", "Silo"},
	"Tourism Station":  {"Vista", "Promenade", "Belvedere", "Solarium", "Resort", "Pavilion"},
	"Trade Station":    {"Exchange", "Freeport", "Bazaar", "Concourse", "Hub", "Emporium"},
}

var callsignSuffixes = []string{"Prime", "Alpha", "I", "01", "Central", "Station", "High", "Beacon"}

var techPoolByDes = map[string][]string{
	"Capital":          {"Orbital Ring Elevators", "Quantum Fleet Relay", "Macro-Civic AI Governance", "Subspace Diplomatic Core", "Fusion Grid Redundancy", "Metropolitan Arcology Spires"},
	"Colony":           {"Closed-Loop Bio-Scrubbers", "Modular Habitat Printing", "Orbital Shuttle Tethers", "Regional Fusion Microgrids", "Atmospheric Telemetry Net", "Autonomous Cargo Barges"},
	"Mining Outpost":   {"Electromagnetic Mass-Drivers", "Zero-G Ore Smelting", "Autonomous Bore Swarms", "Tidal Tether Counterweights", "Plasma Cutter Arrays", "Volatile Ice Cracking"},
	"Research Station": {"Gravitational Interferometry", "Xeno-Biosphere Containment", "Sub-Planck Sensor Array", "Cryo-Sample Sequencing", "Deep-Core Tomography", "Quantum Simulation Clusters"},
	"Industrial Hub":   {"Orbital Keel Drydocks", "Zero-G Alloy Sintering", "Magnetic Crane Gantries", "Bulk Matter Replicators", "Automated Freight Rings", "High-Temp Foundry Shields"},
	"Agri-World":       {"Photonic Hydroponic Domes", "Synthetic Nitrogen Fixing", "Algal Protein Bioreactors", "Orbital Climate Mirrors", "Pollinator Drone Swarms", "Cryo-Grain Preservation"},
	"Tourism Station":  {"Zero-G Panorama Concourses", "Sub-Orbital Pleasure Shuttles", "Holographic Vista Domes", "Adaptive Gravity Suites", "Cryo-Spa Bio-Pavilions", "Orbital Aurora Viewing Arrays"},
	"Trade Station":    {"Automated Bulk Cargo Berths", "Subspace Clearinghouse Ledgers", "Modular Freight Transfer Rings", "Zero-G Customs Scanners", "Deep-Space Fuel Depot Tethers", "High-Frequency Market Relays"},
}

func computeColonyHabitabilityPct(
	empire SectorEmpire,
	tempK, pressureBar, gravityG float64,
	hasLiquid, hasBiosphere, isNoSurface, isIcy bool,
	rng *prng.Mulberry32,
) int {
	phen := empire.Phenotype.ID
	if phen == "synthetic" || phen == "energy" {
		base := 78.0
		if isNoSurface {
			base = 68.0
		}
		return int(JSRound(Clamp(base+(rng.Next()-0.3)*18, 55, 98)))
	}
	if isNoSurface {
		return int(JSRound(Clamp(16+rng.Next()*14, 12, 34)))
	}

	score := 88.0
	idealTemp := 288.0
	tempTol := 42.0
	switch phen {
	case "reptilian":
		idealTemp, tempTol = 304, 52
	case "lithoid":
		idealTemp, tempTol = 295, 140
	case "aquatic", "molluscoid":
		idealTemp = 286
	}
	tempDiff := math.Abs(tempK - idealTemp)
	score -= math.Max(0, tempDiff-14) * (58.0 / tempTol)

	if pressureBar < 0.05 {
		if phen == "lithoid" {
			score -= 14
		} else {
			score -= 36
		}
	} else if pressureBar < 0.3 {
		if phen == "lithoid" {
			score -= 6
		} else {
			score -= 18
		}
	} else if pressureBar > 6 {
		if phen == "aquatic" {
			score -= 8
		} else {
			score -= 28
		}
	} else if pressureBar > 2.5 {
		score -= 12
	}

	if gravityG < 0.3 {
		score -= 16
	} else if gravityG > 1.8 {
		score -= 24
	} else if gravityG > 1.35 {
		score -= 10
	}

	if hasBiosphere {
		score += 14
	} else if hasLiquid {
		score += 8
	}
	if isIcy && phen != "aquatic" && phen != "lithoid" {
		score -= 12
	}
	if phen == "aquatic" && hasLiquid {
		score += 10
	}
	if phen == "plantoid" && hasBiosphere {
		score += 8
	}
	return int(JSRound(Clamp(score+(rng.Next()-0.5)*8, 8, 99)))
}

func chooseHabitatMode(phenID string, habPct int, isNoSurface, hasLiquid, isIcy bool, coveragePct, tempK float64) string {
	if isNoSurface {
		return "Orbital Centrifuge Arks"
	}
	if phenID == "synthetic" {
		return "Machine Server Arcologies"
	}
	if phenID == "energy" {
		return "Magnetospheric Containment Spires"
	}
	if phenID == "aquatic" && hasLiquid && coveragePct >= 65 {
		return "Pelagic Sea-Steads"
	}
	if habPct >= 68 && !isIcy && tempK >= 245 && tempK <= 325 {
		if hasLiquid && coveragePct >= 75 {
			return "Floating Archipelago Cities"
		}
		return "Open Biosphere Cities"
	}
	if isIcy || tempK < 210 {
		return "Sub-Glacial Thermal Vaults"
	}
	if phenID == "lithoid" || tempK > 520 {
		return "Subterranean Lithic Warrens"
	}
	return "Pressurized Arcology Domes"
}
