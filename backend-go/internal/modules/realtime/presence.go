package realtime

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// PresenceEntry tracks a connected player's live lobby presence and active map view.
type PresenceEntry struct {
	GalaxyID        string    `json:"galaxyId"`
	UserID          string    `json:"userId"`
	DisplayName     string    `json:"displayName,omitempty"`
	Status          string    `json:"status"` // online | away | offline
	ActiveView      string    `json:"activeView,omitempty"`
	ActiveCoord     string    `json:"activeCoord,omitempty"`
	JoinedAt        time.Time `json:"joinedAt"`
	LastHeartbeatAt time.Time `json:"lastHeartbeatAt"`
}

// PresenceUpdateInput is the JSON payload for POST /api/realtime/galaxies/{galaxyId}/presence.
type PresenceUpdateInput struct {
	Status      string `json:"status,omitempty"`
	DisplayName string `json:"displayName,omitempty"`
	ActiveView  string `json:"activeView,omitempty"`
	ActiveCoord string `json:"activeCoord,omitempty"`
}

// UpsertPresence records a user's join/heartbeat/view state in a galaxy lobby
// and broadcasts a presence event.
func (h *Hub) UpsertPresence(ctx context.Context, galaxyID string, entry PresenceEntry) PresenceEntry {
	galID := strings.TrimSpace(galaxyID)
	userID := strings.TrimSpace(entry.UserID)
	if galID == "" || userID == "" {
		return entry
	}
	now := time.Now().UTC()
	status := strings.ToLower(strings.TrimSpace(entry.Status))
	if status == "" {
		status = "online"
	}

	h.mu.Lock()
	gMap := h.presence[galID]
	if gMap == nil {
		gMap = make(map[string]PresenceEntry)
		h.presence[galID] = gMap
	}
	h.prunePresenceLocked(gMap, now)

	existing, existed := gMap[userID]
	if existed {
		entry.JoinedAt = existing.JoinedAt
		if entry.DisplayName == "" {
			entry.DisplayName = existing.DisplayName
		}
		if entry.ActiveView == "" {
			entry.ActiveView = existing.ActiveView
		}
		if entry.ActiveCoord == "" {
			entry.ActiveCoord = existing.ActiveCoord
		}
	} else {
		entry.JoinedAt = now
	}
	entry.GalaxyID = galID
	entry.UserID = userID
	entry.Status = status
	entry.LastHeartbeatAt = now

	if status == "offline" {
		delete(gMap, userID)
		if len(gMap) == 0 {
			delete(h.presence, galID)
		}
	} else {
		gMap[userID] = entry
	}
	h.mu.Unlock()

	evtName := "presence.updated"
	if status == "offline" {
		evtName = "presence.left"
	} else if !existed {
		evtName = "presence.joined"
	}
	_ = h.BroadcastGalaxy(ctx, galID, contracts.RealtimeMessage{
		Topic:     "presence",
		Event:     evtName,
		GalaxyID:  galID,
		ActorID:   userID,
		Payload:   entry,
		Timestamp: now,
	})
	return entry
}

// RemovePresence marks a user as having left a galaxy lobby and broadcasts `presence.left`.
func (h *Hub) RemovePresence(ctx context.Context, galaxyID, userID string) {
	galID := strings.TrimSpace(galaxyID)
	uID := strings.TrimSpace(userID)
	if galID == "" || uID == "" {
		return
	}
	h.mu.Lock()
	gMap := h.presence[galID]
	existing, ok := gMap[uID]
	if ok {
		delete(gMap, uID)
		if len(gMap) == 0 {
			delete(h.presence, galID)
		}
	}
	h.mu.Unlock()

	if ok {
		existing.Status = "offline"
		existing.LastHeartbeatAt = time.Now().UTC()
		_ = h.BroadcastGalaxy(ctx, galID, contracts.RealtimeMessage{
			Topic:     "presence",
			Event:     "presence.left",
			GalaxyID:  galID,
			ActorID:   uID,
			Payload:   existing,
			Timestamp: existing.LastHeartbeatAt,
		})
	}
}

// ListPresence returns active (non-expired) presence entries for a galaxy lobby.
func (h *Hub) ListPresence(galaxyID string) []PresenceEntry {
	galID := strings.TrimSpace(galaxyID)
	now := time.Now().UTC()

	h.mu.Lock()
	gMap := h.presence[galID]
	if gMap != nil {
		h.prunePresenceLocked(gMap, now)
		if len(gMap) == 0 {
			delete(h.presence, galID)
			gMap = nil
		}
	}
	out := make([]PresenceEntry, 0, len(gMap))
	for _, e := range gMap {
		out = append(out, e)
	}
	h.mu.Unlock()

	sort.Slice(out, func(i, j int) bool {
		if out[i].JoinedAt.Equal(out[j].JoinedAt) {
			return out[i].UserID < out[j].UserID
		}
		return out[i].JoinedAt.Before(out[j].JoinedAt)
	})
	return out
}

func (h *Hub) prunePresenceLocked(gMap map[string]PresenceEntry, now time.Time) {
	cutoff := now.Add(-h.presenceTTL)
	for uid, e := range gMap {
		if e.LastHeartbeatAt.Before(cutoff) {
			delete(gMap, uid)
		}
	}
}
