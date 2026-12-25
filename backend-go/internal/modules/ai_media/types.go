package ai_media

import (
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Supported AI image models, providers, and styles.
const (
	ModelFluxSchnell = "flux-schnell"
	ModelImagen3     = "imagen-3"

	ProviderTogether         = "together"
	ProviderPollinationsFree = "pollinations-free"
	ProviderGeminiImagen3    = "gemini-imagen-3"
	ProviderSandboxMock      = "sandbox-mock"

	SpeciesStyleBotanicalPlate      = "botanical-plate"
	SpeciesStylePhotorealisticField = "photorealistic-field"
	SurfaceStyleLandscape16x9       = "landscape-16-9"
	SurfaceStyleFirstPerson4x3      = "first-person-4-3"
	SurfaceStyleOrbitalPanoramic    = "orbital-panoramic"

	VaultKeyTogether     = "together_api_key"
	VaultKeyGemini       = "gemini_api_key"
	VaultKeyPollinations = "pollinations_api_key"
)

// ImageDimensions defines pixel output size for a requested aspect ratio.
type ImageDimensions struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

// DimensionsForAspectRatio maps aspect ratio strings to FLUX pixel dimensions.
func DimensionsForAspectRatio(aspectRatio string) ImageDimensions {
	switch aspectRatio {
	case "16:9":
		return ImageDimensions{Width: 1280, Height: 720}
	case "4:3":
		return ImageDimensions{Width: 1152, Height: 864}
	case "3:4":
		return ImageDimensions{Width: 864, Height: 1152}
	case "9:16":
		return ImageDimensions{Width: 720, Height: 1280}
	default:
		return ImageDimensions{Width: 1024, Height: 1024}
	}
}

// NormalizeAspectRatio validates and canonicalizes aspect ratios.
func NormalizeAspectRatio(raw string) string {
	switch raw {
	case "16:9", "4:3", "3:4", "9:16", "1:1":
		return raw
	default:
		return "1:1"
	}
}

// SpeciesSpec carries xenobiology species attributes for prompt synthesis.
type SpeciesSpec struct {
	Kingdom            string   `json:"kingdom,omitempty"` // "Plantae" | "Fungi"
	CommonName         string   `json:"commonName"`
	ScientificName     string   `json:"scientificName"`
	GrowthForm         string   `json:"growthForm"`
	FormCategory       string   `json:"formCategory"`
	StructuralPolymer  string   `json:"structuralPolymer"`
	PigmentName        string   `json:"pigmentName"`
	PigmentColorHex    string   `json:"pigmentColorHex"`
	ReproductionMethod string   `json:"reproductionMethod"`
	AverageHeightM     float64  `json:"averageHeightM"`
	AverageSpreadM     float64  `json:"averageSpreadM"`
	NativeBiomeNames   []string `json:"nativeBiomeNames,omitempty"`
	Adaptations        []string `json:"adaptations,omitempty"`
}

// SpeciesPromptParams mirrors frontend `buildSpeciesImagePrompt` input.
type SpeciesPromptParams struct {
	Species     SpeciesSpec `json:"species"`
	PlanetName  string      `json:"planetName,omitempty"`
	StarTeff    float64     `json:"starTeff,omitempty"`
	GravityG    float64     `json:"gravityG,omitempty"`
	PressureBar *float64    `json:"pressureBar,omitempty"`
	SolventKey  string      `json:"solventKey,omitempty"`
	Style       string      `json:"style,omitempty"` // botanical-plate | photorealistic-field
}

// SurfacePromptParams mirrors frontend `buildPlanetSurfaceImagePrompt` input.
type SurfacePromptParams struct {
	PlanetName         string   `json:"planetName"`
	PlanetClass        string   `json:"planetClass"`
	BiomeName          string   `json:"biomeName,omitempty"`
	SecondaryBiomeName string   `json:"secondaryBiomeName,omitempty"`
	ElevationMeters    *float64 `json:"elevationMeters,omitempty"`
	TemperatureK       *float64 `json:"temperatureK,omitempty"`
	PressureBar        *float64 `json:"pressureBar,omitempty"`
	SolventKey         string   `json:"solventKey,omitempty"`
	LiquidCoveragePct  *float64 `json:"liquidCoveragePct,omitempty"`
	CloudCoveragePct   *float64 `json:"cloudCoveragePct,omitempty"`
	HasBiosphere       bool     `json:"hasBiosphere,omitempty"`
	BiosphereSummary   string   `json:"biosphereSummary,omitempty"`
	HostStarTeff       float64  `json:"hostStarTeff,omitempty"`
	StarColorHex       string   `json:"starColorHex,omitempty"`
	TimeOfDay          string   `json:"timeOfDay,omitempty"`
	IsTidallyLocked    bool     `json:"isTidallyLocked,omitempty"`
	Style              string   `json:"style,omitempty"` // landscape-16-9 | first-person-4-3 | orbital-panoramic
}

// PromptPreviewRequest previews a synthesized prompt without consuming quota.
type PromptPreviewRequest struct {
	Kind    string               `json:"kind"` // species | surface
	Species *SpeciesPromptParams `json:"species,omitempty"`
	Surface *SurfacePromptParams `json:"surface,omitempty"`
}

// PromptPreviewResponse returns the synthesized prompt and recommended aspect ratio.
type PromptPreviewResponse struct {
	Kind                   string `json:"kind"`
	Style                  string `json:"style"`
	Prompt                 string `json:"prompt"`
	RecommendedAspectRatio string `json:"recommendedAspectRatio"`
}

// GenerateRequest submits an AI image generation request.
// Notice: ZERO API key fields are accepted; any client attempt to pass keys is rejected.
type GenerateRequest struct {
	Prompt         string               `json:"prompt,omitempty"`
	Kind           string               `json:"kind,omitempty"` // optional: species | surface
	Species        *SpeciesPromptParams `json:"species,omitempty"`
	Surface        *SurfacePromptParams `json:"surface,omitempty"`
	Model          string               `json:"model,omitempty"`          // flux-schnell | imagen-3
	FluxProvider   string               `json:"fluxProvider,omitempty"`   // together | pollinations-free
	AspectRatio    string               `json:"aspectRatio,omitempty"`    // 1:1 | 16:9 | 4:3 | 3:4 | 9:16
	OutputMimeType string               `json:"outputMimeType,omitempty"` // image/jpeg | image/png
	IdempotencyKey string               `json:"idempotencyKey,omitempty"`
}

// GenerateResponse returns the generated (or cached) image data URL and metadata.
type GenerateResponse struct {
	ID          string    `json:"id"`
	CacheKey    string    `json:"cacheKey"`
	ImageURL    string    `json:"imageUrl"`
	MimeType    string    `json:"mimeType"`
	Prompt      string    `json:"prompt"`
	Model       string    `json:"model"`
	Provider    string    `json:"provider"`
	AspectRatio string    `json:"aspectRatio"`
	DurationMs  int       `json:"durationMs"`
	Cached      bool      `json:"cached"`
	CostUSD     float64   `json:"costUsd"`
	CreatedAt   time.Time `json:"createdAt"`
}

// CacheEntry represents one persisted row in `ai_media_cache`.
type CacheEntry struct {
	ID           string    `json:"id"`
	CacheKey     string    `json:"cacheKey"`
	OwnerUserID  string    `json:"ownerUserId"`
	OrgID        string    `json:"orgId,omitempty"`
	Model        string    `json:"model"`
	Provider     string    `json:"provider"`
	Prompt       string    `json:"prompt"`
	AspectRatio  string    `json:"aspectRatio"`
	MimeType     string    `json:"mimeType"`
	ImageDataURL string    `json:"imageUrl"`
	DurationMs   int       `json:"durationMs"`
	CreatedAt    time.Time `json:"createdAt"`
}

// ModelOption describes an available model without exposing any credentials.
type ModelOption struct {
	ID               string   `json:"id"`
	Label            string   `json:"label"`
	DefaultProvider  string   `json:"defaultProvider"`
	LiveConfigured   bool     `json:"liveConfigured"`
	Mode             string   `json:"mode"` // live | sandbox-mock
	EstimatedCostUSD float64  `json:"estimatedCostUsd"`
	AspectRatios     []string `json:"aspectRatios"`
}

// ConfigResponse is returned by GET /api/ai-media/config (zero secrets!).
type ConfigResponse struct {
	DefaultModel string                 `json:"defaultModel"`
	SandboxMode  bool                   `json:"sandboxMode"`
	Models       []ModelOption          `json:"models"`
	Quota        *contracts.QuotaStatus `json:"quota,omitempty"`
}

// HistoryResponse is returned by GET /api/ai-media/history.
type HistoryResponse struct {
	Items []CacheEntry `json:"items"`
	Count int          `json:"count"`
}
