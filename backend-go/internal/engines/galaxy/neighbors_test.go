package galaxy

import (
	"encoding/json"
	"testing"
)

func TestGenerateAdjacentGalaxySectorsParity(t *testing.T) {
	cfg := DefaultGalaxyConfig()
	full := GenerateGalaxyGrid(cfg)
	byCoord := make(map[string]GalaxySectorHex, len(full.Sectors))
	for _, s := range full.Sectors {
		byCoord[s.Coord] = s
	}

	neighbors := GenerateAdjacentGalaxySectors(cfg, "2525")
	if len(neighbors) != 6 {
		t.Fatalf("expected 6 neighbors for 2525, got %d", len(neighbors))
	}
	for _, nb := range neighbors {
		want, ok := byCoord[nb.Coord]
		if !ok {
			t.Fatalf("neighbor coord %s not found in full grid", nb.Coord)
		}
		gotJSON, _ := json.Marshal(nb)
		wantJSON, _ := json.Marshal(want)
		if string(gotJSON) != string(wantJSON) {
			t.Fatalf("neighbor %s mismatch:\ngot:  %s\nwant: %s", nb.Coord, gotJSON, wantJSON)
		}
	}

	// Corner hex (0101) has fewer than 6 valid neighbors.
	corner := GenerateAdjacentGalaxySectors(cfg, "0101")
	if len(corner) == 0 || len(corner) >= 6 {
		t.Fatalf("expected 1..5 corner neighbors for 0101, got %d", len(corner))
	}
}
