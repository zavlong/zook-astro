package sector

import (
	"math"
	"regexp"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

var reHex6 = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

var sectorNebulaNames = []string{
	"Carina Starburst Complex",
	"Tarantula Ionization Nursery",
	"Orion H-II Emission Complex",
	"Rosette Molecular Cloud",
	"Eagle Star-Forming Nebula",
	"Lagoon Photo-Ionized Cloud",
	"Trifid Relativistic Gas Complex",
	"Omega Starburst Cloud",
	"Cygnus-OB Emission Cloud",
	"Vela Ionized Shroud",
	"Perseus Starburst Veil",
	"Centaurus Primordial Cloud",
}

// GenerateSectorNebula mirrors generateSectorNebula in sectorHex.ts.
func GenerateSectorNebula(
	seed int64,
	sectorWidth, sectorHeight, meanAge float64,
	forceGenerate bool,
	baseColorHex string,
) *SectorNebula {
	if !forceGenerate && meanAge >= 1.0 {
		return nil
	}
	rng := prng.New(seed + 9999)
	if !forceGenerate && rng.Next() >= 0.65 {
		return nil
	}

	name := sectorNebulaNames[int(math.Floor(rng.Next()*float64(len(sectorNebulaNames))))]

	tintHex := func(hex string, dr, dg, db, scale float64) string {
		r, g, b := HexToRGB(hex)
		clampB := func(v float64) float64 { return Clamp(JSRound(v), 0, 255) }
		return RGBToHex(
			clampB((float64(r)+dr)*scale),
			clampB((float64(g)+dg)*scale),
			clampB((float64(b)+db)*scale),
		)
	}

	var coreColors, midColors []string
	trimmed := strings.TrimSpace(baseColorHex)
	if reHex6.MatchString(trimmed) {
		coreColors = []string{
			tintHex(trimmed, 26, 26, 26, 1.08),
			tintHex(trimmed, 24, 6, -16, 1.0),
			tintHex(trimmed, -16, 10, 26, 1.0),
			trimmed,
		}
		if meanAge < 1.2 {
			coreColors = append(coreColors, "#e11d48")
		}
		midColors = []string{
			tintHex(trimmed, 0, 0, 0, 0.56),
			tintHex(trimmed, 14, -6, -10, 0.52),
			tintHex(trimmed, -10, 4, 16, 0.58),
			tintHex(trimmed, -8, -8, -4, 0.44),
		}
	} else {
		coreColors = []string{"#e11d48", "#f43f5e", "#be123c", "#c026d3", "#db2777", "#e879f9"}
		midColors = []string{"#9333ea", "#7e22ce", "#a855f7", "#581c87", "#6b21a8"}
	}

	blobCount := int(math.Floor(rng.Next()*6)) + 8
	blobs := make([]SectorNebulaBlob, 0, blobCount)

	centerX := sectorWidth * 0.5
	centerY := sectorHeight * 0.5
	minDim := math.Min(sectorWidth, sectorHeight)

	clampToCenterRadius := func(x, y, maxR float64) (float64, float64) {
		dx := x - centerX
		dy := y - centerY
		dist := math.Hypot(dx, dy)
		if dist <= maxR || dist < 1e-6 {
			return x, y
		}
		k := maxR / dist
		return centerX + dx*k, centerY + dy*k
	}

	focalCenters := [2]Point2D{
		{
			X: centerX + (rng.Next()-0.5)*(minDim*0.28),
			Y: centerY + (rng.Next()-0.5)*(minDim*0.28),
		},
		{
			X: centerX - (rng.Next()-0.5)*(minDim*0.28),
			Y: centerY - (rng.Next()-0.5)*(minDim*0.28),
		},
	}

	for i := 0; i < blobCount; i++ {
		focal := focalCenters[i%2]
		offsetX := (rng.Next() - 0.5) * (minDim * 0.42)
		offsetY := (rng.Next() - 0.5) * (minDim * 0.42)
		cx, cy := clampToCenterRadius(focal.X+offsetX, focal.Y+offsetY, minDim*0.36)

		rx := math.Max(70, (0.16+rng.Next()*0.22)*minDim)
		ry := math.Max(55, (0.12+rng.Next()*0.20)*minDim)
		rotation := int(math.Floor(rng.Next() * 180))
		coreColor := coreColors[int(math.Floor(rng.Next()*float64(len(coreColors))))]
		midColor := midColors[int(math.Floor(rng.Next()*float64(len(midColors))))]
		opacity := RoundFixed(0.32+rng.Next()*0.35, 2)

		blobs = append(blobs, SectorNebulaBlob{
			CX:        RoundFixed(cx, 1),
			CY:        RoundFixed(cy, 1),
			RX:        RoundFixed(rx, 1),
			RY:        RoundFixed(ry, 1),
			Rotation:  rotation,
			CoreColor: coreColor,
			MidColor:  midColor,
			Opacity:   opacity,
		})
	}

	dustLaneCount := int(math.Floor(rng.Next()*4)) + 3
	dustLanes := make([]SectorNebulaDustLane, 0, dustLaneCount)
	for i := 0; i < dustLaneCount; i++ {
		focal := focalCenters[i%2]
		x1, y1 := clampToCenterRadius(
			focal.X+(rng.Next()-0.5)*(minDim*0.34),
			focal.Y+(rng.Next()-0.5)*(minDim*0.34),
			minDim*0.34,
		)
		angle := rng.Next() * math.Pi * 2
		length := 70 + rng.Next()*math.Min(180, minDim*0.28)
		x2, y2 := clampToCenterRadius(
			x1+math.Cos(angle)*length,
			y1+math.Sin(angle)*length,
			minDim*0.38,
		)
		dustLanes = append(dustLanes, SectorNebulaDustLane{
			X1:          RoundFixed(x1, 1),
			Y1:          RoundFixed(y1, 1),
			X2:          RoundFixed(x2, 1),
			Y2:          RoundFixed(y2, 1),
			CX:          RoundFixed((x1+x2)/2, 1),
			CY:          RoundFixed((y1+y2)/2, 1),
			StrokeWidth: RoundFixed(14+rng.Next()*26, 1),
			Opacity:     RoundFixed(0.25+rng.Next()*0.35, 2),
		})
	}

	return &SectorNebula{
		Name:        name,
		Type:        "H II Emission Nursery",
		Description: "Young star-forming gas cloud (<1.0 Gyr). Intense stellar winds and ultraviolet radiation excite ionized hydrogen and interstellar dust into glowing purple-red filaments.",
		Blobs:       blobs,
		DustLanes:   dustLanes,
	}
}
