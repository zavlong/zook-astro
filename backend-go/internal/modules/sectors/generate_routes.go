package sectors

import (
	"bytes"
	"compress/gzip"
	"container/list"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"

	"github.com/zookastro/backend-go/internal/engines/sector"
)

const sectorCacheMaxEntries = 32

type sectorCachePayload struct {
	jsonBytes []byte
	gzipBytes []byte
}

type sectorCacheEntry struct {
	key     string
	payload sectorCachePayload
}

type sectorCacheCall struct {
	done    chan struct{}
	payload sectorCachePayload
}

// sectorResponseCache is a thread-safe bounded LRU cache with singleflight
// deduplication storing both raw JSON and pre-compressed gzip bytes.
type sectorResponseCache struct {
	mu       sync.Mutex
	max      int
	ll       *list.List
	entries  map[string]*list.Element
	inflight map[string]*sectorCacheCall
}

func newSectorResponseCache(maxEntries int) *sectorResponseCache {
	return &sectorResponseCache{
		max:      maxEntries,
		ll:       list.New(),
		entries:  make(map[string]*list.Element, maxEntries),
		inflight: make(map[string]*sectorCacheCall),
	}
}

func (c *sectorResponseCache) getOrCompute(key string, compute func() sectorCachePayload) (sectorCachePayload, bool) {
	c.mu.Lock()
	if elem, ok := c.entries[key]; ok {
		c.ll.MoveToFront(elem)
		val := elem.Value.(sectorCacheEntry).payload
		c.mu.Unlock()
		return val, true
	}
	if call, ok := c.inflight[key]; ok {
		c.mu.Unlock()
		<-call.done
		return call.payload, true
	}
	call := &sectorCacheCall{done: make(chan struct{})}
	c.inflight[key] = call
	c.mu.Unlock()

	val := compute()

	c.mu.Lock()
	call.payload = val
	delete(c.inflight, key)
	if elem, ok := c.entries[key]; ok {
		elem.Value = sectorCacheEntry{key: key, payload: val}
		c.ll.MoveToFront(elem)
	} else {
		elem := c.ll.PushFront(sectorCacheEntry{key: key, payload: val})
		c.entries[key] = elem
		for c.ll.Len() > c.max {
			back := c.ll.Back()
			if back == nil {
				break
			}
			c.ll.Remove(back)
			delete(c.entries, back.Value.(sectorCacheEntry).key)
		}
	}
	close(call.done)
	c.mu.Unlock()
	return val, false
}

func sectorCacheKey(cfg sector.SectorHexConfig, compact, fast, includeEmpires bool) string {
	b, _ := json.Marshal(struct {
		Config         sector.SectorHexConfig `json:"c"`
		Compact        bool                   `json:"cmp"`
		Fast           bool                   `json:"f"`
		IncludeEmpires bool                   `json:"e"`
	}{
		Config:         cfg,
		Compact:        compact,
		Fast:           fast,
		IncludeEmpires: includeEmpires,
	})
	return string(b)
}

func encodeSectorPayload(grid sector.SectorHexGridData) sectorCachePayload {
	raw, err := json.Marshal(grid)
	if err != nil {
		raw = []byte(`{"error":{"code":"encode_failed","message":"failed to encode sector"}}`)
	}
	var gzBuf bytes.Buffer
	gz, err := gzip.NewWriterLevel(&gzBuf, gzip.BestSpeed)
	if err == nil {
		_, _ = gz.Write(raw)
		_ = gz.Close()
	}
	return sectorCachePayload{
		jsonBytes: raw,
		gzipBytes: gzBuf.Bytes(),
	}
}

type generateSectorRequest struct {
	Seed             *int64   `json:"seed,omitempty"`
	Name             string   `json:"name,omitempty"`
	Coord            string   `json:"coord,omitempty"`
	Columns          *int     `json:"columns,omitempty"`
	Rows             *int     `json:"rows,omitempty"`
	Density          *float64 `json:"density,omitempty"`
	MeanAge          *float64 `json:"meanAge,omitempty"`
	AgeSigma         *float64 `json:"ageSigma,omitempty"`
	AgeRange         *float64 `json:"ageRange,omitempty"`
	AgeDistribution  string   `json:"ageDistribution,omitempty"`
	MetallicityMean  *float64 `json:"metallicityMean,omitempty"`
	MetallicitySigma *float64 `json:"metallicitySigma,omitempty"`
	HasNebula        *bool    `json:"hasNebula,omitempty"`
	GalaxyColorHex   string   `json:"galaxyColorHex,omitempty"`
	GalaxyOpacity    *float64 `json:"galaxyOpacity,omitempty"`
	Compact          bool     `json:"compact,omitempty"`
	Fast             bool     `json:"fast,omitempty"`
	IncludeEmpires   bool     `json:"includeEmpires,omitempty"`
}

func (req generateSectorRequest) toConfig() sector.SectorHexConfig {
	cfg := sector.DefaultSectorConfig()
	if req.Seed != nil {
		cfg.Seed = *req.Seed
	}
	if req.Name != "" {
		cfg.Name = req.Name
	}
	if req.Coord != "" {
		cfg.Coord = req.Coord
	}
	if req.Columns != nil {
		cfg.Columns = *req.Columns
	}
	if req.Rows != nil {
		cfg.Rows = *req.Rows
	}
	if req.Density != nil {
		cfg.Density = *req.Density
	}
	if req.MeanAge != nil {
		cfg.MeanAge = *req.MeanAge
	}
	if req.AgeSigma != nil {
		cfg.AgeSigma = *req.AgeSigma
	}
	if req.AgeRange != nil {
		cfg.AgeRange = *req.AgeRange
	}
	if req.AgeDistribution != "" {
		cfg.AgeDistribution = req.AgeDistribution
	}
	if req.MetallicityMean != nil {
		cfg.MetallicityMean = *req.MetallicityMean
	}
	if req.MetallicitySigma != nil {
		cfg.MetallicitySigma = *req.MetallicitySigma
	}
	if req.HasNebula != nil {
		cfg.HasNebula = req.HasNebula
	}
	if req.GalaxyColorHex != "" {
		cfg.GalaxyColorHex = req.GalaxyColorHex
	}
	if req.GalaxyOpacity != nil {
		cfg.GalaxyOpacity = req.GalaxyOpacity
	}
	return cfg
}

func validateSectorConfig(cfg sector.SectorHexConfig) string {
	if cfg.Columns < 1 || cfg.Columns > 80 || cfg.Rows < 1 || cfg.Rows > 80 {
		return "columns and rows must be between 1 and 80"
	}
	if cfg.Density < 0 || cfg.Density > 4.0 {
		return "density must be between 0 and 4.0"
	}
	return ""
}

type generateSector3DRequest struct {
	StarCount      *int                     `json:"starCount,omitempty"`
	Morphology     *sector.SectorMorphology `json:"morphology,omitempty"`
	MeanAgeGyr     *float64                 `json:"meanAgeGyr,omitempty"`
	AgeSigmaGyr    *float64                 `json:"ageSigmaGyr,omitempty"`
	MetallicityDex *float64                 `json:"metallicityDex,omitempty"`
	RadiusLy       *float64                 `json:"radiusLy,omitempty"`
	Seed           *int64                   `json:"seed,omitempty"`
}

func (req generateSector3DRequest) toConfig() sector.SectorConfiguration {
	cfg := sector.SectorConfiguration{
		StarCount:      80,
		Morphology:     sector.MorphologyDisk,
		MeanAgeGyr:     4.6,
		AgeSigmaGyr:    2.0,
		MetallicityDex: 0.0,
		RadiusLy:       35.0,
		Seed:           4289,
	}
	if req.StarCount != nil {
		cfg.StarCount = *req.StarCount
	}
	if req.Morphology != nil && *req.Morphology != "" {
		cfg.Morphology = *req.Morphology
	}
	if req.MeanAgeGyr != nil {
		cfg.MeanAgeGyr = *req.MeanAgeGyr
	}
	if req.AgeSigmaGyr != nil {
		cfg.AgeSigmaGyr = *req.AgeSigmaGyr
	}
	if req.MetallicityDex != nil {
		cfg.MetallicityDex = *req.MetallicityDex
	}
	if req.RadiusLy != nil {
		cfg.RadiusLy = *req.RadiusLy
	}
	if req.Seed != nil {
		cfg.Seed = *req.Seed
	}
	return cfg
}

type generateEmpiresRequest struct {
	Systems                []sector.SectorHexSystem `json:"systems,omitempty"`
	Hyperlanes             []sector.SectorHyperlane `json:"hyperlanes,omitempty"`
	SectorSeed             *int64                   `json:"sectorSeed,omitempty"`
	SectorConfig           *generateSectorRequest   `json:"sectorConfig,omitempty"`
	TerrestrialSpawnChance *float64                 `json:"terrestrialSpawnChance,omitempty"`
	OceanSpawnChance       *float64                 `json:"oceanSpawnChance,omitempty"`
}

type recomputeSystemRequest struct {
	Mode             string                        `json:"mode"`
	Star             *sector.StarNode              `json:"star,omitempty"`
	Stars            []sector.StarNode             `json:"stars,omitempty"`
	StarBlankFlags   *sector.StarBlankFieldFlags   `json:"starBlankFlags,omitempty"`
	SysAge           float64                       `json:"sysAge,omitempty"`
	SysFeh           float64                       `json:"sysFeh,omitempty"`
	Planet           *sector.ZoneBody              `json:"planet,omitempty"`
	PlanetBlankFlags *sector.PlanetBlankFieldFlags `json:"planetBlankFlags,omitempty"`
	Moon             *sector.Moon                  `json:"moon,omitempty"`
	HostPlanet       *sector.ZoneBody              `json:"hostPlanet,omitempty"`
	HostStarMass     float64                       `json:"hostStarMass,omitempty"`
	HostStarLum      float64                       `json:"hostStarLum,omitempty"`
	PressureBar      *float64                      `json:"pressureBar,omitempty"`
	Gases            map[string]float64            `json:"gases,omitempty"`
	Teq              float64                       `json:"teq,omitempty"`
	Grav             float64                       `json:"grav,omitempty"`
	ClaimInfo        *sector.ColonyClaimInfo       `json:"claimInfo,omitempty"`
	HostName         string                        `json:"hostName,omitempty"`
	SeedInput        any                           `json:"seedInput,omitempty"`
	Chance           *float64                      `json:"chance,omitempty"`
	Systems          []sector.SectorHexSystem      `json:"systems,omitempty"`
	HexVertices      []sector.Point2D              `json:"hexVertices,omitempty"`
}

func decodeOptionalJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	defer r.Body.Close()
	err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 24<<20)).Decode(dst)
	if err == io.EOF {
		return nil
	}
	return err
}

// RegisterGenerateRoutes mounts stateless, auth-friendly sector generation & physics endpoints.
func RegisterGenerateRoutes(mux *http.ServeMux) {
	cache := newSectorResponseCache(sectorCacheMaxEntries)
	mux.HandleFunc("POST /api/sectors/generate", func(w http.ResponseWriter, r *http.Request) {
		var req generateSectorRequest
		if err := decodeOptionalJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		cfg := req.toConfig()
		if msg := validateSectorConfig(cfg); msg != "" {
			writeErr(w, http.StatusBadRequest, "invalid_config", msg)
			return
		}
		key := sectorCacheKey(cfg, req.Compact, req.Fast, req.IncludeEmpires)
		payload, hit := cache.getOrCompute(key, func() sectorCachePayload {
			var grid sector.SectorHexGridData
			if req.Fast {
				grid = sector.GenerateSectorHexGridFast(cfg)
			} else {
				grid = sector.GenerateSectorHexGrid(cfg)
				if req.IncludeEmpires {
					grid.AutoEmpires = sector.AutoGenerateCivilizationsForSector(
						grid.Systems,
						grid.Hyperlanes,
						cfg.Seed,
						sector.AutoCivTerrestrialSpawnChance,
						sector.AutoCivOceanSpawnChance,
					)
				}
			}
			if req.Compact || req.Fast {
				grid.Cells = []sector.SectorHexCell{}
				for i := range grid.Systems {
					grid.Systems[i].SysResult = nil
				}
			}
			return encodeSectorPayload(grid)
		})
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if hit {
			w.Header().Set("X-Sector-Cache", "HIT")
		} else {
			w.Header().Set("X-Sector-Cache", "MISS")
		}
		if strings.Contains(strings.ToLower(r.Header.Get("Accept-Encoding")), "gzip") && len(payload.gzipBytes) > 0 {
			w.Header().Set("Content-Encoding", "gzip")
			w.Header().Add("Vary", "Accept-Encoding")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload.gzipBytes)
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload.jsonBytes)
	})

	mux.HandleFunc("POST /api/sectors/generate-3d", func(w http.ResponseWriter, r *http.Request) {
		var req generateSector3DRequest
		if err := decodeOptionalJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		cfg := req.toConfig()
		if cfg.StarCount < 1 || cfg.StarCount > 2000 {
			writeErr(w, http.StatusBadRequest, "invalid_config", "starCount must be between 1 and 2000")
			return
		}
		if cfg.RadiusLy < 1 || cfg.RadiusLy > 500 {
			writeErr(w, http.StatusBadRequest, "invalid_config", "radiusLy must be between 1 and 500")
			return
		}
		stars := sector.GenerateSectorStars(cfg)
		writeJSON(w, http.StatusOK, map[string]any{
			"config": cfg,
			"stars":  stars,
		})
	})

	mux.HandleFunc("POST /api/sectors/generate-empires", func(w http.ResponseWriter, r *http.Request) {
		var req generateEmpiresRequest
		if err := decodeOptionalJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		systems := req.Systems
		hyperlanes := req.Hyperlanes
		var seed int64 = 4289
		if req.SectorSeed != nil {
			seed = *req.SectorSeed
		}
		if len(systems) == 0 && req.SectorConfig != nil {
			cfg := req.SectorConfig.toConfig()
			if msg := validateSectorConfig(cfg); msg != "" {
				writeErr(w, http.StatusBadRequest, "invalid_config", msg)
				return
			}
			grid := sector.GenerateSectorHexGrid(cfg)
			systems = grid.Systems
			hyperlanes = grid.Hyperlanes
			if req.SectorSeed == nil {
				seed = cfg.Seed
			}
		}

		tChance := sector.AutoCivTerrestrialSpawnChance
		if req.TerrestrialSpawnChance != nil {
			tChance = *req.TerrestrialSpawnChance
		}
		oChance := sector.AutoCivOceanSpawnChance
		if req.OceanSpawnChance != nil {
			oChance = *req.OceanSpawnChance
		}
		empires := sector.AutoGenerateCivilizationsForSector(systems, hyperlanes, seed, tChance, oChance)
		writeJSON(w, http.StatusOK, map[string]any{"empires": empires})
	})

	mux.HandleFunc("POST /api/sectors/recompute-system", handleRecomputeSystem)
}

func handleRecomputeSystem(w http.ResponseWriter, r *http.Request) {
	var req recomputeSystemRequest
	if err := decodeOptionalJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}

	hostMass := req.HostStarMass
	if hostMass <= 0 {
		hostMass = 1.0
	}
	hostLum := req.HostStarLum
	if hostLum <= 0 {
		hostLum = 1.0
	}

	switch req.Mode {
	case "star_calc":
		if req.Star == nil {
			writeErr(w, http.StatusBadRequest, "missing_star", "star is required")
			return
		}
		out := sector.AutoCalculateStarFromMassAge(*req.Star, req.SysAge, req.SysFeh)
		writeJSON(w, http.StatusOK, map[string]any{"star": out})

	case "star_autofill":
		if req.Star == nil {
			writeErr(w, http.StatusBadRequest, "missing_star", "star is required")
			return
		}
		flags := sector.StarBlankFieldFlags{}
		if req.StarBlankFlags != nil {
			flags = *req.StarBlankFlags
		}
		out := sector.AutoFillBlankStarFields(*req.Star, req.SysAge, req.SysFeh, flags)
		writeJSON(w, http.StatusOK, map[string]any{"star": out})

	case "planet_calc":
		if req.Planet == nil {
			writeErr(w, http.StatusBadRequest, "missing_planet", "planet is required")
			return
		}
		out := sector.AutoCalculatePlanetPhysics(*req.Planet, hostMass, hostLum)
		writeJSON(w, http.StatusOK, map[string]any{"planet": out})

	case "planet_autofill":
		if req.Planet == nil {
			writeErr(w, http.StatusBadRequest, "missing_planet", "planet is required")
			return
		}
		flags := sector.PlanetBlankFieldFlags{}
		if req.PlanetBlankFlags != nil {
			flags = *req.PlanetBlankFlags
		}
		out := sector.AutoFillBlankPlanetFields(*req.Planet, hostMass, hostLum, flags)
		writeJSON(w, http.StatusOK, map[string]any{"planet": out})

	case "moon_calc":
		if req.Moon == nil || req.HostPlanet == nil {
			writeErr(w, http.StatusBadRequest, "missing_moon", "moon and hostPlanet are required")
			return
		}
		out := sector.AutoCalculateMoonPhysics(*req.Moon, *req.HostPlanet, hostLum)
		writeJSON(w, http.StatusOK, map[string]any{"moon": out})

	case "greenhouse":
		gh := sector.ComputeGreenhouseWarming(req.PressureBar, req.Gases, req.Teq, req.Grav)
		writeJSON(w, http.StatusOK, map[string]any{"greenhouseK": gh})

	case "colony_stats":
		if req.ClaimInfo == nil || req.Planet == nil {
			writeErr(w, http.StatusBadRequest, "missing_colony_input", "claimInfo and planet are required")
			return
		}
		report := sector.GenerateColonyStatusReport(*req.ClaimInfo, *req.Planet, req.Moon, req.HostName)
		writeJSON(w, http.StatusOK, map[string]any{"report": report})

	case "planetary_nebula":
		chance := sector.PlanetaryNebulaSpawnChance
		if req.Chance != nil {
			chance = *req.Chance
		}
		pn := sector.GeneratePlanetaryNebulaForSystem(req.Stars, req.SeedInput, chance)
		writeJSON(w, http.StatusOK, map[string]any{"planetaryNebula": pn})

	case "hyperlanes":
		lanes := sector.GenerateProceduralHyperlanes(req.Systems, req.HexVertices)
		writeJSON(w, http.StatusOK, map[string]any{"hyperlanes": lanes})

	default:
		writeErr(w, http.StatusBadRequest, "invalid_mode", "unsupported recompute mode")
	}
}
