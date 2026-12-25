package xenobiology

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/surface_model"
)

type xenoFixture struct {
	Generators []string   `json:"generators"`
	Cases      []xenoCase `json:"cases"`
}

type xenoCase struct {
	ID          string                    `json:"id"`
	Description string                    `json:"description"`
	Input       xenoFixtureInput          `json:"input"`
	Flora       PlanetaryEcosystemSummary `json:"flora"`
	Fungi       PlanetaryFungiSummary     `json:"fungi"`
}

type xenoFixtureInput struct {
	Seed                 int64    `json:"seed"`
	HasBiosphere         bool     `json:"hasBiosphere"`
	BiosphereDescription string   `json:"biosphereDescription"`
	SystemAgeGyr         *float64 `json:"systemAgeGyr"`
	StarTeff             *float64 `json:"starTeff"`
	GravityG             *float64 `json:"gravityG"`
	PressureBar          *float64 `json:"pressureBar"`
	SolventKey           string   `json:"solventKey"`
	HasLiquid            *bool    `json:"hasLiquid"`
	HasLand              *bool    `json:"hasLand"`
	CoveragePct          *float64 `json:"coveragePct"`
	SurfaceTempK         *float64 `json:"surfaceTempK"`
	UsedSurfaceBiomeGrid bool     `json:"usedSurfaceBiomeGrid"`
}

func loadTerrestrialBiomeGrid(t *testing.T) []uint8 {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "parity", "fixtures", "surface_telemetry.json"))
	if err != nil {
		t.Fatalf("read surface_telemetry.json: %v", err)
	}
	var sf struct {
		Worlds []struct {
			Label         string                        `json:"label"`
			InputBody     surface_model.PlanetInput     `json:"inputBody"`
			HostZoneTitle string                        `json:"hostZoneTitle"`
			HostStars     []surface_model.StarNodeInput `json:"hostStars"`
		} `json:"worlds"`
	}
	if err := json.Unmarshal(raw, &sf); err != nil {
		t.Fatalf("unmarshal surface_telemetry.json: %v", err)
	}
	for _, w := range sf.Worlds {
		if w.Label == "terrestrial_habitable_world" {
			z := surface_model.ZoneInput{Title: w.HostZoneTitle}
			m := surface_model.GeneratePlanetarySurfaceModel(w.InputBody, nil, &z, w.HostStars, false)
			return m.BiomeGrid
		}
	}
	t.Fatalf("terrestrial_habitable_world not found in surface_telemetry.json")
	return nil
}

func TestXenobiologyParityAgainstGoldenFixture(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "parity", "fixtures", "xenobiology_sample.json"))
	if err != nil {
		t.Fatalf("read xenobiology_sample.json: %v", err)
	}
	var fix xenoFixture
	if err := json.Unmarshal(raw, &fix); err != nil {
		t.Fatalf("unmarshal xenobiology_sample.json: %v", err)
	}

	terrBiomeGrid := loadTerrestrialBiomeGrid(t)

	for _, tc := range fix.Cases {
		t.Run(tc.ID, func(t *testing.T) {
			var biomeGrid []uint8
			if tc.Input.UsedSurfaceBiomeGrid {
				biomeGrid = terrBiomeGrid
			}

			gotFlora := GeneratePlantEcosystem(EcosystemParams{
				Seed:                 tc.Input.Seed,
				HasBiosphere:         tc.Input.HasBiosphere,
				BiosphereDescription: tc.Input.BiosphereDescription,
				SystemAgeGyr:         tc.Input.SystemAgeGyr,
				StarTeff:             tc.Input.StarTeff,
				GravityG:             tc.Input.GravityG,
				PressureBar:          tc.Input.PressureBar,
				SolventKey:           tc.Input.SolventKey,
				HasLiquid:            tc.Input.HasLiquid,
				HasLand:              tc.Input.HasLand,
				CoveragePct:          tc.Input.CoveragePct,
				BiomeGrid:            biomeGrid,
				SurfaceTempK:         tc.Input.SurfaceTempK,
			})

			if !reflect.DeepEqual(gotFlora, tc.Flora) {
				gotJSON, _ := json.MarshalIndent(gotFlora, "", "  ")
				wantJSON, _ := json.MarshalIndent(tc.Flora, "", "  ")
				t.Errorf("flora mismatch for %s:\ngot:\n%s\nwant:\n%s", tc.ID, string(gotJSON), string(wantJSON))
			}

			plantMulti := gotFlora.IsMulticellular
			gotFungi := GenerateFungiEcosystem(FungiParams{
				Seed:                 tc.Input.Seed,
				HasBiosphere:         tc.Input.HasBiosphere,
				BiosphereDescription: tc.Input.BiosphereDescription,
				SystemAgeGyr:         tc.Input.SystemAgeGyr,
				StarTeff:             tc.Input.StarTeff,
				GravityG:             tc.Input.GravityG,
				PressureBar:          tc.Input.PressureBar,
				SolventKey:           tc.Input.SolventKey,
				HasLiquid:            tc.Input.HasLiquid,
				HasLand:              tc.Input.HasLand,
				CoveragePct:          tc.Input.CoveragePct,
				BiomeGrid:            biomeGrid,
				SurfaceTempK:         tc.Input.SurfaceTempK,
				PlantMulticellular:   &plantMulti,
			})

			if !reflect.DeepEqual(gotFungi, tc.Fungi) {
				gotJSON, _ := json.MarshalIndent(gotFungi, "", "  ")
				wantJSON, _ := json.MarshalIndent(tc.Fungi, "", "  ")
				t.Errorf("fungi mismatch for %s:\ngot:\n%s\nwant:\n%s", tc.ID, string(gotJSON), string(wantJSON))
			}
		})
	}
}
