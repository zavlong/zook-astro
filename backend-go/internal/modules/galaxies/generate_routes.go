package galaxies

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/zookastro/backend-go/internal/engines/galaxy"
)

type generateGalaxyRequest struct {
	Seed                *int64                   `json:"seed,omitempty"`
	Name                string                   `json:"name,omitempty"`
	Morphology          *galaxy.GalaxyMorphology `json:"morphology,omitempty"`
	Columns             *int                     `json:"columns,omitempty"`
	Rows                *int                     `json:"rows,omitempty"`
	RadiusKpc           *float64                 `json:"radiusKpc,omitempty"`
	CoreRadiusFraction  *float64                 `json:"coreRadiusFraction,omitempty"`
	ArmCount            *int                     `json:"armCount,omitempty"`
	ArmWinding          *float64                 `json:"armWinding,omitempty"`
	ArmWidth            *float64                 `json:"armWidth,omitempty"`
	ArmStrength         *float64                 `json:"armStrength,omitempty"`
	OverallDensityScale *float64                 `json:"overallDensityScale,omitempty"`
}

func (req generateGalaxyRequest) toConfig() galaxy.GalaxyConfig {
	cfg := galaxy.DefaultGalaxyConfig()
	if req.Seed != nil {
		cfg.Seed = *req.Seed
	}
	if req.Name != "" {
		cfg.Name = req.Name
	}
	if req.Morphology != nil && *req.Morphology != "" {
		cfg.Morphology = *req.Morphology
	}
	if req.Columns != nil {
		cfg.Columns = *req.Columns
	}
	if req.Rows != nil {
		cfg.Rows = *req.Rows
	}
	if req.RadiusKpc != nil {
		cfg.RadiusKpc = *req.RadiusKpc
	}
	if req.CoreRadiusFraction != nil {
		cfg.CoreRadiusFraction = *req.CoreRadiusFraction
	}
	if req.ArmCount != nil {
		cfg.ArmCount = *req.ArmCount
	}
	if req.ArmWinding != nil {
		cfg.ArmWinding = *req.ArmWinding
	}
	if req.ArmWidth != nil {
		cfg.ArmWidth = *req.ArmWidth
	}
	if req.ArmStrength != nil {
		cfg.ArmStrength = *req.ArmStrength
	}
	if req.OverallDensityScale != nil {
		cfg.OverallDensityScale = *req.OverallDensityScale
	}
	return cfg
}

func validateGalaxyConfig(cfg galaxy.GalaxyConfig) string {
	if cfg.Columns < 1 || cfg.Columns > 100 || cfg.Rows < 1 || cfg.Rows > 100 {
		return "columns and rows must be between 1 and 100"
	}
	if cfg.RadiusKpc < 5 || cfg.RadiusKpc > 200 {
		return "radiusKpc must be between 5 and 200"
	}
	if cfg.CoreRadiusFraction <= 0 || cfg.CoreRadiusFraction > 0.9 {
		return "coreRadiusFraction must be in (0, 0.9]"
	}
	if cfg.ArmCount < 1 || cfg.ArmCount > 12 {
		return "armCount must be between 1 and 12"
	}
	if cfg.OverallDensityScale < 0 || cfg.OverallDensityScale > 5.0 {
		return "overallDensityScale must be between 0 and 5.0"
	}
	return ""
}

type neighborsRequest struct {
	Coord string `json:"coord,omitempty"`
	generateGalaxyRequest
}

type generateCompactRequest struct {
	Config              *generateGalaxyRequest `json:"config,omitempty"`
	GalaxyData          *galaxy.GalaxyGridData `json:"galaxyData,omitempty"`
	IncludeSceneBuffers bool                   `json:"includeSceneBuffers,omitempty"`
	// Allow flat GalaxyConfig fields at the top level as well.
	generateGalaxyRequest
}

func decodeOptionalJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	defer r.Body.Close()
	err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4<<20)).Decode(dst)
	if err == io.EOF {
		return nil
	}
	return err
}

// RegisterGenerateRoutes mounts stateless, auth-friendly procedural galaxy generation endpoints.
func RegisterGenerateRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/galaxies/generate", func(w http.ResponseWriter, r *http.Request) {
		var req generateGalaxyRequest
		if err := decodeOptionalJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		cfg := req.toConfig()
		if msg := validateGalaxyConfig(cfg); msg != "" {
			writeErr(w, http.StatusBadRequest, "invalid_config", msg)
			return
		}
		grid := galaxy.GenerateGalaxyGrid(cfg)
		writeJSON(w, http.StatusOK, grid)
	})

	mux.HandleFunc("POST /api/galaxies/neighbors", func(w http.ResponseWriter, r *http.Request) {
		var req neighborsRequest
		if err := decodeOptionalJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		cfg := req.toConfig()
		if msg := validateGalaxyConfig(cfg); msg != "" {
			writeErr(w, http.StatusBadRequest, "invalid_config", msg)
			return
		}
		neighbors := galaxy.GenerateAdjacentGalaxySectors(cfg, req.Coord)
		writeJSON(w, http.StatusOK, map[string]any{
			"config":  cfg,
			"sectors": neighbors,
		})
	})

	mux.HandleFunc("POST /api/galaxies/generate-compact", func(w http.ResponseWriter, r *http.Request) {
		var req generateCompactRequest
		if err := decodeOptionalJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		var galData galaxy.GalaxyGridData
		if req.GalaxyData != nil && len(req.GalaxyData.Sectors) > 0 {
			galData = *req.GalaxyData
		} else {
			cfgReq := req.generateGalaxyRequest
			if req.Config != nil {
				cfgReq = *req.Config
			}
			cfg := cfgReq.toConfig()
			if msg := validateGalaxyConfig(cfg); msg != "" {
				writeErr(w, http.StatusBadRequest, "invalid_config", msg)
				return
			}
			galData = galaxy.GenerateGalaxyGrid(cfg)
		}

		res := galaxy.GenerateCompactGalaxy(galData)
		resp := map[string]any{
			"gridData":     res.GridData,
			"sceneSummary": galaxy.BuildCompactSceneSummary(res.SceneData),
		}
		if req.IncludeSceneBuffers {
			resp["sceneData"] = res.SceneData
		}
		writeJSON(w, http.StatusOK, resp)
	})
}
