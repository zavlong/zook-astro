package httpapi

import (
	"encoding/json"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/sector"
	stargenengine "github.com/zookastro/backend-go/internal/engines/stargen"
)

func TestConvertStarGenToSectorMatchesJSONRoundTrip(t *testing.T) {
	seed := int64(4242)
	src := stargenengine.Generate(stargenengine.StarGenParams{
		SysMass:    1.15,
		Age:        4.2,
		FeH:        0.05,
		ForcedMult: "2",
		Seed:       &seed,
		ID:         "SYS-1010-1042",
		Name:       "Parity Binary",
	})

	direct := convertStarGenToSector(&src)
	rawDirect, err := json.Marshal(direct)
	if err != nil {
		t.Fatalf("marshal direct: %v", err)
	}

	rawSrc, err := json.Marshal(src)
	if err != nil {
		t.Fatalf("marshal src: %v", err)
	}
	var roundTrip sector.StarSystemResult
	if err := json.Unmarshal(rawSrc, &roundTrip); err != nil {
		t.Fatalf("unmarshal roundTrip: %v", err)
	}
	rawRoundTrip, err := json.Marshal(&roundTrip)
	if err != nil {
		t.Fatalf("marshal roundTrip: %v", err)
	}

	if string(rawDirect) != string(rawRoundTrip) {
		t.Fatalf("direct conversion differs from JSON round-trip:\ndirect len=%d\nroundTrip len=%d", len(rawDirect), len(rawRoundTrip))
	}
}

func TestGenerateSectorHexGridFastParity(t *testing.T) {
	wireDefaultStarGen()
	cfg := sector.DefaultSectorConfig()
	cfg.Columns = 16
	cfg.Rows = 16
	cfg.Density = 0.5

	full := sector.GenerateSectorHexGrid(cfg)
	fast := sector.GenerateSectorHexGridFast(cfg)

	if len(fast.Systems) != len(full.Systems) {
		t.Fatalf("system count mismatch: fast=%d full=%d", len(fast.Systems), len(full.Systems))
	}
	if len(fast.Hyperlanes) != len(full.Hyperlanes) {
		t.Fatalf("hyperlane count mismatch: fast=%d full=%d", len(fast.Hyperlanes), len(full.Hyperlanes))
	}
	for i := range full.Systems {
		fs, ls := full.Systems[i], fast.Systems[i]
		if fs.ID != ls.ID || fs.Coord != ls.Coord || fs.X != ls.X || fs.Y != ls.Y ||
			fs.PrimaryClass != ls.PrimaryClass || fs.ColorHex != ls.ColorHex ||
			len(fs.CompanionStars) != len(ls.CompanionStars) {
			t.Fatalf("system[%d] mismatch: fast=%+v full=%+v", i, ls, fs)
		}
		if (fs.Z == nil) != (ls.Z == nil) || (fs.Z != nil && *fs.Z != *ls.Z) {
			t.Fatalf("system[%d] z mismatch", i)
		}
	}
}
