package ai_media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const (
	defaultTogetherEndpoint    = "https://api.together.xyz/v1/images/generations"
	defaultGeminiEndpointBase  = "https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict"
	defaultPollinationsBase    = "https://image.pollinations.ai/prompt/"
	defaultProviderTimeout     = 45 * time.Second
	maxProviderResponseBytes   = 20 << 20 // 20 MiB
	costTogetherFluxSchnellUSD = 0.003
	costGeminiImagen3USD       = 0.03
	costPollinationsUSD        = 0.001
	costSandboxMockUSD         = 0.0
)

// ProviderConfig customizes HTTP transport and endpoints (used for tests & sandbox mode).
type ProviderConfig struct {
	HTTPClient       *http.Client
	SandboxMode      bool
	TogetherEndpoint string
	GeminiEndpoint   string
	PollinationsBase string
}

type providerOutput struct {
	ImageDataURL string
	MimeType     string
	Provider     string
	Model        string
	DurationMs   int
	ActualUSD    float64
}

// resolveVaultSecret reads a provider secret strictly from contracts.SecretProvider
// checking both lowercase (`together_api_key`) and uppercase (`TOGETHER_API_KEY`) key variants.
func resolveVaultSecret(ctx context.Context, sp contracts.SecretProvider, keys ...string) string {
	if sp == nil {
		return ""
	}
	for _, k := range keys {
		if v := strings.TrimSpace(sp.GetSecret(ctx, k)); v != "" {
			return v
		}
		if up := strings.ToUpper(strings.TrimSpace(k)); up != k {
			if v := strings.TrimSpace(sp.GetSecret(ctx, up)); v != "" {
				return v
			}
		}
	}
	return ""
}

func isVaultSecretConfigured(ctx context.Context, sp contracts.SecretProvider, keys ...string) bool {
	if sp == nil {
		return false
	}
	for _, k := range keys {
		if sp.IsConfigured(k) || sp.IsConfigured(strings.ToUpper(k)) {
			return true
		}
	}
	return resolveVaultSecret(ctx, sp, keys...) != ""
}

func effectiveHTTPClient(cfg ProviderConfig) *http.Client {
	if cfg.HTTPClient != nil {
		return cfg.HTTPClient
	}
	return &http.Client{Timeout: defaultProviderTimeout}
}

func invokeTogetherFlux(ctx context.Context, cfg ProviderConfig, apiKey, prompt, aspectRatio string) (providerOutput, error) {
	dims := DimensionsForAspectRatio(aspectRatio)
	endpoint := strings.TrimSpace(cfg.TogetherEndpoint)
	if endpoint == "" {
		endpoint = defaultTogetherEndpoint
	}
	payload := map[string]any{
		"model":           "black-forest-labs/FLUX.1-schnell",
		"prompt":          strings.TrimSpace(prompt),
		"width":           dims.Width,
		"height":          dims.Height,
		"steps":           4,
		"n":               1,
		"response_format": "b64_json",
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return providerOutput{}, err
	}

	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return providerOutput{}, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := effectiveHTTPClient(cfg).Do(req)
	if err != nil {
		return providerOutput{}, fmt.Errorf("%w: together network error: %v", ErrProviderFailed, err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProviderResponseBytes))
	if err != nil {
		return providerOutput{}, fmt.Errorf("%w: read together response: %v", ErrProviderFailed, err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		detail := extractUpstreamError(raw, resp.Status)
		return providerOutput{}, fmt.Errorf("%w: together HTTP %d: %s", ErrProviderFailed, resp.StatusCode, scrubSecret(detail, apiKey))
	}

	var parsed struct {
		Data []struct {
			B64JSON string `json:"b64_json"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Data) == 0 || strings.TrimSpace(parsed.Data[0].B64JSON) == "" {
		return providerOutput{}, fmt.Errorf("%w: together returned no image payload", ErrProviderFailed)
	}

	return providerOutput{
		ImageDataURL: "data:image/jpeg;base64," + parsed.Data[0].B64JSON,
		MimeType:     "image/jpeg",
		Provider:     ProviderTogether,
		Model:        ModelFluxSchnell,
		DurationMs:   int(time.Since(start).Milliseconds()),
		ActualUSD:    costTogetherFluxSchnellUSD,
	}, nil
}

func invokeGeminiImagen3(ctx context.Context, cfg ProviderConfig, apiKey, prompt, aspectRatio, outputMime string) (providerOutput, error) {
	if outputMime != "image/png" {
		outputMime = "image/jpeg"
	}
	base := strings.TrimSpace(cfg.GeminiEndpoint)
	if base == "" {
		base = defaultGeminiEndpointBase
	}
	sep := "?"
	if strings.Contains(base, "?") {
		sep = "&"
	}
	endpoint := base + sep + "key=" + url.QueryEscape(apiKey)

	payload := map[string]any{
		"instances": []map[string]string{{"prompt": strings.TrimSpace(prompt)}},
		"parameters": map[string]any{
			"sampleCount":      1,
			"aspectRatio":      aspectRatio,
			"outputMimeType":   outputMime,
			"personGeneration": "ALLOW_ADULT",
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return providerOutput{}, err
	}

	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return providerOutput{}, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := effectiveHTTPClient(cfg).Do(req)
	if err != nil {
		return providerOutput{}, fmt.Errorf("%w: gemini network error: %v", ErrProviderFailed, scrubSecret(err.Error(), apiKey))
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProviderResponseBytes))
	if err != nil {
		return providerOutput{}, fmt.Errorf("%w: read gemini response: %v", ErrProviderFailed, err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		detail := extractUpstreamError(raw, resp.Status)
		return providerOutput{}, fmt.Errorf("%w: gemini imagen HTTP %d: %s", ErrProviderFailed, resp.StatusCode, scrubSecret(detail, apiKey))
	}

	var parsed struct {
		Predictions []struct {
			BytesBase64Encoded string `json:"bytesBase64Encoded"`
			MimeType           string `json:"mimeType"`
		} `json:"predictions"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Predictions) == 0 || strings.TrimSpace(parsed.Predictions[0].BytesBase64Encoded) == "" {
		return providerOutput{}, fmt.Errorf("%w: gemini imagen returned no image payload", ErrProviderFailed)
	}
	mime := strings.TrimSpace(parsed.Predictions[0].MimeType)
	if mime == "" {
		mime = outputMime
	}

	return providerOutput{
		ImageDataURL: fmt.Sprintf("data:%s;base64,%s", mime, parsed.Predictions[0].BytesBase64Encoded),
		MimeType:     mime,
		Provider:     ProviderGeminiImagen3,
		Model:        ModelImagen3,
		DurationMs:   int(time.Since(start).Milliseconds()),
		ActualUSD:    costGeminiImagen3USD,
	}, nil
}

func invokePollinations(ctx context.Context, cfg ProviderConfig, optionalKey, prompt, aspectRatio string) (providerOutput, error) {
	dims := DimensionsForAspectRatio(aspectRatio)
	base := strings.TrimSpace(cfg.PollinationsBase)
	if base == "" {
		base = defaultPollinationsBase
	}
	sum := sha256.Sum256([]byte(prompt + "|" + aspectRatio))
	seed := int(sum[0])<<16 | int(sum[1])<<8 | int(sum[2])
	target := fmt.Sprintf("%s%s?model=flux&width=%d&height=%d&seed=%d&nologo=true",
		base, url.PathEscape(strings.TrimSpace(prompt)), dims.Width, dims.Height, seed%999999)
	if optionalKey != "" {
		target += "&key=" + url.QueryEscape(optionalKey)
	}

	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return providerOutput{}, err
	}
	resp, err := effectiveHTTPClient(cfg).Do(req)
	if err != nil {
		return providerOutput{}, fmt.Errorf("%w: pollinations network error: %v", ErrProviderFailed, scrubSecret(err.Error(), optionalKey))
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProviderResponseBytes))
	if err != nil {
		return providerOutput{}, fmt.Errorf("%w: read pollinations response: %v", ErrProviderFailed, err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		detail := extractUpstreamError(raw, resp.Status)
		return providerOutput{}, fmt.Errorf("%w: pollinations HTTP %d: %s", ErrProviderFailed, resp.StatusCode, scrubSecret(detail, optionalKey))
	}
	mime := strings.TrimSpace(resp.Header.Get("Content-Type"))
	if mime == "" {
		mime = "image/jpeg"
	}
	if idx := strings.IndexByte(mime, ';'); idx > 0 {
		mime = strings.TrimSpace(mime[:idx])
	}
	encoded := base64.StdEncoding.EncodeToString(raw)
	return providerOutput{
		ImageDataURL: fmt.Sprintf("data:%s;base64,%s", mime, encoded),
		MimeType:     mime,
		Provider:     ProviderPollinationsFree,
		Model:        ModelFluxSchnell,
		DurationMs:   int(time.Since(start).Milliseconds()),
		ActualUSD:    costPollinationsUSD,
	}, nil
}

// RenderSandboxSVG generates a deterministic cosmic SVG preview as a base64 data URL
// so local development and unconfigured vault environments work offline with zero cost.
func RenderSandboxSVG(model, aspectRatio, prompt string) providerOutput {
	dims := DimensionsForAspectRatio(aspectRatio)
	hash := sha256.Sum256([]byte(model + "|" + aspectRatio + "|" + strings.TrimSpace(prompt)))
	hexHash := hex.EncodeToString(hash[:8])

	// Deterministic cosmic palette derived from prompt hash
	c1 := fmt.Sprintf("#%02x%02x%02x", 18+(hash[0]%48), 24+(hash[1]%54), 58+(hash[2]%84))
	c2 := fmt.Sprintf("#%02x%02x%02x", 64+(hash[3]%110), 40+(hash[4]%90), 110+(hash[5]%120))
	accent := fmt.Sprintf("#%02x%02x%02x", 150+(hash[6]%95), 140+(hash[7]%105), 180+(hash[8]%75))

	cx := dims.Width / 2
	cy := dims.Height / 2
	radius := dims.Height / 4
	if dims.Width < dims.Height {
		radius = dims.Width / 4
	}
	snippet := strings.TrimSpace(prompt)
	if len(snippet) > 96 {
		snippet = snippet[:93] + "..."
	}
	safeSnippet := html.EscapeString(snippet)
	safeModel := html.EscapeString(model)

	svg := fmt.Sprintf(
		`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">`+
			`<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%%" stop-color="%s"/><stop offset="100%%" stop-color="%s"/></linearGradient>`+
			`<radialGradient id="orb" cx="38%%" cy="35%%" r="65%%"><stop offset="0%%" stop-color="%s"/><stop offset="100%%" stop-color="%s"/></radialGradient></defs>`+
			`<rect width="100%%" height="100%%" fill="url(#bg)"/>`+
			`<circle cx="%d" cy="%d" r="%d" fill="url(#orb)" opacity="0.92"/>`+
			`<ellipse cx="%d" cy="%d" rx="%d" ry="%d" fill="none" stroke="%s" stroke-width="3" opacity="0.55" transform="rotate(-14 %d %d)"/>`+
			`<text x="36" y="%d" fill="#e2e8f0" font-family="ui-monospace,SFMono-Regular,monospace" font-size="18">ZOOK ASTRO SANDBOX PREVIEW [%s · %s · #%s]</text>`+
			`<text x="36" y="%d" fill="#cbd5e1" font-family="ui-sans-serif,system-ui,sans-serif" font-size="15">%s</text>`+
			`</svg>`,
		dims.Width, dims.Height, dims.Width, dims.Height,
		c1, c2, accent, c1,
		cx, cy, radius,
		cx, cy, int(float64(radius)*1.55), int(float64(radius)*0.36), accent, cx, cy,
		dims.Height-64, safeModel, html.EscapeString(aspectRatio), hexHash,
		dims.Height-34, safeSnippet,
	)

	encoded := base64.StdEncoding.EncodeToString([]byte(svg))
	return providerOutput{
		ImageDataURL: "data:image/svg+xml;base64," + encoded,
		MimeType:     "image/svg+xml",
		Provider:     ProviderSandboxMock,
		Model:        model,
		DurationMs:   1,
		ActualUSD:    costSandboxMockUSD,
	}
}

func extractUpstreamError(raw []byte, fallback string) string {
	var body struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &body); err == nil {
		if strings.TrimSpace(body.Error.Message) != "" {
			return strings.TrimSpace(body.Error.Message)
		}
		if strings.TrimSpace(body.Message) != "" {
			return strings.TrimSpace(body.Message)
		}
	}
	return fallback
}

func scrubSecret(msg, secret string) string {
	if secret == "" {
		return msg
	}
	return strings.ReplaceAll(msg, secret, "[REDACTED]")
}
