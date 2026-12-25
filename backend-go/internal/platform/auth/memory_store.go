package auth

import (
	"context"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is an offline, thread-safe in-memory twin of PGStore.
type MemoryStore struct {
	mu            sync.RWMutex
	usersByID     map[string]User
	usersByEmail  map[string]string
	verifications map[string]VerificationToken // keyed by tokenHash
	resets        map[string]VerificationToken // keyed by tokenHash
	mfaChallenges map[string]MFAChallenge      // keyed by ID
	recoveryCodes map[string][]RecoveryCode    // keyed by userID
	oauthByKey    map[string]OAuthIdentity     // provider + ":" + providerUserID
}

// NewMemoryStore constructs an empty in-memory auth store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		usersByID:     make(map[string]User),
		usersByEmail:  make(map[string]string),
		verifications: make(map[string]VerificationToken),
		resets:        make(map[string]VerificationToken),
		mfaChallenges: make(map[string]MFAChallenge),
		recoveryCodes: make(map[string][]RecoveryCode),
		oauthByKey:    make(map[string]OAuthIdentity),
	}
}

func (m *MemoryStore) CreateUser(_ context.Context, u User) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	email := NormalizeEmail(u.Email)
	if _, exists := m.usersByEmail[email]; exists {
		return User{}, ErrEmailExists
	}
	if u.ID == "" {
		u.ID = uuid.NewString()
	}
	u.Email = email
	if u.PlatformRole == "" {
		u.PlatformRole = PlatformRoleUser
	}
	if u.Status == "" {
		u.Status = AccountStatusActive
	}
	if u.MFAMethod == "" {
		u.MFAMethod = MFAMethodEmailOTP
	}
	if u.SessionVersion < 1 {
		u.SessionVersion = 1
	}
	now := time.Now().UTC()
	if u.CreatedAt.IsZero() {
		u.CreatedAt = now
	}
	u.UpdatedAt = now

	m.usersByID[u.ID] = cloneUser(u)
	m.usersByEmail[email] = u.ID
	return cloneUser(u), nil
}

func (m *MemoryStore) GetUserByID(_ context.Context, id string) (User, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	u, ok := m.usersByID[id]
	if !ok {
		return User{}, false, nil
	}
	return cloneUser(u), true, nil
}

func (m *MemoryStore) GetUserByEmail(_ context.Context, email string) (User, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	id, ok := m.usersByEmail[NormalizeEmail(email)]
	if !ok {
		return User{}, false, nil
	}
	u, ok := m.usersByID[id]
	if !ok {
		return User{}, false, nil
	}
	return cloneUser(u), true, nil
}

func (m *MemoryStore) UpdateUser(_ context.Context, u User) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	existing, ok := m.usersByID[u.ID]
	if !ok {
		return User{}, ErrNotFound
	}
	oldEmail := NormalizeEmail(existing.Email)
	newEmail := NormalizeEmail(u.Email)
	if newEmail != oldEmail {
		if otherID, taken := m.usersByEmail[newEmail]; taken && otherID != u.ID {
			return User{}, ErrEmailExists
		}
		delete(m.usersByEmail, oldEmail)
		m.usersByEmail[newEmail] = u.ID
	}
	u.Email = newEmail
	u.UpdatedAt = time.Now().UTC()
	m.usersByID[u.ID] = cloneUser(u)
	return cloneUser(u), nil
}

func (m *MemoryStore) IncrementSessionVersion(_ context.Context, userID string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.usersByID[userID]
	if !ok {
		return 0, ErrNotFound
	}
	if u.SessionVersion < 1 {
		u.SessionVersion = 1
	}
	u.SessionVersion++
	u.UpdatedAt = time.Now().UTC()
	m.usersByID[userID] = u
	return u.SessionVersion, nil
}

func (m *MemoryStore) RecordFailedLogin(_ context.Context, userID string, attempts int, lockedUntil *time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.usersByID[userID]
	if !ok {
		return ErrNotFound
	}
	u.FailedAttempts = attempts
	if lockedUntil != nil {
		t := *lockedUntil
		u.LockedUntil = &t
	} else {
		u.LockedUntil = nil
	}
	u.UpdatedAt = time.Now().UTC()
	m.usersByID[userID] = u
	return nil
}

func (m *MemoryStore) ResetFailedLogin(_ context.Context, userID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.usersByID[userID]
	if !ok {
		return ErrNotFound
	}
	u.FailedAttempts = 0
	u.LockedUntil = nil
	u.UpdatedAt = time.Now().UTC()
	m.usersByID[userID] = u
	return nil
}

func (m *MemoryStore) CreateEmailVerification(_ context.Context, tok VerificationToken) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if tok.ID == "" {
		tok.ID = uuid.NewString()
	}
	m.verifications[tok.TokenHash] = tok
	return nil
}

func (m *MemoryStore) ConsumeEmailVerification(_ context.Context, tokenHash string, now time.Time) (VerificationToken, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	tok, ok := m.verifications[tokenHash]
	if !ok || tok.ConsumedAt != nil || !tok.ExpiresAt.After(now) {
		return VerificationToken{}, false, nil
	}
	t := now
	tok.ConsumedAt = &t
	m.verifications[tokenHash] = tok
	return tok, true, nil
}

func (m *MemoryStore) CreatePasswordReset(_ context.Context, tok VerificationToken) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if tok.ID == "" {
		tok.ID = uuid.NewString()
	}
	m.resets[tok.TokenHash] = tok
	return nil
}

func (m *MemoryStore) ConsumePasswordReset(_ context.Context, tokenHash string, now time.Time) (VerificationToken, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	tok, ok := m.resets[tokenHash]
	if !ok || tok.ConsumedAt != nil || !tok.ExpiresAt.After(now) {
		return VerificationToken{}, false, nil
	}
	t := now
	tok.ConsumedAt = &t
	m.resets[tokenHash] = tok
	return tok, true, nil
}

func (m *MemoryStore) CreateMFAChallenge(_ context.Context, ch MFAChallenge) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if ch.ID == "" {
		ch.ID = uuid.NewString()
	}
	m.mfaChallenges[ch.ID] = ch
	return nil
}

func (m *MemoryStore) GetLatestActiveMFAChallenge(_ context.Context, userID string, now time.Time) (MFAChallenge, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var best MFAChallenge
	found := false
	for _, ch := range m.mfaChallenges {
		if ch.UserID != userID || ch.ConsumedAt != nil || !ch.ExpiresAt.After(now) {
			continue
		}
		if !found || ch.CreatedAt.After(best.CreatedAt) {
			best = ch
			found = true
		}
	}
	return best, found, nil
}

func (m *MemoryStore) IncrementMFAChallengeAttempts(_ context.Context, challengeID string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	ch, ok := m.mfaChallenges[challengeID]
	if !ok {
		return 0, ErrNotFound
	}
	ch.Attempts++
	m.mfaChallenges[challengeID] = ch
	return ch.Attempts, nil
}

func (m *MemoryStore) ConsumeMFAChallenge(_ context.Context, challengeID string, now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	ch, ok := m.mfaChallenges[challengeID]
	if !ok {
		return ErrNotFound
	}
	t := now
	ch.ConsumedAt = &t
	m.mfaChallenges[challengeID] = ch
	return nil
}

func (m *MemoryStore) ReplaceRecoveryCodes(_ context.Context, userID string, codes []RecoveryCode) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	cp := make([]RecoveryCode, len(codes))
	copy(cp, codes)
	m.recoveryCodes[userID] = cp
	return nil
}

func (m *MemoryStore) ConsumeRecoveryCode(_ context.Context, userID, codeHash string, now time.Time) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := m.recoveryCodes[userID]
	for i := range list {
		if list[i].CodeHash == codeHash && list[i].UsedAt == nil {
			t := now
			list[i].UsedAt = &t
			m.recoveryCodes[userID] = list
			return true, nil
		}
	}
	return false, nil
}

func (m *MemoryStore) UpsertOAuthIdentity(_ context.Context, id OAuthIdentity) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if id.ID == "" {
		id.ID = uuid.NewString()
	}
	now := time.Now().UTC()
	if id.CreatedAt.IsZero() {
		id.CreatedAt = now
	}
	id.UpdatedAt = now
	key := id.Provider + ":" + id.ProviderUserID
	m.oauthByKey[key] = id
	return nil
}

func (m *MemoryStore) GetOAuthIdentity(_ context.Context, provider, providerUserID string) (OAuthIdentity, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	id, ok := m.oauthByKey[provider+":"+providerUserID]
	return id, ok, nil
}
