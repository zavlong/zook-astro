package architect

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// ParseImportedSectorData parses either a Zook Sector JSON bundle or Stellaris static_galaxy_scenario script.
func ParseImportedSectorData(rawText string) (ParsedSectorImportResult, error) {
	trimmed := strings.TrimSpace(rawText)
	if trimmed == "" {
		return ParsedSectorImportResult{}, errors.New("architect: import text is empty")
	}
	if strings.HasPrefix(trimmed, "{") {
		var bundle SectorExportBundle
		if err := json.Unmarshal([]byte(trimmed), &bundle); err == nil && len(bundle.GridData.Systems) > 0 {
			for i := range bundle.GridData.Systems {
				if bundle.GridData.Systems[i].SysResult != nil {
					sanitizeRealisticSystem(bundle.GridData.Systems[i].SysResult)
				}
			}
			return ParsedSectorImportResult{
				SourceFormat:   "stargen-sector",
				Config:         bundle.GridData.Config,
				GridData:       bundle.GridData,
				Empires:        bundle.Empires,
				ActiveEmpireID: bundle.ActiveEmpireID,
			}, nil
		}
		var grid SectorHexGridData
		if err := json.Unmarshal([]byte(trimmed), &grid); err == nil && len(grid.Systems) > 0 {
			for i := range grid.Systems {
				if grid.Systems[i].SysResult != nil {
					sanitizeRealisticSystem(grid.Systems[i].SysResult)
				}
			}
			return ParsedSectorImportResult{SourceFormat: "stargen-sector", Config: grid.Config, GridData: grid}, nil
		}
		return ParsedSectorImportResult{}, errors.New("architect: unrecognized sector JSON structure")
	}
	return parseStellarisStaticGalaxyText(trimmed)
}

var (
	sysBlockStartRe = regexp.MustCompile(`\bsystem\s*=\s*\{`)
	hlBlockRe       = regexp.MustCompile(`\badd_hyperlane\s*=\s*\{([^}]*)\}`)
)

func parseStellarisStaticGalaxyText(text string) (ParsedSectorImportResult, error) {
	extractNum := func(key string) (float64, bool) {
		re := regexp.MustCompile(`(?i)#\s*` + key + `\s*=\s*([+-]?\d+(?:\.\d+)?)`)
		m := re.FindStringSubmatch(text)
		if len(m) < 2 {
			return 0, false
		}
		v, err := strconv.ParseFloat(m[1], 64)
		return v, err == nil
	}
	extractStr := func(key string) string {
		re := regexp.MustCompile(`(?i)#\s*` + key + `\s*=\s*"([^"]+)"`)
		if m := re.FindStringSubmatch(text); len(m) >= 2 {
			return m[1]
		}
		return ""
	}

	headerSlice := text
	if loc := sysBlockStartRe.FindStringIndex(text); loc != nil {
		headerSlice = text[:loc[0]]
	}
	scenarioName := "Imported Stellaris Sector"
	if m := regexp.MustCompile(`\bname\s*=\s*"([^"]+)"`).FindStringSubmatch(headerSlice); len(m) >= 2 {
		scenarioName = m[1]
	} else if s := extractStr("sector_name"); s != "" {
		scenarioName = s
	}

	seed := (SeedFromID(scenarioName) % 90000) + 1000
	if v, ok := extractNum("sector_seed"); ok {
		seed = int64(v)
	}
	columns, rows := 20, 20
	if v, ok := extractNum("columns"); ok {
		columns = int(clampFloat(math.Round(v), 4, 100))
	}
	if v, ok := extractNum("rows"); ok {
		rows = int(clampFloat(math.Round(v), 4, 100))
	}
	meanAge, ageSigma := 4.8, 1.8
	if v, ok := extractNum("mean_age"); ok {
		meanAge = v
	}
	if v, ok := extractNum("age_sigma"); ok {
		ageSigma = v
	}
	metMean, metSigma := 0.04, 0.22
	if v, ok := extractNum("metallicity_mean"); ok {
		metMean = v
	}
	if v, ok := extractNum("metallicity_sigma"); ok {
		metSigma = v
	}
	coord := extractStr("sector_coord")
	hasNebComment := regexp.MustCompile(`(?i)#\s*has_nebula\s*=\s*(yes|true)`).MatchString(text)

	type rawSys struct {
		stellarisID, name, zookID, coord, primaryClass, spectralCat, colorHex, archName string
		stX, stY                                                                        float64
		col, row, nStars, planetCount, beltCount                                        int
		hasCol, hasRow, hasPx, hasPc, hasInf, hasMass, hasAge, hasFeh, hasHab           bool
		pixelX, pixelY, parsecX, parsecY, infRad, sysMass, ageGyr, feh, teff, lum       float64
		isRemnant, hasHomeFlag                                                          bool
		spawnWeight                                                                     int
	}
	var rawSystems []rawSys

	locs := sysBlockStartRe.FindAllStringIndex(text, -1)
	for _, loc := range locs {
		openIdx := loc[1] - 1
		depth := 0
		endIdx := openIdx
		for i := openIdx; i < len(text); i++ {
			if text[i] == '{' {
				depth++
			} else if text[i] == '}' {
				depth--
				if depth == 0 {
					endIdx = i
					break
				}
			}
		}
		block := text[openIdx+1 : endIdx]
		rs := rawSys{
			stellarisID: strconv.Itoa(len(rawSystems)),
			name:        fmt.Sprintf("System %d", len(rawSystems)+1),
			nStars:      1,
		}
		if m := regexp.MustCompile(`\bid\s*=\s*"?([^"\s#}]+)"?`).FindStringSubmatch(block); len(m) >= 2 {
			rs.stellarisID = m[1]
		}
		if m := regexp.MustCompile(`\bname\s*=\s*"([^"]*)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.name = m[1]
		}
		if pm := regexp.MustCompile(`\bposition\s*=\s*\{([^}]*)\}`).FindStringSubmatch(block); len(pm) >= 2 {
			if xm := regexp.MustCompile(`\bx\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(pm[1]); len(xm) >= 2 {
				rs.stX, _ = strconv.ParseFloat(xm[1], 64)
			}
			if ym := regexp.MustCompile(`\by\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(pm[1]); len(ym) >= 2 {
				rs.stY, _ = strconv.ParseFloat(ym[1], 64)
			}
		}
		if m := regexp.MustCompile(`#\s*zook_id\s*=\s*"([^"]+)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.zookID = m[1]
		}
		if m := regexp.MustCompile(`#\s*coord\s*=\s*"([^"]+)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.coord = m[1]
		}
		if m := regexp.MustCompile(`#\s*col\s*=\s*(\d+)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.col, _ = strconv.Atoi(m[1])
			rs.hasCol = true
		}
		if m := regexp.MustCompile(`#\s*row\s*=\s*(\d+)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.row, _ = strconv.Atoi(m[1])
			rs.hasRow = true
		}
		if m := regexp.MustCompile(`#\s*pixel_pos\s*=\s*\{\s*x\s*=\s*([+-]?\d+(?:\.\d+)?)\s+y\s*=\s*([+-]?\d+(?:\.\d+)?)\s*\}`).FindStringSubmatch(block); len(m) >= 3 {
			rs.pixelX, _ = strconv.ParseFloat(m[1], 64)
			rs.pixelY, _ = strconv.ParseFloat(m[2], 64)
			rs.hasPx = true
		}
		if m := regexp.MustCompile(`#\s*parsec_pos\s*=\s*\{\s*x\s*=\s*([+-]?\d+(?:\.\d+)?)\s+y\s*=\s*([+-]?\d+(?:\.\d+)?)\s*\}`).FindStringSubmatch(block); len(m) >= 3 {
			rs.parsecX, _ = strconv.ParseFloat(m[1], 64)
			rs.parsecY, _ = strconv.ParseFloat(m[2], 64)
			rs.hasPc = true
		}
		if m := regexp.MustCompile(`#\s*influence_radius\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.infRad, _ = strconv.ParseFloat(m[1], 64)
			rs.hasInf = true
		}
		if m := regexp.MustCompile(`#\s*sys_mass_sol\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.sysMass, _ = strconv.ParseFloat(m[1], 64)
			rs.hasMass = true
		}
		if m := regexp.MustCompile(`#\s*age_gyr\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.ageGyr, _ = strconv.ParseFloat(m[1], 64)
			rs.hasAge = true
		}
		if m := regexp.MustCompile(`#\s*metallicity_feh\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.feh, _ = strconv.ParseFloat(m[1], 64)
			rs.hasFeh = true
		}
		if m := regexp.MustCompile(`#\s*primary_class\s*=\s*"([^"]+)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.primaryClass = m[1]
		}
		if m := regexp.MustCompile(`#\s*spectral_cat\s*=\s*"([^"]+)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.spectralCat = m[1]
		}
		if m := regexp.MustCompile(`#\s*color_hex\s*=\s*"([^"]+)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.colorHex = m[1]
		}
		if m := regexp.MustCompile(`#\s*arch_name\s*=\s*"([^"]+)"`).FindStringSubmatch(block); len(m) >= 2 {
			rs.archName = m[1]
		}
		if m := regexp.MustCompile(`#\s*n_stars\s*=\s*(\d+)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.nStars, _ = strconv.Atoi(m[1])
		}
		if m := regexp.MustCompile(`#\s*planet_count\s*=\s*(\d+)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.planetCount, _ = strconv.Atoi(m[1])
		}
		if m := regexp.MustCompile(`#\s*belt_count\s*=\s*(\d+)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.beltCount, _ = strconv.Atoi(m[1])
		}
		if m := regexp.MustCompile(`#\s*teff_k\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.teff, _ = strconv.ParseFloat(m[1], 64)
		}
		if m := regexp.MustCompile(`#\s*lum_lsun\s*=\s*([+-]?\d+(?:\.\d+)?)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.lum, _ = strconv.ParseFloat(m[1], 64)
		}
		rs.isRemnant = regexp.MustCompile(`(?i)#\s*is_remnant\s*=\s*yes`).MatchString(block)
		rs.hasHab = regexp.MustCompile(`(?i)#\s*candidate_habitable\s*=\s*yes`).MatchString(block)
		rs.hasHomeFlag = regexp.MustCompile(`(?i)empire_home_system`).MatchString(block)
		if m := regexp.MustCompile(`spawn_weight\s*=\s*\{\s*base\s*=\s*(\d+)`).FindStringSubmatch(block); len(m) >= 2 {
			rs.spawnWeight, _ = strconv.Atoi(m[1])
		}
		rawSystems = append(rawSystems, rs)
	}
	if len(rawSystems) == 0 {
		return ParsedSectorImportResult{}, errors.New("architect: no system blocks found in Stellaris static galaxy script")
	}

	const sectorW, sectorH, hexCX, hexCY, hexR = 2400.0, 2400.0, 1200.0, 1200.0, 1120.0
	parsecW := math.Max(20, float64(columns*5))
	parsecH := math.Max(20, float64(rows*5))

	maxExtent := 1.0
	for _, s := range rawSystems {
		if r := math.Hypot(s.stX, s.stY); r > maxExtent {
			maxExtent = r
		}
	}
	stScale := (hexR * 0.85) / math.Max(100, maxExtent)

	usedCoords := map[string]bool{}
	stIDToSys := map[string]SectorHexSystem{}
	systems := make([]SectorHexSystem, 0, len(rawSystems))

	for idx, raw := range rawSystems {
		px := roundTo(hexCX+raw.stX*stScale, 1)
		py := roundTo(hexCY+raw.stY*stScale, 1)
		if raw.hasPx {
			px, py = raw.pixelX, raw.pixelY
		}
		pcX := roundTo((px/sectorW)*parsecW, 1)
		pcY := roundTo((py/sectorH)*parsecH, 1)
		if raw.hasPc {
			pcX, pcY = raw.parsecX, raw.parsecY
		}
		col := int(clampFloat(math.Ceil((px/sectorW)*float64(columns)), 1, float64(columns)))
		if raw.hasCol {
			col = raw.col
		}
		row := int(clampFloat(math.Ceil((py/sectorH)*float64(rows)), 1, float64(rows)))
		if raw.hasRow {
			row = raw.row
		}
		hc := raw.coord
		if hc == "" {
			hc = formatHexCoord(col, row)
		}
		for attempt := 0; usedCoords[hc] && attempt < 200; attempt++ {
			col = ((col + attempt) % columns) + 1
			if (attempt+1)%columns == 0 {
				row = (row % rows) + 1
			}
			hc = formatHexCoord(col, row)
		}
		usedCoords[hc] = true

		sysID := raw.zookID
		if sysID == "" {
			sysID = fmt.Sprintf("SYS-%s-%d", hc, (SeedFromID(fmt.Sprintf("%s_%s_%d", raw.stellarisID, raw.name, seed))%9000)+1000)
		}
		rng := newLehmerPRNG(SeedFromID(sysID))
		sysMass := raw.sysMass
		if !raw.hasMass {
			if raw.hasHomeFlag || raw.spawnWeight >= 50 {
				sysMass = roundTo(0.82+rng.Next()*0.42, 3)
			} else {
				sysMass = roundTo(0.18+math.Pow(rng.Next(), 1.6)*2.4, 3)
			}
		}
		sysAge := raw.ageGyr
		if !raw.hasAge {
			sysAge = roundTo(clampFloat(meanAge+(rng.Next()-0.5)*ageSigma*2, 0.3, 12.2), 2)
		}
		sysFeh := raw.feh
		if !raw.hasFeh {
			sysFeh = roundTo(clampFloat(metMean+(rng.Next()-0.5)*metSigma*2, -1.5, 0.45), 2)
		}
		stNode := getStarStats(math.Max(0.05, sysMass), sysAge, sysFeh, "A")
		primClass := raw.primaryClass
		if primClass == "" {
			primClass = stNode.SpectralType
		}
		isRem := raw.isRemnant || strings.Contains(strings.ToLower(stNode.Category), "remnant")
		specCat := raw.spectralCat
		if specCat == "" {
			specCat = classifySpectralCatFromType(primClass, isRem)
		}
		colHex := raw.colorHex
		if colHex == "" {
			colHex = stNode.ColorHex
		}
		infRad := 32.0
		if raw.hasInf {
			infRad = raw.infRad
		}
		teff := stNode.Teff
		if raw.teff > 0 {
			teff = raw.teff
		}
		lum := stNode.LumNum
		if raw.lum > 0 {
			lum = raw.lum
		}
		archName := raw.archName
		if archName == "" {
			archName = "Single Star"
		}
		name := raw.name
		if name == "" {
			name = fmt.Sprintf("System %d", idx+1)
		}
		hs := SectorHexSystem{
			ID: sysID, Name: name, Coord: hc, Col: col, Row: row, X: px, Y: py,
			ParsecX: pcX, ParsecY: pcY, InfluenceRadius: infRad,
			PrimaryClass: primClass, SpectralCat: specCat, Mass: sysMass, PrimaryMass: stNode.Mass,
			Age: sysAge, Metallicity: sysFeh, Teff: teff, LumLsun: lum,
			ColorHex: colHex, GlowColor: colHex, IsRemnant: isRem, NStars: raw.nStars,
			ArchName: archName, PlanetCount: raw.planetCount, BeltCount: raw.beltCount,
			CandidateHabitable: raw.hasHab, IsGiantSystem: sysMass >= 10,
		}
		systems = append(systems, hs)
		stIDToSys[raw.stellarisID] = hs
	}

	var hyperlanes []SectorHyperlane
	for _, m := range hlBlockRe.FindAllStringSubmatch(text, -1) {
		body := m[1]
		fm := regexp.MustCompile(`\bfrom\s*=\s*"?([^"\s#}]+)"?`).FindStringSubmatch(body)
		tm := regexp.MustCompile(`\bto\s*=\s*"?([^"\s#}]+)"?`).FindStringSubmatch(body)
		if len(fm) < 2 || len(tm) < 2 {
			continue
		}
		src, ok1 := stIDToSys[fm[1]]
		tgt, ok2 := stIDToSys[tm[1]]
		if !ok1 || !ok2 || src.ID == tgt.ID {
			continue
		}
		lenPx := roundTo(math.Hypot(tgt.X-src.X, tgt.Y-src.Y), 1)
		lenLy := roundTo(math.Hypot(tgt.ParsecX-src.ParsecX, tgt.ParsecY-src.ParsecY)*3.26156, 1)
		hyperlanes = append(hyperlanes, SectorHyperlane{
			ID: fmt.Sprintf("HL-%s__%s", src.ID, tgt.ID), SourceID: src.ID, TargetID: tgt.ID,
			SourceCoord: src.Coord, TargetCoord: tgt.Coord,
			X1: src.X, Y1: src.Y, X2: tgt.X, Y2: tgt.Y, LengthPx: lenPx, LengthLy: lenLy,
		})
	}

	hasNeb := hasNebComment || regexp.MustCompile(`(?m)^[^#]*\bnebula\s*=\s*\{`).MatchString(text)
	totalHexes := columns * rows
	densVal := roundTo(float64(len(systems))/math.Max(1, float64(totalHexes)), 2)
	if v, ok := extractNum("density"); ok {
		densVal = clampFloat(v, 0.05, 3.5)
	}
	cfg := SectorHexConfig{
		Seed: seed, Name: scenarioName, Coord: coord, Columns: columns, Rows: rows,
		Density: densVal, MeanAge: meanAge, AgeSigma: ageSigma,
		MetallicityMean: metMean, MetallicitySigma: metSigma, HasNebula: hasNeb,
	}
	stats := SectorStats{
		TotalHexes: totalHexes, OccupiedHexes: len(systems),
		OccupancyPct:   math.Round(float64(len(systems)) / math.Max(1, float64(totalHexes)) * 100),
		HyperlaneCount: len(hyperlanes),
	}
	for _, s := range systems {
		stats.TotalStars += s.NStars
		switch s.SpectralCat {
		case "ob":
			stats.OBCount++
		case "af":
			stats.AFCount++
		case "g":
			stats.GCount++
		case "km":
			stats.KMCount++
		case "remnant":
			stats.RemnantCount++
		}
		if s.NStars > 1 {
			stats.MultipleSystemCount++
		}
		if s.Mass >= 3.0 {
			stats.HeavyMassCount++
		}
		if s.IsGiantSystem {
			stats.GiantCount++
		}
		if s.CandidateHabitable {
			stats.HabitableCount++
		}
		if s.IsRemnant || !strings.HasSuffix(s.PrimaryClass, "V") {
			stats.NonMsCount++
		}
	}
	intColor := extractStr("integrated_color_hex")
	if intColor == "" {
		intColor = "#38bdf8"
	}
	grid := SectorHexGridData{
		Config: cfg, SectorWidth: sectorW, SectorHeight: sectorH, ParsecWidth: parsecW, ParsecHeight: parsecH,
		Systems: systems, Hyperlanes: hyperlanes, IntegratedColorHex: intColor,
		HasNebula: hasNeb, HexRadius: hexR, HexCenterX: hexCX, HexCenterY: hexCY, Stats: stats,
	}
	return ParsedSectorImportResult{SourceFormat: "stellaris-static-galaxy", Config: cfg, GridData: grid}, nil
}
