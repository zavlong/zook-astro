package sector

import (
	"encoding/json"
	"testing"
)

func TestZoneBodyMarshalJSON_PlanetPreservesEmptySlicesAndZeros(t *testing.T) {
	body := ZoneBody{
		Kind:        "planet",
		A:           1.0,
		MassEarth:   1.0,
		RadiusEarth: 1.0,
		Moons:       nil,
		Gases:       nil,
	}

	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal planet: %v", err)
	}

	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal planet: %v", err)
	}

	moons, ok := decoded["moons"].([]any)
	if !ok || len(moons) != 0 {
		t.Fatalf("expected empty moons array, got %#v (raw=%s)", decoded["moons"], string(raw))
	}
	gases, ok := decoded["gases"].(map[string]any)
	if !ok || len(gases) != 0 {
		t.Fatalf("expected empty gases object, got %#v (raw=%s)", decoded["gases"], string(raw))
	}

	for _, key := range []string{"e", "iceFrac", "gasFrac", "rockFrac", "argPeriDeg", "greenhouseK", "axialTiltDeg", "rotationHours", "orbitalPeriodDays"} {
		val, exists := decoded[key]
		if !exists {
			t.Fatalf("expected key %q to be preserved in planet JSON (raw=%s)", key, string(raw))
		}
		if num, ok := val.(float64); !ok || num != 0 {
			t.Fatalf("expected key %q == 0, got %#v", key, val)
		}
	}
}

func TestZoneBodyMarshalJSON_BeltStaysLean(t *testing.T) {
	body := ZoneBody{
		Kind:      "belt",
		Role:      "Asteroid Belt",
		A:         2.5,
		ABirth:    2.5,
		BeltWidth: 0.4,
		MassEarth: 0.0005,
	}

	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal belt: %v", err)
	}

	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal belt: %v", err)
	}

	for _, forbidden := range []string{"moons", "planetClass", "gases", "hydrosphere"} {
		if _, exists := decoded[forbidden]; exists {
			t.Fatalf("belt JSON must not contain %q (raw=%s)", forbidden, string(raw))
		}
	}
	if decoded["role"] != "Asteroid Belt" || decoded["a"] != 2.5 {
		t.Fatalf("unexpected belt JSON payload: %s", string(raw))
	}
}
