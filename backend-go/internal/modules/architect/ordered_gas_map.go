package architect

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// OrderedGasEntry represents one gas composition key-value pair in deterministic insertion order.
type OrderedGasEntry struct {
	Key   string
	Value float64
}

// OrderedGasMap preserves JSON object key ordering for atmospheric gas composition
// while still serializing as a standard JSON object (`{"N2":0.78,"O2":0.21}`).
type OrderedGasMap struct {
	Entries []OrderedGasEntry
}

// Get returns the value for key and whether it exists.
func (m OrderedGasMap) Get(key string) (float64, bool) {
	for _, e := range m.Entries {
		if e.Key == key {
			return e.Value, true
		}
	}
	return 0, false
}

// Val returns the value for key or 0 if absent.
func (m OrderedGasMap) Val(key string) float64 {
	v, _ := m.Get(key)
	return v
}

// Set updates or appends a gas entry.
func (m *OrderedGasMap) Set(key string, val float64) {
	for i := range m.Entries {
		if m.Entries[i].Key == key {
			m.Entries[i].Value = val
			return
		}
	}
	m.Entries = append(m.Entries, OrderedGasEntry{Key: key, Value: val})
}

// Clone returns a shallow copy of the ordered gas map.
func (m OrderedGasMap) Clone() OrderedGasMap {
	if len(m.Entries) == 0 {
		return OrderedGasMap{}
	}
	cp := make([]OrderedGasEntry, len(m.Entries))
	copy(cp, m.Entries)
	return OrderedGasMap{Entries: cp}
}

// Len returns the number of gas entries.
func (m OrderedGasMap) Len() int {
	return len(m.Entries)
}

// UnmarshalJSON decodes a JSON object while preserving original key order.
func (m *OrderedGasMap) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		m.Entries = nil
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	tok, err := dec.Token()
	if err != nil {
		return err
	}
	delim, ok := tok.(json.Delim)
	if !ok || delim != '{' {
		return fmt.Errorf("architect: expected JSON object for gas map")
	}
	var entries []OrderedGasEntry
	for dec.More() {
		kTok, err := dec.Token()
		if err != nil {
			return err
		}
		key, ok := kTok.(string)
		if !ok {
			return fmt.Errorf("architect: expected string key in gas map")
		}
		var val float64
		if err := dec.Decode(&val); err != nil {
			return err
		}
		entries = append(entries, OrderedGasEntry{Key: key, Value: val})
	}
	if _, err := dec.Token(); err != nil {
		return err
	}
	m.Entries = entries
	return nil
}

// MarshalJSON encodes the gas map as a JSON object preserving entry order.
func (m OrderedGasMap) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	buf.WriteByte('{')
	for i, e := range m.Entries {
		if i > 0 {
			buf.WriteByte(',')
		}
		kb, err := json.Marshal(e.Key)
		if err != nil {
			return nil, err
		}
		buf.Write(kb)
		buf.WriteByte(':')
		vb, err := json.Marshal(e.Value)
		if err != nil {
			return nil, err
		}
		buf.Write(vb)
	}
	buf.WriteByte('}')
	return buf.Bytes(), nil
}

// ============================================================================
// Architect 4-Tier Custom System Tree & Cloud Project Types
