package ai_media

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain event emitted when a new AI media asset is synthesized.
const EventImageGenerated = "ai_media.image.generated"

// ServiceOptions configures sandbox mode and HTTP client overrides for AI Media.
type ServiceOptions struct {
	Provider ProviderConfig
}

// Service orchestrates prompt synthesis, server-side caching, quota circuit-breaking,
// vault credential resolution, and AI usage telemetry.
type Service struct {
	store Store
	opts  ServiceOptions

	mu        sync.RWMutex
	secrets   contracts.SecretProvider
	quota     contracts.QuotaGuard
	aiUsage   contracts.AIUsageRecorder
	publisher contracts.EventPublisher
}

// NewService constructs a vault-backed AI Media service.
func NewService(store Store, deps core.Deps, opts ServiceOptions) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{
		store:     store,
		opts:      opts,
		secrets:   deps.Secrets,
		quota:     deps.Quota,
		aiUsage:   deps.AIUsage,
		publisher: deps.EffectivePublisher(),
	}
}

// BindDeps refreshes injected contract capabilities when the module is mounted.
func (s *Service) BindDeps(deps core.Deps) {
	s.mu.Lock()
	if deps.Secrets != nil {
		s.secrets = deps.Secrets
	}
	if deps.Quota != nil {
		s.quota = deps.Quota
	}
	if deps.AIUsage != nil {
		s.aiUsage = deps.AIUsage
	}
	if pub := deps.EffectivePublisher(); pub != nil {
		s.publisher = pub
	}
	s.mu.Unlock()
}

func (s *Service) snapshotDeps() (contracts.SecretProvider, contracts.QuotaGuard, contracts.AIUsageRecorder, contracts.EventPublisher) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.secrets, s.quota, s.aiUsage, s.publisher
}

// GetConfig returns available AI image models, live/sandbox posture, and caller quota status.
// Zero secret values or hints are ever included.
func (s *Service) GetConfig(ctx context.Context, principal contracts.Principal) ConfigResponse {
	secrets, quotaGuard, _, _ := s.snapshotDeps()
	sandbox := s.opts.Provider.SandboxMode

	hasTogether := !sandbox && isVaultSecretConfigured(ctx, secrets, VaultKeyTogether)
	hasGemini := !sandbox && isVaultSecretConfigured(ctx, secrets, VaultKeyGemini)

	fluxMode := ProviderSandboxMock
	fluxProvider := ProviderSandboxMock
	if hasTogether {
		fluxMode = "live"
		fluxProvider = ProviderTogether
	}
	imagenMode := ProviderSandboxMock
	imagenProvider := ProviderSandboxMock
	if hasGemini {
		imagenMode = "live"
		imagenProvider = ProviderGeminiImagen3
	}

	ratios := []string{"1:1", "16:9", "4:3", "3:4", "9:16"}
	resp := ConfigResponse{
		DefaultModel: ModelFluxSchnell,
		SandboxMode:  sandbox || (!hasTogether && !hasGemini),
		Models: []ModelOption{
			{
				ID:               ModelFluxSchnell,
				Label:            "FLUX.1 [schnell]",
				DefaultProvider:  fluxProvider,
				LiveConfigured:   hasTogether,
				Mode:             fluxMode,
				EstimatedCostUSD: costTogetherFluxSchnellUSD,
				AspectRatios:     ratios,
			},
			{
				ID:               ModelImagen3,
				Label:            "Google Imagen 3",
				DefaultProvider:  imagenProvider,
				LiveConfigured:   hasGemini,
				Mode:             imagenMode,
				EstimatedCostUSD: costGeminiImagen3USD,
				AspectRatios:     ratios,
			},
		},
	}

	if quotaGuard != nil && (principal.IsAuthenticated() || principal.IsPlatformAdmin()) {
		if subject := principal.EffectiveSubjectID(); subject != "" {
			if st, err := quotaGuard.GetStatus(ctx, subject); err == nil {
				resp.Quota = &st
			}
		}
	}
	return resp
}

// PreviewPrompt synthesizes a species or planetary surface image prompt deterministically.
func (s *Service) PreviewPrompt(req PromptPreviewRequest) (PromptPreviewResponse, error) {
	kind := strings.ToLower(strings.TrimSpace(req.Kind))
	if kind == "" {
		if req.Species != nil {
			kind = "species"
		} else if req.Surface != nil {
			kind = "surface"
		}
	}
	switch kind {
	case "species":
		if req.Species == nil {
			return PromptPreviewResponse{}, fmt.Errorf("%w: species payload is required", ErrInvalidInput)
		}
		prompt, style, aspect := BuildSpeciesImagePrompt(*req.Species)
		return PromptPreviewResponse{
			Kind:                   "species",
			Style:                  style,
			Prompt:                 prompt,
			RecommendedAspectRatio: aspect,
		}, nil
	case "surface":
		if req.Surface == nil {
			return PromptPreviewResponse{}, fmt.Errorf("%w: surface payload is required", ErrInvalidInput)
		}
		prompt, style, aspect := BuildPlanetSurfaceImagePrompt(*req.Surface)
		return PromptPreviewResponse{
			Kind:                   "surface",
			Style:                  style,
			Prompt:                 prompt,
			RecommendedAspectRatio: aspect,
		}, nil
	default:
		return PromptPreviewResponse{}, fmt.Errorf("%w: unsupported prompt kind %q (expected species or surface)", ErrInvalidInput, req.Kind)
	}
}

// Generate synthesizes or retrieves a cached AI image using server-side vault keys,
// enforcing Reserve -> Provider -> Commit/Refund quota guardrails and usage telemetry.
func (s *Service) Generate(ctx context.Context, principal contracts.Principal, req GenerateRequest) (GenerateResponse, error) {
	if !principal.IsAuthenticated() && !principal.IsPlatformAdmin() {
		return GenerateResponse{}, ErrUnauthorized
	}

	prompt, defaultAspect, err := s.resolvePrompt(req)
	if err != nil {
		return GenerateResponse{}, err
	}

	model := normalizeModel(req.Model)
	aspect := strings.TrimSpace(req.AspectRatio)
	if aspect == "" {
		aspect = defaultAspect
	}
	aspect = NormalizeAspectRatio(aspect)
	outputMime := strings.TrimSpace(req.OutputMimeType)
	if outputMime != "image/png" {
		outputMime = "image/jpeg"
	}
	fluxPref := strings.ToLower(strings.TrimSpace(req.FluxProvider))

	secrets, quotaGuard, aiUsage, publisher := s.snapshotDeps()
	providerChoice, apiKey, estUSD := s.selectProvider(ctx, secrets, model, fluxPref)

	cacheKey := computeCacheKey(principal.EffectiveSubjectID(), model, providerChoice, aspect, outputMime, prompt)

	// 1. Check server-side cache FIRST — cache hits NEVER charge or reserve quota!
	if cached, ok, err := s.store.GetByCacheKey(ctx, principal, cacheKey); err == nil && ok {
		return GenerateResponse{
			ID:          cached.ID,
			CacheKey:    cached.CacheKey,
			ImageURL:    cached.ImageDataURL,
			MimeType:    cached.MimeType,
			Prompt:      cached.Prompt,
			Model:       cached.Model,
			Provider:    cached.Provider,
			AspectRatio: cached.AspectRatio,
			DurationMs:  cached.DurationMs,
			Cached:      true,
			CostUSD:     0,
			CreatedAt:   cached.CreatedAt,
		}, nil
	}

	// 2. Reserve quota BEFORE calling any image provider.
	var reservation contracts.QuotaReservation
	hasReservation := false
	if quotaGuard != nil {
		res, err := quotaGuard.Reserve(ctx, contracts.QuotaReserveRequest{
			SubjectID:      principal.EffectiveSubjectID(),
			OrgID:          principal.OrgID,
			UserID:         principal.UserID,
			IdempotencyKey: strings.TrimSpace(req.IdempotencyKey),
			Operation:      "ai_media.generate",
			Model:          model,
			Units:          1,
			EstimatedUSD:   estUSD,
		})
		if err != nil {
			return GenerateResponse{}, fmt.Errorf("%w: %v", ErrQuotaExceeded, err)
		}
		reservation = res
		hasReservation = true
	}

	// 3. Execute provider (or deterministic sandbox SVG renderer).
	out, provErr := s.executeProvider(ctx, providerChoice, apiKey, model, prompt, aspect, outputMime)
	if provErr != nil {
		if hasReservation && quotaGuard != nil {
			_, _ = quotaGuard.Refund(ctx, reservation.ReservationID, provErr.Error())
		}
		return GenerateResponse{}, provErr
	}

	// 4. Commit reservation & emit AI usage telemetry.
	if hasReservation && quotaGuard != nil {
		_, _ = quotaGuard.Commit(ctx, reservation.ReservationID, 1, out.ActualUSD)
	}
	now := time.Now().UTC()
	if aiUsage != nil {
		_ = aiUsage.RecordAIUsage(ctx, contracts.AIUsageRecord{
			SubjectID:    principal.EffectiveSubjectID(),
			OrgID:        principal.OrgID,
			UserID:       principal.UserID,
			Operation:    "ai_media.generate",
			Provider:     out.Provider,
			Model:        out.Model,
			InputTokens:  int64(len(strings.Fields(prompt))),
			OutputTokens: 1,
			CostUSD:      out.ActualUSD,
			LatencyMs:    out.DurationMs,
			OccurredAt:   now,
		})
	}

	// 5. Persist to `ai_media_cache` so repeat prompts return free cache hits.
	entry := CacheEntry{
		ID:           uuid.NewString(),
		CacheKey:     cacheKey,
		OwnerUserID:  principal.UserID,
		OrgID:        principal.OrgID,
		Model:        out.Model,
		Provider:     out.Provider,
		Prompt:       prompt,
		AspectRatio:  aspect,
		MimeType:     out.MimeType,
		ImageDataURL: out.ImageDataURL,
		DurationMs:   out.DurationMs,
		CreatedAt:    now,
	}
	if saved, err := s.store.Put(ctx, principal, entry); err == nil {
		entry = saved
	}

	if publisher != nil {
		publisher.Publish(ctx, contracts.Event{
			Type:    EventImageGenerated,
			OrgID:   principal.OrgID,
			ActorID: principal.UserID,
			Payload: map[string]any{
				"cacheId":     entry.ID,
				"model":       entry.Model,
				"provider":    entry.Provider,
				"aspectRatio": entry.AspectRatio,
				"costUsd":     out.ActualUSD,
			},
		})
	}

	return GenerateResponse{
		ID:          entry.ID,
		CacheKey:    entry.CacheKey,
		ImageURL:    entry.ImageDataURL,
		MimeType:    entry.MimeType,
		Prompt:      entry.Prompt,
		Model:       entry.Model,
		Provider:    entry.Provider,
		AspectRatio: entry.AspectRatio,
		DurationMs:  entry.DurationMs,
		Cached:      false,
		CostUSD:     out.ActualUSD,
		CreatedAt:   entry.CreatedAt,
	}, nil
}

// ListHistory returns tenant-scoped cached AI media items.
func (s *Service) ListHistory(ctx context.Context, principal contracts.Principal, limit int) (HistoryResponse, error) {
	if !principal.IsAuthenticated() && !principal.IsPlatformAdmin() {
		return HistoryResponse{}, ErrUnauthorized
	}
	items, err := s.store.ListHistory(ctx, principal, limit)
	if err != nil {
		return HistoryResponse{}, err
	}
	if items == nil {
		items = []CacheEntry{}
	}
	return HistoryResponse{Items: items, Count: len(items)}, nil
}

func (s *Service) resolvePrompt(req GenerateRequest) (string, string, error) {
	if req.Species != nil || strings.EqualFold(strings.TrimSpace(req.Kind), "species") {
		if req.Species == nil {
			return "", "", fmt.Errorf("%w: species payload is required when kind=species", ErrInvalidInput)
		}
		p, _, aspect := BuildSpeciesImagePrompt(*req.Species)
		return p, aspect, nil
	}
	if req.Surface != nil || strings.EqualFold(strings.TrimSpace(req.Kind), "surface") {
		if req.Surface == nil {
			return "", "", fmt.Errorf("%w: surface payload is required when kind=surface", ErrInvalidInput)
		}
		p, _, aspect := BuildPlanetSurfaceImagePrompt(*req.Surface)
		return p, aspect, nil
	}
	p := strings.TrimSpace(req.Prompt)
	if p == "" {
		return "", "", fmt.Errorf("%w: prompt (or species/surface spec) is required", ErrInvalidInput)
	}
	return p, "1:1", nil
}

func (s *Service) selectProvider(ctx context.Context, secrets contracts.SecretProvider, model, fluxPref string) (provider string, apiKey string, estUSD float64) {
	if s.opts.Provider.SandboxMode {
		return ProviderSandboxMock, "", costSandboxMockUSD
	}
	if model == ModelImagen3 {
		if key := resolveVaultSecret(ctx, secrets, VaultKeyGemini); key != "" {
			return ProviderGeminiImagen3, key, costGeminiImagen3USD
		}
		return ProviderSandboxMock, "", costSandboxMockUSD
	}
	if fluxPref == ProviderPollinationsFree {
		if key := resolveVaultSecret(ctx, secrets, VaultKeyPollinations); key != "" {
			return ProviderPollinationsFree, key, costPollinationsUSD
		}
		if strings.TrimSpace(s.opts.Provider.PollinationsBase) != "" {
			return ProviderPollinationsFree, "", costPollinationsUSD
		}
		return ProviderSandboxMock, "", costSandboxMockUSD
	}
	if key := resolveVaultSecret(ctx, secrets, VaultKeyTogether); key != "" {
		return ProviderTogether, key, costTogetherFluxSchnellUSD
	}
	return ProviderSandboxMock, "", costSandboxMockUSD
}

func (s *Service) executeProvider(ctx context.Context, provider, apiKey, model, prompt, aspect, outputMime string) (providerOutput, error) {
	switch provider {
	case ProviderTogether:
		return invokeTogetherFlux(ctx, s.opts.Provider, apiKey, prompt, aspect)
	case ProviderGeminiImagen3:
		return invokeGeminiImagen3(ctx, s.opts.Provider, apiKey, prompt, aspect, outputMime)
	case ProviderPollinationsFree:
		return invokePollinations(ctx, s.opts.Provider, apiKey, prompt, aspect)
	default:
		return RenderSandboxSVG(model, aspect, prompt), nil
	}
}

func normalizeModel(raw string) string {
	if strings.EqualFold(strings.TrimSpace(raw), ModelImagen3) {
		return ModelImagen3
	}
	return ModelFluxSchnell
}

func computeCacheKey(subjectID, model, provider, aspectRatio, outputMime, prompt string) string {
	h := sha256.New()
	h.Write([]byte(strings.TrimSpace(subjectID)))
	h.Write([]byte("|"))
	h.Write([]byte(model))
	h.Write([]byte("|"))
	h.Write([]byte(provider))
	h.Write([]byte("|"))
	h.Write([]byte(aspectRatio))
	h.Write([]byte("|"))
	h.Write([]byte(outputMime))
	h.Write([]byte("|"))
	h.Write([]byte(strings.TrimSpace(prompt)))
	return "aimedia_" + hex.EncodeToString(h.Sum(nil))
}
