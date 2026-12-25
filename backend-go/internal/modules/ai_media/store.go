package ai_media

import (
	"context"
	"errors"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

var (
	// ErrUnauthorized indicates an unauthenticated request to a protected endpoint.
	ErrUnauthorized = errors.New("ai_media: authentication required")
	// ErrInvalidInput indicates malformed request payload or missing prompt.
	ErrInvalidInput = errors.New("ai_media: invalid input")
	// ErrClientKeysForbidden indicates the caller attempted to supply provider API keys from the client.
	ErrClientKeysForbidden = errors.New("ai_media: client-supplied API keys are strictly forbidden; configure provider secrets in the server vault")
	// ErrQuotaExceeded indicates the caller exhausted their unit quota or USD budget cap.
	ErrQuotaExceeded = errors.New("ai_media: quota or USD budget exceeded")
	// ErrProviderFailed indicates an upstream AI provider returned an error.
	ErrProviderFailed = errors.New("ai_media: image provider failure")
)

// Store defines tenant-isolated persistence for `ai_media_cache`.
type Store interface {
	GetByCacheKey(ctx context.Context, principal contracts.Principal, cacheKey string) (CacheEntry, bool, error)
	Put(ctx context.Context, principal contracts.Principal, entry CacheEntry) (CacheEntry, error)
	ListHistory(ctx context.Context, principal contracts.Principal, limit int) ([]CacheEntry, error)
}
