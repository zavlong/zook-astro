package galaxy

import (
	"fmt"
	"math"

	"github.com/zookastro/backend-go/internal/engines/sector"
)

const Galaxy3DHexRadius = 2.6

var (
	sqrt3        = math.Sqrt(3)
	hexWidth3D   = sqrt3 * Galaxy3DHexRadius
	colSpacing3D = hexWidth3D
	rowSpacing3D = 1.5 * Galaxy3DHexRadius
)

func hexToRGB01(hex string) (float64, float64, float64) {
	r, g, b := sector.HexToRGB(hex)
	return float64(r) / 255.0, float64(g) / 255.0, float64(b) / 255.0
}

func mixSectorWithMagenta(r, g, b, magentaWeight float64) (float64, float64, float64) {
	w := sector.Clamp(magentaWeight, 0, 1)
	inv := 1 - w
	mr := r*inv + 1.0*w
	mg := g*inv + 0.08*w
	mb := b*inv + 0.8*w

	peak := math.Max(mr, math.Max(mg, math.Max(mb, 1e-4)))
	lift := 1.0
	if peak < 0.78 {
		lift = 0.88 / peak
	}
	cr := math.Min(1.0, math.Pow(math.Min(1.0, mr*lift), 0.92))
	cg := sector.Clamp(math.Pow(math.Max(0.0, mg*lift), 1.38)*0.78, 0.04, 0.88)
	cb := math.Min(1.0, math.Pow(math.Min(1.0, mb*lift), 0.92))
	return cr, cg, cb
}

// SectorToWorldXZ mirrors sectorToWorldXZ in galaxy3DPointCloudGen.ts.
func SectorToWorldXZ(col, row, columns, rows int) (float64, float64) {
	totalW := float64(columns-1)*colSpacing3D + hexWidth3D*1.5
	totalH := float64(rows-1)*rowSpacing3D + 2*Galaxy3DHexRadius
	xOffset := 0.0
	if row%2 == 1 {
		xOffset = hexWidth3D * 0.5
	}
	x := float64(col-1)*colSpacing3D + Galaxy3DHexRadius + xOffset - totalW*0.5
	z := float64(row-1)*rowSpacing3D + Galaxy3DHexRadius - totalH*0.5
	return x, z
}

// WorldXZToSectorCoord mirrors worldXZToSectorCoord in galaxy3DPointCloudGen.ts.
func WorldXZToSectorCoord(x, z float64, columns, rows int) string {
	totalW := float64(columns-1)*colSpacing3D + hexWidth3D*1.5
	totalH := float64(rows-1)*rowSpacing3D + 2*Galaxy3DHexRadius
	lz := z + totalH*0.5 - Galaxy3DHexRadius
	rowApprox := int(sector.JSRound(lz/rowSpacing3D)) + 1

	bestCoord := ""
	bestDistSq := Galaxy3DHexRadius * Galaxy3DHexRadius * 1.15

	for dr := -1; dr <= 1; dr++ {
		r := rowApprox + dr
		if r < 1 || r > rows {
			continue
		}
		xOffset := 0.0
		if r%2 == 1 {
			xOffset = hexWidth3D * 0.5
		}
		lx := x + totalW*0.5 - Galaxy3DHexRadius - xOffset
		colApprox := int(sector.JSRound(lx/colSpacing3D)) + 1
		for dc := -1; dc <= 1; dc++ {
			c := colApprox + dc
			if c < 1 || c > columns {
				continue
			}
			cx, cz := SectorToWorldXZ(c, r, columns, rows)
			dx, dz := x-cx, z-cz
			dSq := dx*dx + dz*dz
			if dSq < bestDistSq {
				bestDistSq = dSq
				bestCoord = fmt.Sprintf("%02d%02d", c, r)
			}
		}
	}
	return bestCoord
}

// VerticalScaleHeight mirrors verticalScaleHeight in galaxy3DPointCloudGen.ts.
func VerticalScaleHeight(rNorm float64, morphology GalaxyMorphology, coreRadiusFraction float64) float64 {
	if morphology == MorphologyEmpty {
		return 0
	}
	r := sector.Clamp(rNorm, 0, 1.4)
	coreFrac := coreRadiusFraction
	if coreFrac == 0 {
		coreFrac = 0.16
	}
	coreFrac = math.Max(0.08, coreFrac)

	switch morphology {
	case MorphologyElliptical:
		return 24.0 * math.Sqrt(math.Max(0.06, 1-math.Min(0.94, r*r)))
	case MorphologyIrregular:
		return 7.5 * (0.45 + 0.55*math.Exp(-r*r*1.4))
	case MorphologyLenticular:
		return 2.4 + 12.5*math.Exp(-math.Pow(r/(coreFrac*1.25), 2))
	case MorphologyRing:
		return 1.8 + 11.0*math.Exp(-math.Pow(r/(coreFrac*1.15), 2))
	default:
		return 2.0 + 13.5*math.Exp(-math.Pow(r/(coreFrac*1.2), 2))
	}
}
