package surface

import (
	"errors"
	"time"

	"github.com/zookastro/backend-go/internal/engines/surface_model"
	"github.com/zookastro/backend-go/internal/engines/xenobiology"
)

// Domain errors mapped to HTTP status codes in routes.go.
var (
	ErrUnauthorized = errors.New("surface: authentication required")
	ErrForbidden    = errors.New("surface: forbidden")
	ErrNotFound     = errors.New("surface: resource not found")
	ErrBadRequest   = errors.New("surface: invalid input")
)

// EventBus event type constants published by the surface vertical module.
const (
	EventBookmarkCreated  = "surface.bookmark.created"
	EventBookmarkDeleted  = "surface.bookmark.deleted"
	EventColonyCreated    = "surface.colony.created"
	EventColonyUpdated    = "surface.colony.updated"
	EventColonyDeleted    = "surface.colony.deleted"
	EventDiscoveryCreated = "surface.discovery.created"
	EventDiscoveryDeleted = "surface.discovery.deleted"
)

// TenantScope carries caller identity for PostgreSQL RLS and MemoryStore isolation.
type TenantScope struct {
	UserID  string
	OrgID   string
	IsAdmin bool
}

// ListFilter filters persisted bookmarks, colonies, and discoveries.
type ListFilter struct {
	Scope     string
	GalaxyID  string
	PlanetKey string
	Kingdom   string
	Query     string
}

// BookmarkRecord represents a persisted planetary survey coordinate bookmark.
type BookmarkRecord struct {
	ID          string    `json:"id"`
	OwnerUserID string    `json:"ownerUserId"`
	OrgID       string    `json:"orgId,omitempty"`
	GalaxyID    string    `json:"galaxyId"`
	PlanetKey   string    `json:"planetKey"`
	Lat         float64   `json:"lat"`
	Lon         float64   `json:"lon"`
	Label       string    `json:"label"`
	Notes       string    `json:"notes"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

// BookmarkInput validates creation of a surface survey bookmark.
type BookmarkInput struct {
	OrgID     string  `json:"orgId,omitempty"`
	GalaxyID  string  `json:"galaxyId"`
	PlanetKey string  `json:"planetKey"`
	Lat       float64 `json:"lat"`
	Lon       float64 `json:"lon"`
	Label     string  `json:"label"`
	Notes     string  `json:"notes"`
}

// ColonyRecord represents a persisted planetary colony cityscape.
type ColonyRecord struct {
	ID          string         `json:"id"`
	OwnerUserID string         `json:"ownerUserId"`
	OrgID       string         `json:"orgId,omitempty"`
	GalaxyID    string         `json:"galaxyId"`
	PlanetKey   string         `json:"planetKey"`
	CityName    string         `json:"cityName"`
	Designation string         `json:"designation"`
	Coords      map[string]any `json:"coords"`
	Metrics     map[string]any `json:"metrics"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// ColonyInput validates creation or update of a planetary colony cityscape.
type ColonyInput struct {
	OrgID       string         `json:"orgId,omitempty"`
	GalaxyID    string         `json:"galaxyId"`
	PlanetKey   string         `json:"planetKey"`
	CityName    string         `json:"cityName"`
	Designation string         `json:"designation"`
	Coords      map[string]any `json:"coords"`
	Metrics     map[string]any `json:"metrics"`
}

// DiscoveryRecord represents a catalogued xenoflora or xenofungi discovery.
type DiscoveryRecord struct {
	ID           string         `json:"id"`
	OwnerUserID  string         `json:"ownerUserId"`
	OrgID        string         `json:"orgId,omitempty"`
	GalaxyID     string         `json:"galaxyId"`
	PlanetKey    string         `json:"planetKey"`
	SpeciesKey   string         `json:"speciesKey"`
	Kingdom      string         `json:"kingdom"`
	BinomialName string         `json:"binomialName"`
	CommonName   string         `json:"commonName"`
	Species      map[string]any `json:"species"`
	IsPublic     bool           `json:"isPublic"`
	DiscoveredAt time.Time      `json:"discoveredAt"`
}

// DiscoveryInput validates creation of a xenobiology discovery log entry.
type DiscoveryInput struct {
	OrgID        string         `json:"orgId,omitempty"`
	GalaxyID     string         `json:"galaxyId"`
	PlanetKey    string         `json:"planetKey"`
	SpeciesKey   string         `json:"speciesKey"`
	Kingdom      string         `json:"kingdom"`
	BinomialName string         `json:"binomialName"`
	CommonName   string         `json:"commonName"`
	Species      map[string]any `json:"species"`
	IsPublic     bool           `json:"isPublic"`
}

// SurfaceModelRequest requests canonical planetary surface model telemetry.
type SurfaceModelRequest struct {
	Planet       surface_model.PlanetInput     `json:"planet"`
	Moon         *surface_model.MoonInput      `json:"moon,omitempty"`
	Zone         *surface_model.ZoneInput      `json:"zone,omitempty"`
	Stars        []surface_model.StarNodeInput `json:"stars,omitempty"`
	IconFastMode bool                          `json:"iconFastMode,omitempty"`
}

// SurfaceModelResponse returns canonical planetary telemetry, grid statistics, and biome metadata.
type SurfaceModelResponse struct {
	Telemetry     surface_model.SurfaceTelemetrySummary `json:"telemetry"`
	GridSummaries surface_model.GridSummaries           `json:"gridSummaries"`
	Biomes        []surface_model.BiomeDef              `json:"biomes"`
}

// SampleCoord specifies a latitude/longitude coordinate to sample.
type SampleCoord struct {
	Lat float64 `json:"lat"`
	Lon float64 `json:"lon"`
}

// SurfaceSampleRequest requests one or more lat/lon surface telemetry samples.
type SurfaceSampleRequest struct {
	Planet       surface_model.PlanetInput     `json:"planet"`
	Moon         *surface_model.MoonInput      `json:"moon,omitempty"`
	Zone         *surface_model.ZoneInput      `json:"zone,omitempty"`
	Stars        []surface_model.StarNodeInput `json:"stars,omitempty"`
	IconFastMode bool                          `json:"iconFastMode,omitempty"`
	Lat          *float64                      `json:"lat,omitempty"`
	Lon          *float64                      `json:"lon,omitempty"`
	Points       []SampleCoord                 `json:"points,omitempty"`
}

// SurfaceSampleResponse returns sampled lat/lon telemetry points.
type SurfaceSampleResponse struct {
	Seed    uint32                                `json:"seed"`
	Samples []surface_model.SurfacePointTelemetry `json:"samples"`
}

// XenobiologyRequest generates procedural flora and fungi ecosystems for a world.
// Callers may supply explicit EcosystemParams or a Planet/Moon/Zone/Stars body to derive biomeGrid.
type XenobiologyRequest struct {
	Seed                 int64                         `json:"seed"`
	HasBiosphere         bool                          `json:"hasBiosphere"`
	BiosphereDescription string                        `json:"biosphereDescription,omitempty"`
	SystemAgeGyr         *float64                      `json:"systemAgeGyr,omitempty"`
	StarTeff             *float64                      `json:"starTeff,omitempty"`
	GravityG             *float64                      `json:"gravityG,omitempty"`
	PressureBar          *float64                      `json:"pressureBar,omitempty"`
	SolventKey           string                        `json:"solventKey,omitempty"`
	HasLiquid            *bool                         `json:"hasLiquid,omitempty"`
	HasLand              *bool                         `json:"hasLand,omitempty"`
	CoveragePct          *float64                      `json:"coveragePct,omitempty"`
	SurfaceTempK         *float64                      `json:"surfaceTempK,omitempty"`
	Planet               *surface_model.PlanetInput    `json:"planet,omitempty"`
	Moon                 *surface_model.MoonInput      `json:"moon,omitempty"`
	Zone                 *surface_model.ZoneInput      `json:"zone,omitempty"`
	Stars                []surface_model.StarNodeInput `json:"stars,omitempty"`
}

// XenobiologyResponse returns both generated flora and fungi catalogs.
type XenobiologyResponse struct {
	Flora xenobiology.PlanetaryEcosystemSummary `json:"flora"`
	Fungi xenobiology.PlanetaryFungiSummary     `json:"fungi"`
}
