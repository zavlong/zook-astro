-- ============================================================================
-- 0003_auth_sessions_mfa_orgs.sql
-- Zook Astro Identity, PBKDF2-HMAC-SHA256 Password Auth, Live session_version
-- Revocation, Platform RBAC Roles, Account Lockout, Email Verification,
-- Password Resets, Email-OTP MFA + Recovery Codes, and OAuth Identities.
--
-- Security Invariants:
--   1. Every auth table enforces ENABLE + FORCE ROW LEVEL SECURITY.
--   2. Zero `USING (true)` policies; pre-session auth flows rely on exact
--      transaction-local GUCs (`app.auth_lookup_*`, `app.auth_signup_allowed`).
--   3. All verification, reset, OTP, and recovery tokens store ONLY SHA-256
--      hex digests (never raw secrets).
-- ============================================================================

-- 1. Extend `users` for Auth, RBAC, MFA & Lockout
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS platform_role TEXT NOT NULL DEFAULT 'user';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_method TEXT NOT NULL DEFAULT 'email_otp';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_comp BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS comp_note TEXT NOT NULL DEFAULT '';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS plan_override TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_session_version_positive;
  ALTER TABLE users
    ADD CONSTRAINT users_session_version_positive
    CHECK (session_version >= 1);

  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_platform_role_check;
  ALTER TABLE users
    ADD CONSTRAINT users_platform_role_check
    CHECK (platform_role IN (
      'user',
      'super_admin',
      'ops_support',
      'finance_analytics',
      'support_readonly'
    ));

  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_mfa_method_check;
  ALTER TABLE users
    ADD CONSTRAINT users_mfa_method_check
    CHECK (mfa_method IN ('email_otp', 'totp'));

  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_failed_attempts_non_negative;
  ALTER TABLE users
    ADD CONSTRAINT users_failed_attempts_non_negative
    CHECK (failed_attempts >= 0);
END $$;

CREATE INDEX IF NOT EXISTS idx_users_platform_role
  ON users (platform_role)
  WHERE platform_role <> 'user';

-- ============================================================================
-- 2. Email Verifications (SHA-256 Token Digest Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS email_verifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_user_created
  ON email_verifications (user_id, created_at DESC);

-- ============================================================================
-- 3. Password Resets (SHA-256 Token Digest Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS password_resets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user_created
  ON password_resets (user_id, created_at DESC);

-- ============================================================================
-- 4. MFA Challenges (Email-OTP SHA-256 Code Digest Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS mfa_challenges (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash    TEXT NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0
               CONSTRAINT mfa_challenges_attempts_non_negative CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5
               CONSTRAINT mfa_challenges_max_attempts_positive CHECK (max_attempts > 0),
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user_created
  ON mfa_challenges (user_id, created_at DESC);

-- ============================================================================
-- 5. MFA Single-Use Recovery Codes (SHA-256 Code Digest Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mfa_recovery_codes_user_hash
  ON mfa_recovery_codes (user_id, code_hash);

-- ============================================================================
-- 6. OAuth Identities (Google OAuth & Future Providers)
-- ============================================================================
CREATE TABLE IF NOT EXISTS oauth_identities (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL
                   CONSTRAINT oauth_identities_provider_check CHECK (provider IN ('google', 'github', 'discord')),
  provider_user_id TEXT NOT NULL,
  email            TEXT NOT NULL DEFAULT '',
  display_name     TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS idx_oauth_identities_user_id
  ON oauth_identities (user_id);

-- ============================================================================
-- 7. Scoped Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================

-- 7a. Pre-session scoped policies on `users`
DROP POLICY IF EXISTS users_auth_lookup_select ON users;
CREATE POLICY users_auth_lookup_select ON users
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    LOWER(email) = LOWER(NULLIF(current_setting('app.auth_lookup_email', true), ''))
    OR id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
  );

DROP POLICY IF EXISTS users_auth_signup_insert ON users;
CREATE POLICY users_auth_signup_insert ON users
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    current_setting('app.auth_signup_allowed', true) = 'true'
    AND (
      NULLIF(current_setting('app.auth_lookup_email', true), '') IS NULL
      OR LOWER(email) = LOWER(NULLIF(current_setting('app.auth_lookup_email', true), ''))
    )
  );

DROP POLICY IF EXISTS users_auth_scoped_update ON users;
CREATE POLICY users_auth_scoped_update ON users
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR LOWER(email) = LOWER(NULLIF(current_setting('app.auth_lookup_email', true), ''))
  )
  WITH CHECK (
    id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR LOWER(email) = LOWER(NULLIF(current_setting('app.auth_lookup_email', true), ''))
  );

-- 7b. email_verifications
ALTER TABLE email_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verifications FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_verifications_scoped_access ON email_verifications;
CREATE POLICY email_verifications_scoped_access ON email_verifications
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR token_hash = NULLIF(current_setting('app.auth_lookup_token_hash', true), '')
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR token_hash = NULLIF(current_setting('app.auth_lookup_token_hash', true), '')
  );

-- 7c. password_resets
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS password_resets_scoped_access ON password_resets;
CREATE POLICY password_resets_scoped_access ON password_resets
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR token_hash = NULLIF(current_setting('app.auth_lookup_token_hash', true), '')
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR token_hash = NULLIF(current_setting('app.auth_lookup_token_hash', true), '')
  );

-- 7d. mfa_challenges
ALTER TABLE mfa_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE mfa_challenges FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mfa_challenges_scoped_access ON mfa_challenges;
CREATE POLICY mfa_challenges_scoped_access ON mfa_challenges
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
  );

-- 7e. mfa_recovery_codes
ALTER TABLE mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE mfa_recovery_codes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mfa_recovery_codes_scoped_access ON mfa_recovery_codes;
CREATE POLICY mfa_recovery_codes_scoped_access ON mfa_recovery_codes
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
  );

-- 7f. oauth_identities
ALTER TABLE oauth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_identities FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS oauth_identities_scoped_access ON oauth_identities;
CREATE POLICY oauth_identities_scoped_access ON oauth_identities
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR (
      provider = NULLIF(current_setting('app.auth_lookup_oauth_provider', true), '')
      AND provider_user_id = NULLIF(current_setting('app.auth_lookup_oauth_sub', true), '')
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR user_id = public.try_parse_uuid(current_setting('app.auth_lookup_user_id', true))
    OR (
      provider = NULLIF(current_setting('app.auth_lookup_oauth_provider', true), '')
      AND provider_user_id = NULLIF(current_setting('app.auth_lookup_oauth_sub', true), '')
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON
  email_verifications,
  password_resets,
  mfa_challenges,
  mfa_recovery_codes,
  oauth_identities
TO zook_app;
