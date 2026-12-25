package sector

import (
	"math"
	"regexp"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// WormholeArchSegments matches WORMHOLE_ARCH_SEGMENTS in sector3DPointCloudGen.ts.
const WormholeArchSegments = 28

// Sector3DSystemNode mirrors Sector3DSystemNode in sector3DPointCloudGen.ts.
type Sector3DSystemNode struct {
	System     SectorHexSystem `json:"system"`
	X          float64         `json:"x"`
	Y          float64         `json:"y"`
	Z          float64         `json:"z"`
	PickRadius float64         `json:"pickRadius"`
	IsSMBH     bool            `json:"isSMBH"`
	IsBH       bool            `json:"isBH"`
}

// Sector3DSceneData mirrors Sector3DSceneData in sector3DPointCloudGen.ts.
type Sector3DSceneData struct {
	Scale              float64              `json:"scale"`
	WorldRadius        float64              `json:"worldRadius"`
	Systems3D          []Sector3DSystemNode `json:"systems3D"`
	StarPositions      []float32            `json:"starPositions"`
	StarColors         []float32            `json:"starColors"`
	StarSizes          []float32            `json:"starSizes"`
	StarKinds          []float32            `json:"starKinds"`
	StarSystemIndices  []int32              `json:"starSystemIndices"`
	BHPositions        []float32            `json:"bhPositions"`
	BHColors           []float32            `json:"bhColors"`
	BHSizes            []float32            `json:"bhSizes"`
	BHTilts            []float32            `json:"bhTilts"`
	BHSystemIndices    []int32              `json:"bhSystemIndices"`
	BHCount            int                  `json:"bhCount"`
	GiantPositions     []float32            `json:"giantPositions"`
	GiantColors        []float32            `json:"giantColors"`
	GiantSizes         []float32            `json:"giantSizes"`
	GiantSystemIndices []int32              `json:"giantSystemIndices"`
	HyperlanePositions []float32            `json:"hyperlanePositions"`
	HyperlaneColors    []float32            `json:"hyperlaneColors"`
	HyperlaneCount     int                  `json:"hyperlaneCount"`
	WormholePositions  []float32            `json:"wormholePositions,omitempty"`
	WormholeColors     []float32            `json:"wormholeColors,omitempty"`
	WormholeCount      int                  `json:"wormholeCount"`
	DropStemPositions  []float32            `json:"dropStemPositions"`
	HexBorderPositions []float32            `json:"hexBorderPositions"`
	GasPositions       []float32            `json:"gasPositions"`
	GasColors          []float32            `json:"gasColors"`
	GasSizes           []float32            `json:"gasSizes"`
	GasSeeds           []float32            `json:"gasSeeds"`
	GasCount           int                  `json:"gasCount"`
	DustPositions      []float32            `json:"dustPositions"`
	DustColors         []float32            `json:"dustColors"`
	DustSizes          []float32            `json:"dustSizes"`
	DustSeeds          []float32            `json:"dustSeeds"`
	DustCount          int                  `json:"dustCount"`
}

// StarVisualClassification mirrors StarVisualClassification in sector3DPointCloudGen.ts.
type StarVisualClassification struct {
	Kind   float64
	Color  [3]float64
	Size   float64
	IsBH   bool
	IsSMBH bool
}

var (
	reBDPrefix   = regexp.MustCompile(`(?i)^[lty]\d?`)
	reGiantClass = regexp.MustCompile(`(?i)\b(ia0?|ib|ii|iii)\b`)
)

func saturateRGB(r, g, b, factor float64) [3]float64 {
	lum := 0.2126*r + 0.7152*g + 0.0722*b
	return [3]float64{
		Clamp(lum+(r-lum)*factor, 0.02, 1.0),
		Clamp(lum+(g-lum)*factor, 0.02, 1.0),
		Clamp(lum+(b-lum)*factor, 0.02, 1.0),
	}
}

// ClassifyStarVisual mirrors classifyStarVisual in sector3DPointCloudGen.ts.
func ClassifyStarVisual(
	spectralType, category, colorHex string,
	teff, radiusSolar, massSolar float64,
	isGiantFlag, isSMBHFlag bool,
) StarVisualClassification {
	sp := strings.TrimSpace(spectralType)
	spLow := strings.ToLower(sp)
	catLow := strings.ToLower(category)
	isSMBH := isSMBHFlag || massSolar > 999999 || strings.Contains(spLow, "smbh")
	isBH := !isSMBH && (strings.Contains(catLow, "black hole") ||
		strings.Contains(spLow, "black hole") ||
		spLow == "bh" ||
		strings.HasPrefix(spLow, "bh ") ||
		strings.HasPrefix(spLow, "bh(") ||
		strings.Contains(spLow, "/ bh") ||
		strings.Contains(sp, "BH"))

	if isSMBH {
		return StarVisualClassification{Kind: -1, Color: [3]float64{1.0, 0.62, 0.28}, Size: 28.0, IsSMBH: true}
	}
	if isBH {
		return StarVisualClassification{Kind: -1, Color: [3]float64{0.95, 0.52, 0.24}, Size: 16.0, IsBH: true}
	}

	if colorHex == "" {
		colorHex = "#fff4ea"
	}
	rr, gg, bb := HexToRGB(colorHex)
	rawR, rawG, rawB := float64(rr)/255.0, float64(gg)/255.0, float64(bb)/255.0

	rRad := radiusSolar
	if rRad == 0 {
		m := massSolar
		if m == 0 {
			m = 1.0
		}
		rRad = math.Pow(math.Max(0.08, m), 0.78)
	}
	rRad = math.Max(0.08, rRad)
	sqrtR := math.Sqrt(rRad)

	if strings.Contains(catLow, "neutron") || strings.Contains(spLow, "neutron") ||
		strings.Contains(spLow, "pulsar") || reNSPSR.MatchString(spLow) {
		sz := 12.5
		if massSolar > 1.7 {
			sz = 13.7
		}
		return StarVisualClassification{Kind: 8, Color: [3]float64{0.56, 0.86, 1.0}, Size: sz}
	}

	if strings.Contains(catLow, "white dwarf") || strings.Contains(spLow, "white dwarf") ||
		reWD.MatchString(spLow) || reWDSpecPre.MatchString(sp) {
		sz := 7.9
		if teff > 14000 {
			sz = 8.9
		}
		return StarVisualClassification{Kind: 7, Color: [3]float64{0.68, 0.92, 1.0}, Size: sz}
	}

	if strings.Contains(catLow, "brown dwarf") || strings.Contains(spLow, "brown dwarf") || reBDPrefix.MatchString(sp) {
		sz := 3.0 + math.Min(1.2, math.Max(0, (teff-400)/1800.0)*1.2)
		return StarVisualClassification{Kind: 1, Color: [3]float64{0.66, 0.11, 0.27}, Size: sz}
	}

	hasGiantClass := isGiantFlag || strings.Contains(catLow, "giant") ||
		strings.Contains(catLow, "supergiant") || strings.Contains(spLow, "giant") ||
		reGiantClass.MatchString(sp)

	firstChar := ""
	if len(sp) > 0 {
		firstChar = strings.ToUpper(sp[:1])
	}
	if firstChar == "O" || firstChar == "B" || (hasGiantClass && teff >= 9500) {
		sat := saturateRGB(math.Min(1, rawR*0.62+0.18), math.Min(1, rawG*0.85+0.14), math.Min(1, rawB*0.6+0.4), 1.45)
		oAdd := 0.0
		if firstChar == "O" {
			oAdd = 2.4
		}
		sz := Clamp(12.6+sqrtR*1.7+oAdd, 13.0, 22.0)
		return StarVisualClassification{Kind: 5, Color: sat, Size: sz}
	}

	if hasGiantClass || (rRad >= 4.5 && teff < 9500) {
		var sat [3]float64
		if teff < 4200 || firstChar == "M" {
			sat = saturateRGB(1.0, 0.30, 0.12, 1.35)
		} else if teff < 5200 || firstChar == "K" {
			sat = saturateRGB(1.0, 0.56, 0.16, 1.35)
		} else {
			sat = saturateRGB(1.0, 0.82, 0.32, 1.35)
		}
		sz := Clamp(12.5+math.Min(12.5, sqrtR*1.85), 14.0, 25.0)
		return StarVisualClassification{Kind: 6, Color: sat, Size: sz}
	}

	if firstChar == "A" || firstChar == "F" || teff >= 6000 {
		if firstChar == "A" || teff >= 7400 {
			return StarVisualClassification{Kind: 4, Color: saturateRGB(0.74, 0.88, 1.0, 1.38), Size: Clamp(9.4+sqrtR*1.1, 9.6, 12.0)}
		}
		return StarVisualClassification{Kind: 4, Color: saturateRGB(1.0, 0.94, 0.78, 1.32), Size: Clamp(8.0+sqrtR*1.0, 8.2, 10.2)}
	}

	if firstChar == "G" || firstChar == "K" || teff >= 3700 {
		if firstChar == "G" || teff >= 5200 {
			return StarVisualClassification{Kind: 3, Color: saturateRGB(1.0, 0.84, 0.28, 1.38), Size: Clamp(6.2+sqrtR*1.4, 6.6, 8.4)}
		}
		return StarVisualClassification{Kind: 3, Color: saturateRGB(1.0, 0.56, 0.16, 1.42), Size: Clamp(4.8+sqrtR*1.4, 5.2, 6.8)}
	}

	return StarVisualClassification{Kind: 2, Color: saturateRGB(1.0, 0.26, 0.16, 1.42), Size: Clamp(3.3+sqrtR*1.8, 3.6, 5.2)}
}

// GetWormholeArchSign mirrors getWormholeArchSign in sector3DPointCloudGen.ts.
func GetWormholeArchSign(laneID string) float64 {
	if (prng.FNV1a32(laneID) & 1) == 0 {
		return 1
	}
	return -1
}

// SampleWormholeArchSegments mirrors sampleWormholeArchSegments in sector3DPointCloudGen.ts.
func SampleWormholeArchSegments(
	src, tgt Coordinates3D,
	laneID string,
	positions, colors []float32,
	posOffset, segments int,
) int {
	dx, dy, dz := tgt.X-src.X, tgt.Y-src.Y, tgt.Z-src.Z
	dist3D := math.Sqrt(dx*dx + dy*dy + dz*dz)
	archY := GetWormholeArchSign(laneID) * math.Min(44, math.Max(12, dist3D*0.24))
	ctrlX := (src.X + tgt.X) * 0.5
	ctrlY := (src.Y+tgt.Y)*0.5 + archY
	ctrlZ := (src.Z + tgt.Z) * 0.5

	evalPos := func(t float64) [3]float64 {
		u := 1 - t
		return [3]float64{
			u*u*src.X + 2*u*t*ctrlX + t*t*tgt.X,
			u*u*src.Y + 2*u*t*ctrlY + t*t*tgt.Y,
			u*u*src.Z + 2*u*t*ctrlZ + t*t*tgt.Z,
		}
	}
	evalCol := func(t float64) [3]float64 {
		crown := math.Sin(math.Pi * t)
		mid := crown * crown
		return [3]float64{0.66 + 0.25*crown - 0.36*mid, 0.24 + 0.28*crown + 0.42*mid, 0.98}
	}

	ptr := posOffset
	prevP := evalPos(0)
	prevC := evalCol(0)
	for s := 1; s <= segments; s++ {
		t := float64(s) / float64(segments)
		curP := evalPos(t)
		curC := evalCol(t)

		positions[ptr] = float32(prevP[0])
		positions[ptr+1] = float32(prevP[1])
		positions[ptr+2] = float32(prevP[2])
		colors[ptr] = float32(prevC[0])
		colors[ptr+1] = float32(prevC[1])
		colors[ptr+2] = float32(prevC[2])
		ptr += 3

		positions[ptr] = float32(curP[0])
		positions[ptr+1] = float32(curP[1])
		positions[ptr+2] = float32(curP[2])
		colors[ptr] = float32(curC[0])
		colors[ptr+1] = float32(curC[1])
		colors[ptr+2] = float32(curC[2])
		ptr += 3

		prevP = curP
		prevC = curC
	}
	return ptr
}
