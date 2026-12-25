package architect

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// StellarisImportConversionConfig controls conversion of Stellaris orbit units and sizes to physical AU / Earth radii.
type StellarisImportConversionConfig struct {
	DistanceMode                    string  `json:"distanceMode"` // "power_law" | "linear"
	StellarisUnitsPerAU             float64 `json:"stellarisUnitsPerAU"`
	PowerLawScale                   float64 `json:"powerLawScale"`
	PowerLawExponent                float64 `json:"powerLawExponent"`
	PowerLawOffset                  float64 `json:"powerLawOffset"`
	CumulativeOrbitDistance         bool    `json:"cumulativeOrbitDistance"`
	PlanetSizeScaleFactor           float64 `json:"planetSizeScaleFactor"`
	StellarisSizeAtOneEarthRadius   float64 `json:"stellarisSizeAtOneEarthRadius"`
	PreferCommentedStargenTelemetry bool    `json:"preferCommentedStargenTelemetry"`
}

// DefaultStellarisImportConfig returns the standard Stellaris import configuration.
func DefaultStellarisImportConfig() StellarisImportConversionConfig {
	return StellarisImportConversionConfig{
		DistanceMode:                    "power_law",
		StellarisUnitsPerAU:             30,
		PowerLawScale:                   50,
		PowerLawExponent:                0.667,
		PowerLawOffset:                  0,
		CumulativeOrbitDistance:         true,
		PlanetSizeScaleFactor:           1.0,
		StellarisSizeAtOneEarthRadius:   16,
		PreferCommentedStargenTelemetry: false,
	}
}

type ParsedStellarisBodyBlock struct {
	Keyword           string                     `json:"keyword"`
	Name              string                     `json:"name"`
	StellarisClass    string                     `json:"stellarisClass"`
	Size              float64                    `json:"size"`
	OrbitDistance     float64                    `json:"orbitDistance"`
	OrbitAngle        float64                    `json:"orbitAngle"`
	HasRing           bool                       `json:"hasRing"`
	Count             int                        `json:"count"`
	ChangeOrbitBefore float64                    `json:"changeOrbitBefore"`
	Moons             []ParsedStellarisBodyBlock `json:"moons"`
	CommentTelemetry  map[string]string          `json:"commentTelemetry"`
}

type ParsedStellarisBelt struct {
	Type             string            `json:"type"`
	Radius           float64           `json:"radius"`
	CommentTelemetry map[string]string `json:"commentTelemetry"`
}

type ParsedStellarisInitializer struct {
	ID                     string                     `json:"id"`
	Name                   string                     `json:"name"`
	SystemClass            string                     `json:"systemClass"`
	Belts                  []ParsedStellarisBelt      `json:"belts"`
	Planets                []ParsedStellarisBodyBlock `json:"planets"`
	SystemCommentTelemetry map[string]string          `json:"systemCommentTelemetry"`
}

var (
	minMaxRe      = regexp.MustCompile(`(?i)min\s*=\s*(-?\d+(?:\.\d+)?)\s+max\s*=\s*(-?\d+(?:\.\d+)?)`)
	numTokenRe    = regexp.MustCompile(`-?\d+(?:\.\d+)?`)
	topBlockRe    = regexp.MustCompile(`^\s*([a-zA-Z0-9_.-]+)\s*=\s*\{`)
	changeOrbRe   = regexp.MustCompile(`(?i)^change_orbit\s*=\s*(\{[^}]*\}|-?\d+(?:\.\d+)?)`)
	astDistRe     = regexp.MustCompile(`(?i)^asteroids_distance\s*=\s*(\{[^}]*\}|-?\d+(?:\.\d+)?)`)
	nestedBlockRe = regexp.MustCompile(`(?i)^(moon|init_effect|orbit_angle|orbit_distance|size|count|flags)\s*=\s*\{`)
	subBlockRe    = regexp.MustCompile(`^([a-zA-Z0-9_]+)\s*=\s*\{`)
	trimQuotesRe  = regexp.MustCompile(`^["']|["']$`)
)

func cleanStellarisName(rawName, fallback string) string {
	if rawName == "" {
		return fallback
	}
	cleaned := trimQuotesRe.ReplaceAllString(strings.TrimSpace(rawName), "")
	cleaned = strings.TrimPrefix(cleaned, "NAME_")
	cleaned = strings.TrimSpace(strings.ReplaceAll(cleaned, "_", " "))
	if cleaned == "" {
		return fallback
	}
	return cleaned
}

func parseNumericOrRange(valStr string) float64 {
	s := strings.TrimSpace(valStr)
	if m := minMaxRe.FindStringSubmatch(s); len(m) >= 3 {
		a, _ := strconv.ParseFloat(m[1], 64)
		b, _ := strconv.ParseFloat(m[2], 64)
		return (a + b) / 2.0
	}
	if m := numTokenRe.FindString(s); m != "" {
		v, _ := strconv.ParseFloat(m, 64)
		return v
	}
	return 0
}

func extractCommentTelemetry(lines []string) map[string]string {
	m := make(map[string]string)
	for _, line := range lines {
		t := strings.TrimSpace(line)
		if !strings.HasPrefix(t, "#") {
			continue
		}
		body := strings.TrimSpace(strings.TrimLeft(t, "#"))
		eq := strings.IndexByte(body, '=')
		if eq > 0 {
			k := strings.TrimSpace(body[:eq])
			v := trimQuotesRe.ReplaceAllString(strings.TrimSpace(body[eq+1:]), "")
			if k != "" && !strings.Contains(k, " ") {
				m[k] = v
			}
		}
	}
	return m
}

func isWordBoundaryBefore(s string, i int) bool {
	if i == 0 {
		return true
	}
	c := s[i-1]
	return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '{'
}

func scanBalancedBlock(s string, openBraceIdx int) (inner string, nextIdx int) {
	depth := 1
	j := openBraceIdx + 1
	for j < len(s) && depth > 0 {
		if s[j] == '#' {
			nl := strings.IndexByte(s[j:], '\n')
			if nl == -1 {
				j = len(s)
			} else {
				j += nl + 1
			}
			continue
		}
		if s[j] == '{' {
			depth++
		} else if s[j] == '}' {
			depth--
		}
		j++
	}
	if j > openBraceIdx+1 {
		inner = s[openBraceIdx+1 : j-1]
	}
	return inner, j
}

func getClausewitzAttr(stripped, key string) string {
	re := regexp.MustCompile(`(?im)(?:^|\s)` + key + `\s*=\s*("[^"]*"|\{[^}]*\}|[^\s#{}]+)`)
	if m := re.FindStringSubmatch(stripped); len(m) >= 2 {
		return strings.TrimSpace(m[1])
	}
	return ""
}

func parsePlanetOrMoonBlock(keyword, blockContent string, changeOrbitBefore float64) ParsedStellarisBodyBlock {
	commentTel := extractCommentTelemetry(strings.Split(blockContent, "\n"))
	moons := []ParsedStellarisBodyBlock{}
	var stripped strings.Builder
	i := 0
	pendingMoonChange := 0.0

	for i < len(blockContent) {
		if blockContent[i] == '#' {
			nl := strings.IndexByte(blockContent[i:], '\n')
			if nl == -1 {
				break
			}
			i += nl + 1
			continue
		}
		sub := blockContent[i:]
		if isWordBoundaryBefore(blockContent, i) {
			if m := changeOrbRe.FindStringSubmatch(sub); len(m) >= 2 {
				pendingMoonChange += parseNumericOrRange(m[1])
				i += len(m[0])
				continue
			}
			if m := nestedBlockRe.FindStringSubmatch(sub); len(m) >= 2 {
				nKey := strings.ToLower(m[1])
				inner, next := scanBalancedBlock(blockContent, i+len(m[0])-1)
				if nKey == "moon" {
					moons = append(moons, parsePlanetOrMoonBlock("moon", inner, pendingMoonChange))
					pendingMoonChange = 0
				} else if nKey != "init_effect" && nKey != "flags" {
					fmt.Fprintf(&stripped, "%s = { %s }\n", nKey, inner)
				}
				i = next
				continue
			}
		}
		stripped.WriteByte(blockContent[i])
		i++
	}

	str := stripped.String()
	rawName := getClausewitzAttr(str, "name")
	rawClass := trimQuotesRe.ReplaceAllString(getClausewitzAttr(str, "class"), "")
	if rawClass == "" {
		rawClass = "pc_barren"
	}
	defSize := "16"
	if keyword == "moon" {
		defSize = "8"
	}
	sizeStr := getClausewitzAttr(str, "size")
	if sizeStr == "" {
		sizeStr = defSize
	}
	sizeVal := parseNumericOrRange(sizeStr)
	if sizeVal == 0 {
		if keyword == "moon" {
			sizeVal = 8
		} else {
			sizeVal = 16
		}
	}
	orbitDist := parseNumericOrRange(getClausewitzAttr(str, "orbit_distance"))
	orbitAngle := parseNumericOrRange(getClausewitzAttr(str, "orbit_angle"))
	countRaw := getClausewitzAttr(str, "count")
	if countRaw == "" {
		countRaw = "1"
	}
	countVal := int(math.Round(parseNumericOrRange(countRaw)))
	if countVal < 1 {
		countVal = 1
	}
	if countVal > 8 {
		countVal = 8
	}
	hasRingRaw := strings.ToLower(getClausewitzAttr(str, "has_ring"))
	return ParsedStellarisBodyBlock{
		Keyword: keyword, Name: cleanStellarisName(rawName, ""), StellarisClass: rawClass,
		Size: sizeVal, OrbitDistance: orbitDist, OrbitAngle: orbitAngle,
		HasRing: hasRingRaw == "yes" || hasRingRaw == "true", Count: countVal,
		ChangeOrbitBefore: changeOrbitBefore, Moons: moons, CommentTelemetry: commentTel,
	}
}

// ParseStellarisInitializerScript parses one or more Stellaris solar_system_initializer blocks.
func ParseStellarisInitializerScript(scriptText string) []ParsedStellarisInitializer {
	globalComments := extractCommentTelemetry(strings.Split(scriptText, "\n"))
	type topBlock struct {
		id, content string
	}
	var topBlocks []topBlock
	idx := 0
	for idx < len(scriptText) {
		if scriptText[idx] == '#' {
			nl := strings.IndexByte(scriptText[idx:], '\n')
			if nl == -1 {
				break
			}
			idx += nl + 1
			continue
		}
		if m := topBlockRe.FindStringSubmatch(scriptText[idx:]); len(m) >= 2 {
			inner, next := scanBalancedBlock(scriptText, idx+len(m[0])-1)
			if !strings.HasPrefix(m[1], "@") {
				topBlocks = append(topBlocks, topBlock{id: m[1], content: inner})
			}
			idx = next
			continue
		}
		idx++
	}

	if len(topBlocks) > 0 {
		allRawBodies := true
		for _, b := range topBlocks {
			low := strings.ToLower(b.id)
			if low != "planet" && low != "asteroid_belt" {
				allRawBodies = false
				break
			}
		}
		if allRawBodies {
			topBlocks = []topBlock{{id: "imported_stellaris_system", content: scriptText}}
		}
	}

	var results []ParsedStellarisInitializer
	for _, block := range topBlocks {
		blockComments := make(map[string]string, len(globalComments))
		for k, v := range globalComments {
			blockComments[k] = v
		}
		for k, v := range extractCommentTelemetry(strings.Split(block.content, "\n")) {
			blockComments[k] = v
		}
		belts := []ParsedStellarisBelt{}
		planets := []ParsedStellarisBodyBlock{}
		var topStripped strings.Builder
		pendingChange := 0.0
		i := 0
		content := block.content
		for i < len(content) {
			if content[i] == '#' {
				nl := strings.IndexByte(content[i:], '\n')
				if nl == -1 {
					break
				}
				i += nl + 1
				continue
			}
			sub := content[i:]
			if isWordBoundaryBefore(content, i) {
				if m := changeOrbRe.FindStringSubmatch(sub); len(m) >= 2 {
					pendingChange += parseNumericOrRange(m[1])
					i += len(m[0])
					continue
				}
				if m := astDistRe.FindStringSubmatch(sub); len(m) >= 2 {
					belts = append(belts, ParsedStellarisBelt{Type: "rocky_asteroid_belt", Radius: parseNumericOrRange(m[1]), CommentTelemetry: map[string]string{}})
					i += len(m[0])
					continue
				}
				if m := subBlockRe.FindStringSubmatch(sub); len(m) >= 2 {
					sKey := strings.ToLower(m[1])
					inner, next := scanBalancedBlock(content, i+len(m[0])-1)
					if sKey == "planet" {
						parsedP := parsePlanetOrMoonBlock("planet", inner, pendingChange)
						pendingChange = 0
						for c := 0; c < parsedP.Count; c++ {
							if c == 0 {
								planets = append(planets, parsedP)
							} else {
								cp := parsedP
								if cp.Name != "" {
									cp.Name = fmt.Sprintf("%s %d", cp.Name, c+1)
								}
								cp.ChangeOrbitBefore = 0
								planets = append(planets, cp)
							}
						}
					} else if sKey == "asteroid_belt" {
						bType := "rocky_asteroid_belt"
						if tm := regexp.MustCompile(`(?i)type\s*=\s*"?([^"\s#]+)"?`).FindStringSubmatch(inner); len(tm) >= 2 {
							bType = tm[1]
						}
						rad := 50.0
						if rm := regexp.MustCompile(`(?i)radius\s*=\s*(\{[^}]*\}|-?\d+(?:\.\d+)?)`).FindStringSubmatch(inner); len(rm) >= 2 {
							rad = parseNumericOrRange(rm[1])
						}
						belts = append(belts, ParsedStellarisBelt{Type: bType, Radius: rad, CommentTelemetry: extractCommentTelemetry(strings.Split(inner, "\n"))})
					}
					i = next
					continue
				}
			}
			topStripped.WriteByte(content[i])
			i++
		}
		if len(planets) == 0 && len(belts) == 0 {
			continue
		}
		ts := topStripped.String()
		nameRaw := getClausewitzAttr(ts, "name")
		classRaw := trimQuotesRe.ReplaceAllString(getClausewitzAttr(ts, "class"), "")
		if classRaw == "" {
			classRaw = "sc_g"
		}
		fb := regexp.MustCompile(`(?i)_initializer$`).ReplaceAllString(block.id, "")
		fb = regexp.MustCompile(`(?i)^sol_system`).ReplaceAllString(fb, "Sol")
		results = append(results, ParsedStellarisInitializer{
			ID: block.id, Name: cleanStellarisName(nameRaw, cleanStellarisName(fb, "Stellaris System")),
			SystemClass: classRaw, Belts: belts, Planets: planets, SystemCommentTelemetry: blockComments,
		})
	}
	return results
}
