package auth

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// RegisterRoutes wires all Zook Astro authentication endpoints onto a stdlib ServeMux.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/auth/signup", s.handleSignup)
	mux.HandleFunc("POST /api/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/auth/logout", s.handleLogout)
	mux.HandleFunc("POST /api/auth/logout-all", s.handleLogoutAll)
	mux.HandleFunc("GET /api/auth/me", s.handleMe)
	mux.HandleFunc("GET /api/auth/providers", s.handleProviders)

	mux.HandleFunc("POST /api/auth/verify-email/request", s.handleVerifyEmailRequest)
	mux.HandleFunc("POST /api/auth/verify-email/confirm", s.handleVerifyEmailConfirm)

	mux.HandleFunc("POST /api/auth/password-reset/request", s.handlePasswordResetRequest)
	mux.HandleFunc("POST /api/auth/password-reset/confirm", s.handlePasswordResetConfirm)

	mux.HandleFunc("POST /api/auth/mfa/setup", s.handleMFASetup)
	mux.HandleFunc("POST /api/auth/mfa/enable", s.handleMFAEnable)
	mux.HandleFunc("POST /api/auth/mfa/verify", s.handleMFAVerify)
	mux.HandleFunc("POST /api/auth/mfa/disable", s.handleMFADisable)

	mux.HandleFunc("GET /api/auth/google/start", s.handleGoogleStart)
	mux.HandleFunc("GET /api/auth/google/callback", s.handleGoogleCallback)
	mux.HandleFunc("POST /api/auth/google/firebase", s.handleGoogleFirebase)
	mux.HandleFunc("POST /api/auth/google/dev-login", s.handleGoogleDevLogin)

	mux.HandleFunc("POST /api/auth/demo-session", s.handleDemoSession)
}

func (s *Service) handleProviders(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.AuthProviders())
}

func (s *Service) handleSignup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email       string `json:"email"`
		Password    string `json:"password"`
		DisplayName string `json:"displayName"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	res, err := s.Signup(r.Context(), body.Email, body.Password, body.DisplayName)
	if err != nil {
		if errors.Is(err, ErrEmailExists) {
			writeErr(w, http.StatusConflict, "email_exists", err.Error())
			return
		}
		writeErr(w, http.StatusBadRequest, "signup_failed", err.Error())
		return
	}
	s.SetSessionCookie(w, r, res.SessionToken)
	writeJSON(w, http.StatusCreated, res)
}

func (s *Service) handleLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	res, err := s.Login(r.Context(), body.Email, body.Password)
	if err != nil {
		switch {
		case errors.Is(err, ErrAccountLocked):
			writeErr(w, http.StatusTooManyRequests, "account_locked", err.Error())
		case errors.Is(err, ErrAccountSuspended):
			writeErr(w, http.StatusForbidden, "account_suspended", err.Error())
		default:
			writeErr(w, http.StatusUnauthorized, "invalid_credentials", ErrInvalidCredentials.Error())
		}
		return
	}
	if res.SessionToken != "" {
		s.SetSessionCookie(w, r, res.SessionToken)
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Service) handleLogout(w http.ResponseWriter, r *http.Request) {
	s.ClearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handleLogoutAll(w http.ResponseWriter, r *http.Request) {
	u, _, err := s.AuthenticateRequest(r.Context(), r)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
		return
	}
	sv, err := s.LogoutAll(r.Context(), u.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "logout_all_failed", "unable to revoke sessions")
		return
	}
	s.ClearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sessionVersion": sv})
}

func (s *Service) handleMe(w http.ResponseWriter, r *http.Request) {
	u, claims, err := s.AuthenticateRequest(r.Context(), r)
	if err != nil {
		if errors.Is(err, ErrAccountSuspended) {
			writeErr(w, http.StatusForbidden, "account_suspended", err.Error())
			return
		}
		writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":   u,
		"claims": claims,
	})
}

func (s *Service) handleVerifyEmailRequest(w http.ResponseWriter, r *http.Request) {
	u, _, err := s.AuthenticateRequest(r.Context(), r)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
		return
	}
	if _, err := s.RequestEmailVerification(r.Context(), u.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "verify_request_failed", "unable to issue verification email")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handleVerifyEmailConfirm(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token string `json:"token"`
	}
	if err := decodeJSON(r, &body); err != nil || strings.TrimSpace(body.Token) == "" {
		writeErr(w, http.StatusBadRequest, "invalid_token", "verification token is required")
		return
	}
	if err := s.ConfirmEmailVerification(r.Context(), body.Token); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_token", ErrInvalidToken.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handlePasswordResetRequest(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email string `json:"email"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	_ = s.RequestPasswordReset(r.Context(), body.Email)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handlePasswordResetConfirm(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token       string `json:"token"`
		NewPassword string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	if err := s.ConfirmPasswordReset(r.Context(), body.Token, body.NewPassword); err != nil {
		writeErr(w, http.StatusBadRequest, "reset_failed", err.Error())
		return
	}
	s.ClearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handleMFASetup(w http.ResponseWriter, r *http.Request) {
	u, _, err := s.AuthenticateRequest(r.Context(), r)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
		return
	}
	masked, err := s.SetupEmailMFA(r.Context(), u.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "mfa_setup_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "maskedEmail": masked, "method": MFAMethodEmailOTP})
}

func (s *Service) handleMFAEnable(w http.ResponseWriter, r *http.Request) {
	u, _, err := s.AuthenticateRequest(r.Context(), r)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	codes, err := s.EnableEmailMFA(r.Context(), u.ID, body.Code)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mfa_enable_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "recoveryCodes": codes})
}

func (s *Service) handleMFAVerify(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ChallengeToken string `json:"challengeToken"`
		Code           string `json:"code"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	res, err := s.VerifyMFA(r.Context(), body.ChallengeToken, body.Code)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "mfa_verify_failed", err.Error())
		return
	}
	s.SetSessionCookie(w, r, res.SessionToken)
	writeJSON(w, http.StatusOK, res)
}

func (s *Service) handleMFADisable(w http.ResponseWriter, r *http.Request) {
	u, _, err := s.AuthenticateRequest(r.Context(), r)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
		return
	}
	var body struct {
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	if err := s.DisableEmailMFA(r.Context(), u.ID, body.Password); err != nil {
		writeErr(w, http.StatusUnauthorized, "mfa_disable_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Service) handleGoogleStart(w http.ResponseWriter, r *http.Request) {
	isJSON := r.URL.Query().Get("format") == "json"
	fallbackRedirect := requestOrigin(r) + "/api/auth/google/callback"
	authURL, state, err := s.StartGoogleOAuthWithRedirect(r.URL.Query().Get("next"), fallbackRedirect)
	if err != nil {
		if isJSON {
			writeErr(w, http.StatusNotImplemented, "oauth_not_configured", err.Error())
			return
		}
		http.Redirect(w, r, "/?auth_error=google_oauth_not_configured", http.StatusFound)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     oauthStateCookieName,
		Value:    state,
		Path:     "/",
		Domain:   s.cookieDomain,
		HttpOnly: true,
		Secure:   shouldUseSecureCookie(s.appEnv, r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   600,
	})
	if isJSON {
		writeJSON(w, http.StatusOK, map[string]any{"url": authURL})
		return
	}
	http.Redirect(w, r, authURL, http.StatusFound)
}

func (s *Service) handleGoogleCallback(w http.ResponseWriter, r *http.Request) {
	s.clearOAuthStateCookie(w, r)
	isJSON := r.URL.Query().Get("format") == "json"
	fail := func(status int, code, msg string) {
		if isJSON {
			writeErr(w, status, code, msg)
			return
		}
		http.Redirect(w, r, "/?auth_error="+url.QueryEscape(code), http.StatusFound)
	}

	if errParam := strings.TrimSpace(r.URL.Query().Get("error")); errParam != "" {
		fail(http.StatusUnauthorized, "google_oauth_"+errParam, "Google authorization failed")
		return
	}

	state := strings.TrimSpace(r.URL.Query().Get("state"))
	if stateCookie, err := r.Cookie(oauthStateCookieName); err == nil && stateCookie.Value != state {
		fail(http.StatusUnauthorized, "invalid_oauth_state", ErrInvalidToken.Error())
		return
	}

	code := r.URL.Query().Get("code")
	fallbackRedirect := requestOrigin(r) + "/api/auth/google/callback"
	res, nextPath, err := s.HandleGoogleOAuthCallbackWithRedirect(r.Context(), code, state, fallbackRedirect)
	if err != nil {
		switch {
		case errors.Is(err, ErrOAuthNotConfigured):
			fail(http.StatusNotImplemented, "google_oauth_not_configured", err.Error())
		case errors.Is(err, ErrAccountConflictUnverified):
			fail(http.StatusConflict, "account_conflict_unverified", err.Error())
		case errors.Is(err, ErrAccountSuspended):
			fail(http.StatusForbidden, "account_suspended", err.Error())
		default:
			fail(http.StatusUnauthorized, "oauth_failed", err.Error())
		}
		return
	}

	if res.MFARequired {
		if isJSON {
			writeJSON(w, http.StatusOK, res)
			return
		}
		target := appendQueryParams(sanitizeNextPath(nextPath), url.Values{
			"mfa_challenge": {res.MFAChallengeToken},
			"masked_email":  {res.MaskedEmail},
		})
		http.Redirect(w, r, target, http.StatusFound)
		return
	}

	s.SetSessionCookie(w, r, res.SessionToken)
	if isJSON {
		writeJSON(w, http.StatusOK, map[string]any{"user": res.User, "next": nextPath})
		return
	}
	http.Redirect(w, r, sanitizeNextPath(nextPath), http.StatusFound)
}

func (s *Service) handleGoogleFirebase(w http.ResponseWriter, r *http.Request) {
	if s.googleOAuth.FirebaseVerifier == nil {
		writeErr(w, http.StatusServiceUnavailable, "firebase_auth_unavailable", "Firebase Google Sign-In is not configured")
		return
	}
	var body struct {
		IDToken string `json:"idToken"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_json", "invalid firebase auth payload")
		return
	}
	rawToken := strings.TrimSpace(body.IDToken)
	if rawToken == "" {
		writeErr(w, http.StatusBadRequest, "missing_id_token", "firebase idToken is required")
		return
	}
	res, err := s.LoginWithFirebaseGoogle(r.Context(), rawToken)
	if err != nil {
		switch {
		case errors.Is(err, ErrAccountConflictUnverified):
			writeErr(w, http.StatusConflict, "account_conflict_unverified", err.Error())
		case errors.Is(err, ErrAccountSuspended):
			writeErr(w, http.StatusForbidden, "account_suspended", err.Error())
		default:
			writeErr(w, http.StatusUnauthorized, "invalid_firebase_token", err.Error())
		}
		return
	}
	if res.SessionToken != "" {
		s.SetSessionCookie(w, r, res.SessionToken)
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Service) handleGoogleDevLogin(w http.ResponseWriter, r *http.Request) {
	if !s.isDevelopment() || !s.googleOAuth.AllowDevSimulator {
		writeErr(w, http.StatusForbidden, "google_dev_login_disabled", "local Google sign-in simulator is disabled outside development")
		return
	}
	var body struct {
		Email       string `json:"email"`
		DisplayName string `json:"displayName"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_json", "invalid google dev-login payload")
		return
	}
	res, err := s.LoginWithGoogleDev(r.Context(), body.Email, body.DisplayName)
	if err != nil {
		switch {
		case errors.Is(err, ErrForbiddenInProd):
			writeErr(w, http.StatusForbidden, "google_dev_login_disabled", err.Error())
		case errors.Is(err, ErrAccountConflictUnverified):
			writeErr(w, http.StatusConflict, "account_conflict_unverified", err.Error())
		case errors.Is(err, ErrAccountSuspended):
			writeErr(w, http.StatusForbidden, "account_suspended", err.Error())
		default:
			writeErr(w, http.StatusBadRequest, "validation_error", err.Error())
		}
		return
	}
	if res.SessionToken != "" {
		s.SetSessionCookie(w, r, res.SessionToken)
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Service) handleDemoSession(w http.ResponseWriter, r *http.Request) {
	if !s.isDevelopment() {
		writeErr(w, http.StatusForbidden, "demo_session_disabled", ErrForbiddenInProd.Error())
		return
	}
	var body struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	_ = decodeJSON(r, &body)
	res, err := s.CreateDemoSession(r.Context(), body.Email, body.Role)
	if err != nil {
		if errors.Is(err, ErrForbiddenInProd) {
			writeErr(w, http.StatusForbidden, "demo_session_disabled", err.Error())
			return
		}
		writeErr(w, http.StatusBadRequest, "demo_session_failed", err.Error())
		return
	}
	s.SetSessionCookie(w, r, res.SessionToken)
	writeJSON(w, http.StatusOK, res)
}

func (s *Service) clearOAuthStateCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     oauthStateCookieName,
		Value:    "",
		Path:     "/",
		Domain:   s.cookieDomain,
		HttpOnly: true,
		Secure:   shouldUseSecureCookie(s.appEnv, r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
	})
}

func requestOrigin(r *http.Request) string {
	if r == nil {
		return ""
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")); proto != "" {
		if idx := strings.IndexByte(proto, ','); idx >= 0 {
			proto = strings.TrimSpace(proto[:idx])
		}
		if proto != "" {
			scheme = proto
		}
	}
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" {
		return ""
	}
	return scheme + "://" + host
}

func appendQueryParams(base string, params url.Values) string {
	u, err := url.Parse(base)
	if err != nil {
		return base
	}
	q := u.Query()
	for k, vals := range params {
		for _, v := range vals {
			if strings.TrimSpace(v) != "" {
				q.Set(k, v)
			}
		}
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("empty body")
	}
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}
