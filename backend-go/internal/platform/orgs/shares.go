package orgs

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

// CreateGuestShare mints a signed read-only share token and persists its SHA-256 hash.
func (s *Service) CreateGuestShare(
	ctx context.Context,
	actorUserID, actorPlatformRole, orgID, resourceType, resourceID, label string,
	ttl time.Duration,
) (CreatedGuestShare, error) {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	if !isAdmin {
		mem, ok, err := s.store.GetMember(ctx, orgID, actorUserID)
		if err != nil || !ok || !HasOrgRole(mem.Role, RoleOwner, RoleOfficer, RolePlayer) {
			return CreatedGuestShare{}, ErrForbidden
		}
	}
	rt := strings.TrimSpace(resourceType)
	rid := strings.TrimSpace(resourceID)
	if rt == "" || rid == "" {
		return CreatedGuestShare{}, fmt.Errorf("%w: resource_type and resource_id are required", ErrInvalidInput)
	}
	if ttl <= 0 {
		ttl = defaultShareTTL
	}
	now := s.now()
	shareID := uuid.NewString()
	expiresAt := now.Add(ttl)

	token, err := s.signShareToken(ShareClaims{
		ShareID:      shareID,
		OrgID:        orgID,
		ResourceType: rt,
		ResourceID:   rid,
		ExpiresAt:    expiresAt,
	})
	if err != nil {
		return CreatedGuestShare{}, err
	}
	sum := sha256.Sum256([]byte(token))
	tokenHash := hex.EncodeToString(sum[:])

	share, err := s.store.CreateGuestShare(ctx, actorUserID, GuestShare{
		ID:              shareID,
		OrgID:           orgID,
		CreatedByUserID: actorUserID,
		TokenHash:       tokenHash,
		ResourceType:    rt,
		ResourceID:      rid,
		Label:           strings.TrimSpace(label),
		ExpiresAt:       expiresAt,
		CreatedAt:       now,
	}, isAdmin)
	if err != nil {
		return CreatedGuestShare{}, err
	}
	return CreatedGuestShare{Share: share, Token: token}, nil
}

// ResolveGuestShare verifies HMAC signature, expiry, AND live non-revoked DB state.
func (s *Service) ResolveGuestShare(ctx context.Context, rawToken string) (GuestShare, error) {
	claims, err := s.verifyShareToken(rawToken)
	if err != nil {
		return GuestShare{}, ErrInvalidShare
	}
	sum := sha256.Sum256([]byte(strings.TrimSpace(rawToken)))
	hash := hex.EncodeToString(sum[:])

	share, ok, err := s.store.GetGuestShareByTokenHash(ctx, hash)
	if err != nil || !ok {
		return GuestShare{}, ErrInvalidShare
	}
	if share.ID != claims.ShareID || share.RevokedAt != nil || !share.ExpiresAt.After(s.now()) {
		return GuestShare{}, ErrInvalidShare
	}
	return share, nil
}

// RevokeGuestShare immediately revokes a guest share link (owner/officer/creator/admin).
func (s *Service) RevokeGuestShare(ctx context.Context, actorUserID, actorPlatformRole, shareID string) error {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	share, ok, err := s.store.GetGuestShareByID(ctx, actorUserID, shareID, isAdmin)
	if err != nil || !ok {
		return ErrNotFound
	}
	if !isAdmin && share.CreatedByUserID != actorUserID {
		mem, ok, err := s.store.GetMember(ctx, share.OrgID, actorUserID)
		if err != nil || !ok || !CanManageOrgMembers(mem.Role) {
			return ErrForbidden
		}
	}
	return s.store.RevokeGuestShare(ctx, actorUserID, shareID, s.now(), isAdmin)
}

func (s *Service) signShareToken(claims ShareClaims) (string, error) {
	raw, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte("share:" + payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return payload + "." + sig, nil
}

func (s *Service) verifyShareToken(rawToken string) (ShareClaims, error) {
	parts := strings.Split(strings.TrimSpace(rawToken), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return ShareClaims{}, ErrInvalidShare
	}
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte("share:" + parts[0]))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(parts[1]), []byte(expected)) != 1 {
		return ShareClaims{}, ErrInvalidShare
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return ShareClaims{}, ErrInvalidShare
	}
	var claims ShareClaims
	if err := json.Unmarshal(raw, &claims); err != nil {
		return ShareClaims{}, ErrInvalidShare
	}
	if !claims.ExpiresAt.After(s.now()) {
		return ShareClaims{}, ErrInvalidShare
	}
	return claims, nil
}
