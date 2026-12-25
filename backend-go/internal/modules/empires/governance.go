package empires

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

const defaultAllianceInviteSecret = "zook-astro-alliance-invite-dev-secret"

// AllianceInvitePayload is embedded in signed multiplayer alliance invite tokens
// (inspired by Last War alliance governance invite verification).
type AllianceInvitePayload struct {
	AllianceID      string `json:"allianceId"`
	GalaxyID        string `json:"galaxyId"`
	AllianceTag     string `json:"allianceTag"`
	IssuerEmpireID  string `json:"issuerEmpireId"`
	IssuerUserID    string `json:"issuerUserId"`
	AssignedRank    string `json:"assignedRank"`
	ExpiresAtUnixMs int64  `json:"exp"`
}

// RankWeight returns the numeric governance tier for an alliance rank.
func RankWeight(rank string) int {
	switch strings.ToLower(strings.TrimSpace(rank)) {
	case RankLeader:
		return 3
	case RankOfficer:
		return 2
	case RankMember:
		return 1
	default:
		return 0
	}
}

// NormalizeRank canonicalizes and validates an alliance governance rank.
func NormalizeRank(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case RankLeader:
		return RankLeader, true
	case RankOfficer:
		return RankOfficer, true
	case RankMember:
		return RankMember, true
	default:
		return "", false
	}
}

// NormalizeAllianceTag validates and uppercases a 2-8 char alphanumeric alliance tag.
func NormalizeAllianceTag(raw string) (string, error) {
	tag := strings.ToUpper(strings.TrimSpace(raw))
	if len(tag) < 2 || len(tag) > 8 {
		return "", fmt.Errorf("%w: alliance tag must be 2 to 8 characters", ErrBadRequest)
	}
	for _, r := range tag {
		isAlpha := r >= 'A' && r <= 'Z'
		isNum := r >= '0' && r <= '9'
		if !isAlpha && !isNum && r != '-' && r != '_' {
			return "", fmt.Errorf("%w: alliance tag contains invalid character %q", ErrBadRequest, r)
		}
	}
	return tag, nil
}

// CanManageAllianceInvites returns true when actorRank is leader or officer.
func CanManageAllianceInvites(actorRank string) bool {
	return RankWeight(actorRank) >= RankWeight(RankOfficer)
}

// ValidateRankChange enforces Last War-style hierarchical rank governance:
//   - Only leaders can promote to officer, demote officers, or transfer leadership.
//   - Officers cannot modify leaders or peers of equal/higher rank.
//   - An alliance must always retain a leader (leader cannot demote self without transfer).
func ValidateRankChange(actorRank, targetCurrentRank, desiredRank string, isSelf bool) error {
	normDesired, ok := NormalizeRank(desiredRank)
	if !ok {
		return fmt.Errorf("%w: invalid alliance rank %q", ErrBadRequest, desiredRank)
	}
	actorW := RankWeight(actorRank)
	targetW := RankWeight(targetCurrentRank)
	desiredW := RankWeight(normDesired)

	if actorW < RankWeight(RankOfficer) {
		return fmt.Errorf("%w: member rank cannot change alliance ranks", ErrForbidden)
	}
	if isSelf && actorRank == RankLeader && normDesired != RankLeader {
		return fmt.Errorf("%w: leader cannot demote self; transfer leadership to another member first", ErrConflict)
	}
	if actorRank != RankLeader {
		if targetW >= actorW || desiredW >= actorW {
			return fmt.Errorf("%w: only alliance leader may assign or modify officer/leader ranks", ErrForbidden)
		}
	}
	return nil
}

// CanKickMember enforces alliance kick permissions (cannot kick equal/higher rank or leader).
func CanKickMember(actorRank, targetRank string, isSelf bool) error {
	if isSelf {
		if targetRank == RankLeader {
			return fmt.Errorf("%w: leader must transfer leadership or disband the alliance before leaving", ErrConflict)
		}
		return nil
	}
	if RankWeight(actorRank) <= RankWeight(targetRank) {
		return fmt.Errorf("%w: insufficient alliance rank to remove target empire", ErrForbidden)
	}
	return nil
}

// SignAllianceInvite produces an HMAC-SHA256 signed invite token with expiry.
func SignAllianceInvite(payload AllianceInvitePayload, secret string, now time.Time, ttl time.Duration) (string, time.Time, error) {
	if strings.TrimSpace(payload.AllianceID) == "" || strings.TrimSpace(payload.GalaxyID) == "" {
		return "", time.Time{}, fmt.Errorf("%w: allianceId and galaxyId are required", ErrBadRequest)
	}
	if payload.AssignedRank == "" {
		payload.AssignedRank = RankMember
	}
	normRank, ok := NormalizeRank(payload.AssignedRank)
	if !ok || normRank == RankLeader {
		return "", time.Time{}, fmt.Errorf("%w: invite rank must be member or officer", ErrBadRequest)
	}
	payload.AssignedRank = normRank

	if ttl <= 0 {
		ttl = 7 * 24 * time.Hour
	}
	exp := now.UTC().Add(ttl)
	payload.ExpiresAtUnixMs = exp.UnixMilli()

	raw, err := json.Marshal(payload)
	if err != nil {
		return "", time.Time{}, err
	}
	encoded := base64.RawURLEncoding.EncodeToString(raw)
	sig := computeInviteHMAC(effectiveInviteSecret(secret), encoded)
	return encoded + "." + sig, exp, nil
}

// VerifyAllianceInvite validates token signature and expiration using constant-time compare.
func VerifyAllianceInvite(token, secret string, now time.Time) (AllianceInvitePayload, error) {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return AllianceInvitePayload{}, fmt.Errorf("%w: malformed alliance invite token", ErrBadRequest)
	}
	expected := computeInviteHMAC(effectiveInviteSecret(secret), parts[0])
	if len(parts[1]) != len(expected) || subtle.ConstantTimeCompare([]byte(parts[1]), []byte(expected)) != 1 {
		return AllianceInvitePayload{}, fmt.Errorf("%w: invalid alliance invite signature", ErrForbidden)
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return AllianceInvitePayload{}, fmt.Errorf("%w: unreadable alliance invite payload", ErrBadRequest)
	}
	var payload AllianceInvitePayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return AllianceInvitePayload{}, fmt.Errorf("%w: invalid alliance invite payload", ErrBadRequest)
	}
	if now.UTC().UnixMilli() > payload.ExpiresAtUnixMs {
		return AllianceInvitePayload{}, fmt.Errorf("%w: alliance invite token has expired", ErrForbidden)
	}
	return payload, nil
}

func effectiveInviteSecret(secret string) string {
	if s := strings.TrimSpace(secret); s != "" {
		return s
	}
	return defaultAllianceInviteSecret
}

func computeInviteHMAC(secret, payloadB64 string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payloadB64))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// CanonicalEmpirePair returns (min, max) so bilateral diplomacy treaties map to a single row.
func CanonicalEmpirePair(a, b string) (string, string, error) {
	a = strings.TrimSpace(a)
	b = strings.TrimSpace(b)
	if a == "" || b == "" {
		return "", "", fmt.Errorf("%w: both empire IDs are required", ErrBadRequest)
	}
	if a == b {
		return "", "", fmt.Errorf("%w: an empire cannot sign a treaty with itself", ErrBadRequest)
	}
	if a < b {
		return a, b, nil
	}
	return b, a, nil
}

// NormalizeDiplomacyStatus validates a diplomacy treaty status.
func NormalizeDiplomacyStatus(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case DiplomacyNeutral:
		return DiplomacyNeutral, true
	case DiplomacyNAP:
		return DiplomacyNAP, true
	case DiplomacyDefensivePact:
		return DiplomacyDefensivePact, true
	case DiplomacyFederation:
		return DiplomacyFederation, true
	case DiplomacyWar:
		return DiplomacyWar, true
	case DiplomacyRival:
		return DiplomacyRival, true
	default:
		return "", false
	}
}

// RequiresMutualConsent returns true for cooperative bilateral treaties that
// transition to active only when accepted by the counterparty.
func RequiresMutualConsent(status string) bool {
	switch status {
	case DiplomacyNAP, DiplomacyDefensivePact, DiplomacyFederation:
		return true
	default:
		return false
	}
}
