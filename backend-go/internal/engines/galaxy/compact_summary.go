package galaxy

import (
	"math"

	"github.com/zookastro/backend-go/internal/engines/sector"
)

// SummarizeFloatGrid mirrors summarizeFloatGrid in scripts/capture-parity-fixtures.ts.
func SummarizeFloatGrid(arr []float32) FloatGridSummary {
	if len(arr) == 0 {
		return FloatGridSummary{Length: 0, Samples16: []float64{}}
	}
	minV := math.Inf(1)
	maxV := math.Inf(-1)
	sum := 0.0
	for _, v := range arr {
		fv := float64(v)
		if fv < minV {
			minV = fv
		}
		if fv > maxV {
			maxV = fv
		}
		sum += fv
	}
	step := len(arr) / 16
	if step < 1 {
		step = 1
	}
	samples := make([]float64, 0, 16)
	for i := 0; i < len(arr) && len(samples) < 16; i += step {
		samples = append(samples, sector.RoundFixed(float64(arr[i]), 5))
	}
	return FloatGridSummary{
		Length:    len(arr),
		Min:       sector.RoundFixed(minV, 5),
		Max:       sector.RoundFixed(maxV, 5),
		Mean:      sector.RoundFixed(sum/float64(len(arr)), 5),
		Samples16: samples,
	}
}

// BuildCompactSceneSummary computes the compact summary struct matching galaxy_compact.json.
func BuildCompactSceneSummary(scene sector.Sector3DSceneData) CompactSceneSummary {
	nodes := make([]CompactNode3D, len(scene.Systems3D))
	for i, n := range scene.Systems3D {
		nodes[i] = CompactNode3D{
			ID:     n.System.ID,
			Coord:  n.System.Coord,
			X:      sector.RoundFixed(n.X, 4),
			Y:      sector.RoundFixed(n.Y, 4),
			Z:      sector.RoundFixed(n.Z, 4),
			IsSMBH: n.IsSMBH,
		}
	}
	return CompactSceneSummary{
		Scale:                     scene.Scale,
		WorldRadius:               scene.WorldRadius,
		BHCount:                   scene.BHCount,
		HyperlaneCount:            scene.HyperlaneCount,
		WormholeCount:             scene.WormholeCount,
		GasCount:                  scene.GasCount,
		DustCount:                 scene.DustCount,
		StarPositionsSummary:      SummarizeFloatGrid(scene.StarPositions),
		HyperlanePositionsSummary: SummarizeFloatGrid(scene.HyperlanePositions),
		WormholePositionsSummary:  SummarizeFloatGrid(scene.WormholePositions),
		Nodes3D:                   nodes,
	}
}
