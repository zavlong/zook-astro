package surface

import (
	"fmt"

	"github.com/zookastro/backend-go/internal/engines/surface_model"
	"github.com/zookastro/backend-go/internal/engines/xenobiology"
)

// ComputeSurfaceModel executes the canonical planetary surface model and returns telemetry + grid summaries.
func (s *Service) ComputeSurfaceModel(req SurfaceModelRequest) SurfaceModelResponse {
	model := surface_model.GeneratePlanetarySurfaceModel(req.Planet, req.Moon, req.Zone, req.Stars, req.IconFastMode)
	return SurfaceModelResponse{
		Telemetry:     model.SurfaceTelemetrySummary,
		GridSummaries: surface_model.SummarizeGrids(model),
		Biomes:        surface_model.Biomes,
	}
}

// SampleSurfacePoints evaluates lat/lon point telemetry on the canonical surface model.
func (s *Service) SampleSurfacePoints(req SurfaceSampleRequest) (SurfaceSampleResponse, error) {
	coords := make([]SampleCoord, 0, len(req.Points)+1)
	if len(req.Points) > 0 {
		if len(req.Points) > 512 {
			return SurfaceSampleResponse{}, fmt.Errorf("%w: maximum 512 sample points per request", ErrBadRequest)
		}
		coords = append(coords, req.Points...)
	} else if req.Lat != nil && req.Lon != nil {
		coords = append(coords, SampleCoord{Lat: *req.Lat, Lon: *req.Lon})
	} else {
		return SurfaceSampleResponse{}, fmt.Errorf("%w: provide lat/lon or points array", ErrBadRequest)
	}

	model := surface_model.GeneratePlanetarySurfaceModel(req.Planet, req.Moon, req.Zone, req.Stars, req.IconFastMode)
	samples := make([]surface_model.SurfacePointTelemetry, len(coords))
	for i, c := range coords {
		samples[i] = surface_model.SampleSurfacePoint(model, req.Planet, req.Moon, c.Lat, c.Lon)
	}
	return SurfaceSampleResponse{
		Seed:    model.Seed,
		Samples: samples,
	}, nil
}

// ComputeXenobiology generates procedural flora & fungi catalogs for a world.
func (s *Service) ComputeXenobiology(req XenobiologyRequest) XenobiologyResponse {
	var biomeGrid []uint8
	seed := req.Seed
	hasBiosphere := req.HasBiosphere
	bioDesc := req.BiosphereDescription
	starTeff := req.StarTeff
	gravityG := req.GravityG
	pressureBar := req.PressureBar
	solventKey := req.SolventKey
	hasLiquid := req.HasLiquid
	hasLand := req.HasLand
	coveragePct := req.CoveragePct
	surfaceTempK := req.SurfaceTempK
	sysAge := req.SystemAgeGyr

	if req.Planet != nil {
		model := surface_model.GeneratePlanetarySurfaceModel(*req.Planet, req.Moon, req.Zone, req.Stars, false)
		biomeGrid = model.BiomeGrid
		if seed == 0 {
			seed = int64(model.Seed)
		}
		if !hasBiosphere {
			hasBiosphere = model.HasBiosphere
		}
		if bioDesc == "" && req.Planet.Hydrosphere != nil {
			bioDesc = req.Planet.Hydrosphere.Biosphere
		}
		if starTeff == nil {
			v := model.StarTeff
			starTeff = &v
		}
		if gravityG == nil {
			v := req.Planet.GravityG
			if req.Moon != nil {
				v = req.Moon.GravityG
			}
			gravityG = &v
		}
		if pressureBar == nil {
			if req.Moon != nil {
				pressureBar = req.Moon.PressureBar
			} else {
				pressureBar = req.Planet.PressureBar
			}
		}
		if solventKey == "" {
			solventKey = model.Solvent
		}
		if hasLiquid == nil {
			v := model.HasLiquid
			hasLiquid = &v
		}
		if coveragePct == nil && req.Planet.Hydrosphere != nil {
			v := req.Planet.Hydrosphere.CoveragePct
			coveragePct = &v
		}
		if surfaceTempK == nil {
			v := req.Planet.SurfaceTempK
			if req.Moon != nil {
				v = req.Moon.SurfaceTempK
			}
			surfaceTempK = &v
		}
		if sysAge == nil && req.Zone != nil && req.Zone.Age != nil {
			sysAge = req.Zone.Age
		}
	}

	flora := xenobiology.GeneratePlantEcosystem(xenobiology.EcosystemParams{
		Seed:                 seed,
		HasBiosphere:         hasBiosphere,
		BiosphereDescription: bioDesc,
		SystemAgeGyr:         sysAge,
		StarTeff:             starTeff,
		GravityG:             gravityG,
		PressureBar:          pressureBar,
		SolventKey:           solventKey,
		HasLiquid:            hasLiquid,
		HasLand:              hasLand,
		CoveragePct:          coveragePct,
		BiomeGrid:            biomeGrid,
		SurfaceTempK:         surfaceTempK,
	})
	plantMulti := flora.IsMulticellular
	fungi := xenobiology.GenerateFungiEcosystem(xenobiology.FungiParams{
		Seed:                 seed,
		HasBiosphere:         hasBiosphere,
		BiosphereDescription: bioDesc,
		SystemAgeGyr:         sysAge,
		StarTeff:             starTeff,
		GravityG:             gravityG,
		PressureBar:          pressureBar,
		SolventKey:           solventKey,
		HasLiquid:            hasLiquid,
		HasLand:              hasLand,
		CoveragePct:          coveragePct,
		BiomeGrid:            biomeGrid,
		SurfaceTempK:         surfaceTempK,
		PlantMulticellular:   &plantMulti,
	})
	return XenobiologyResponse{Flora: flora, Fungi: fungi}
}
