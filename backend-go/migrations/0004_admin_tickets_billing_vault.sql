-- ============================================================================
-- 0004_admin_tickets_billing_vault.sql
-- Zook Astro Support Tickets, Billing Plans, Subscriptions, Quota Usage Ledger,
-- AES-256-GCM Integration Secrets Vault, Capability Flags, Theme Defaults,
-- Promo Codes, and Append-Only Immutable Admin Audit Logs.
--
-- Security Invariants:
--   1. Every table enforces ENABLE + FORCE ROW LEVEL SECURITY (zero USING (true)).
--   2. `ticket_messages` strictly strips `is_internal_note = true` for non-admin
--      users at the PostgreSQL RLS layer.
--   3. `integration_secrets` stores AES-256-GCM ciphertext + nonce ONLY and is
--      readable only by admins or explicit `app.vault_runtime_load = 'true'`.
--   4. `admin_audit_logs` is strictly append-only (SELECT + INSERT only for
--      `zook_app`; UPDATE and DELETE explicitly revoked).
-- ============================================================================

-- ============================================================================
-- 1. Support Tickets & Threaded Messages
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS support_ticket_number_seq
  START WITH 1001
  INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS support_tickets (
  id            TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  category      TEXT NOT NULL
                CONSTRAINT support_tickets_category_check
                CHECK (category IN (
                  'galaxy_bug',
                  'multiplayer',
                  'billing',
                  'ai_media',
                  'account',
                  'feature_idea'
                )),
  priority      TEXT NOT NULL DEFAULT 'medium'
                CONSTRAINT support_tickets_priority_check
                CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status        TEXT NOT NULL DEFAULT 'open'
                CONSTRAINT support_tickets_status_check
                CHECK (status IN ('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed')),
  subject       TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  context_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_to   TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_created
  ON support_tickets (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_updated
  ON support_tickets (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id               TEXT PRIMARY KEY,
  ticket_id        TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  author_email     TEXT NOT NULL DEFAULT '',
  author_name      TEXT NOT NULL DEFAULT '',
  author_role      TEXT NOT NULL
                   CONSTRAINT ticket_messages_author_role_check
                   CHECK (author_role IN ('user', 'admin', 'system')),
  is_internal_note BOOLEAN NOT NULL DEFAULT false,
  body             TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket_created
  ON ticket_messages (ticket_id, created_at ASC);

-- ============================================================================
-- 2. Billing Plans & User Subscriptions
-- ============================================================================
CREATE TABLE IF NOT EXISTS billing_plans (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  tagline           TEXT NOT NULL DEFAULT '',
  monthly_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0
                    CONSTRAINT billing_plans_monthly_price_non_negative CHECK (monthly_price_usd >= 0),
  annual_price_usd  NUMERIC(10, 2) NOT NULL DEFAULT 0
                    CONSTRAINT billing_plans_annual_price_non_negative CHECK (annual_price_usd >= 0),
  stripe_price_id   TEXT NOT NULL DEFAULT '',
  badge             TEXT NOT NULL DEFAULT '',
  features_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
  limits_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  active            BOOLEAN NOT NULL DEFAULT true,
  archived          BOOLEAN NOT NULL DEFAULT false,
  updated_by        TEXT NOT NULL DEFAULT 'system',
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO billing_plans (
  id, name, tagline, monthly_price_usd, annual_price_usd, badge, features_json, limits_json, sort_order
)
VALUES
  ('free', 'Explorer (Free)', 'Solo procedural galaxy generation and system inspection.', 0.00, 0.00, '',
   '["Procedural galaxy & star system generation","Xenobiology & planetary surface labs","Up to 2 saved galaxies"]'::jsonb,
   '{"max_galaxies":2,"monthly_budget_usd":2.0}'::jsonb, 10),
  ('pro', 'Astrophysicist Pro', 'Expanded AI xenobiology, media synthesis, and cloud saves.', 19.00, 190.00, 'Most Popular',
   '["Unlimited cloud galaxies","AI xenobiology & planetary portrait generation","Stellaris & SpaceEngine exports"]'::jsonb,
   '{"max_galaxies":50,"monthly_budget_usd":25.0}'::jsonb, 20),
  ('multiplayer_host', 'Galactic Host', 'Persistent multiplayer lobbies, alliances, and high-concurrency sync.', 49.00, 490.00, 'Multiplayer',
   '["Dedicated multiplayer lobbies up to 64 players","Alliance diplomacy & guest spectator shares","Priority AI compute budget"]'::jsonb,
   '{"max_galaxies":200,"monthly_budget_usd":75.0}'::jsonb, 30),
  ('payg', 'Pay-As-You-Go Compute', 'Metered AI rendering and simulation bursts billed per usage.', 0.00, 0.00, 'Metered',
   '["Metered AI image/lore generation","70%/85%/100% hard USD budget guardrails"]'::jsonb,
   '{"max_galaxies":100,"monthly_budget_usd":100.0}'::jsonb, 40)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id                 UUID REFERENCES orgs(id) ON DELETE SET NULL,
  plan_id                TEXT NOT NULL REFERENCES billing_plans(id) ON DELETE RESTRICT,
  status                 TEXT NOT NULL DEFAULT 'active'
                         CONSTRAINT user_subscriptions_status_check
                         CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'incomplete')),
  stripe_customer_id     TEXT NOT NULL DEFAULT '',
  stripe_subscription_id TEXT NOT NULL DEFAULT '',
  current_period_start   TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_end     TIMESTAMPTZ,
  cancel_at_period_end   BOOLEAN NOT NULL DEFAULT false,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_id
  ON user_subscriptions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_stripe_sub
  ON user_subscriptions (stripe_subscription_id)
  WHERE stripe_subscription_id <> '';

-- ============================================================================
-- 3. Quota Usage Ledger (Reserve / Commit / Refund Circuit Breakers)
-- ============================================================================
CREATE TABLE IF NOT EXISTS quota_usage_ledger (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  resource_type TEXT NOT NULL,
  operation     TEXT NOT NULL DEFAULT '',
  units         INTEGER NOT NULL DEFAULT 1
                CONSTRAINT quota_usage_ledger_units_non_negative CHECK (units >= 0),
  cost_usd      NUMERIC(12, 6) NOT NULL DEFAULT 0
                CONSTRAINT quota_usage_ledger_cost_non_negative CHECK (cost_usd >= 0),
  status        TEXT NOT NULL DEFAULT 'committed'
                CONSTRAINT quota_usage_ledger_status_check
                CHECK (status IN ('reserved', 'committed', 'refunded')),
  request_id    TEXT NOT NULL DEFAULT '',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quota_usage_user_created
  ON quota_usage_ledger (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_quota_usage_org_created
  ON quota_usage_ledger (org_id, created_at DESC)
  WHERE org_id IS NOT NULL;

-- ============================================================================
-- 4. Integration Secrets Vault (AES-256-GCM Ciphertext + Nonce Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS integration_secrets (
  key_name        TEXT PRIMARY KEY,
  encrypted_value BYTEA NOT NULL,
  nonce           BYTEA NOT NULL,
  masked_hint     TEXT NOT NULL DEFAULT '',
  updated_by      TEXT NOT NULL DEFAULT '',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. Capability Kill-Switches & Theme Defaults
-- ============================================================================
CREATE TABLE IF NOT EXISTS capability_flags (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'platform',
  description   TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'ga'
                CONSTRAINT capability_flags_status_check
                CHECK (status IN ('ga', 'beta', 'disabled')),
  required_tier TEXT NOT NULL DEFAULT 'free',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  updated_by    TEXT NOT NULL DEFAULT 'system',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO capability_flags (id, name, category, description, status, required_tier, sort_order)
VALUES
  ('galaxy_gen', 'Procedural Galaxy Engine', 'Core Simulation', 'Deterministic 3D spiral/elliptical galaxy synthesis.', 'ga', 'free', 10),
  ('xenobiology_ai', 'AI Xenobiology Synthesis', 'AI Media', 'Gemini/Together powered biome & flora portraits.', 'ga', 'pro', 20),
  ('multiplayer_lobbies', 'Multiplayer Galaxy Lobbies', 'Multiplayer', 'Real-time WebSocket sector synchronization and alliances.', 'beta', 'multiplayer_host', 30),
  ('guest_shares', 'Read-Only Guest Shares', 'Collaboration', 'Signed public share tokens for read-only star charts.', 'ga', 'free', 40)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS theme_defaults (
  key        TEXT PRIMARY KEY,
  value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO theme_defaults (key, value_json, updated_by)
VALUES (
  'default',
  '{"appearance":"deep_space","visionMode":"default","uiScale":1.0,"reducedMotion":false,"highContrast":false}'::jsonb,
  'system'
)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- 6. Promo Codes & Redemptions
-- ============================================================================
CREATE TABLE IF NOT EXISTS promo_codes (
  code             TEXT PRIMARY KEY,
  label            TEXT NOT NULL DEFAULT '',
  plan_id          TEXT NOT NULL DEFAULT 'pro',
  discount_percent INTEGER NOT NULL DEFAULT 0
                   CONSTRAINT promo_codes_discount_check CHECK (discount_percent >= 0 AND discount_percent <= 100),
  bonus_months     INTEGER NOT NULL DEFAULT 0
                   CONSTRAINT promo_codes_bonus_months_non_negative CHECK (bonus_months >= 0),
  max_uses         INTEGER NOT NULL DEFAULT 100
                   CONSTRAINT promo_codes_max_uses_non_negative CHECK (max_uses >= 0),
  uses_count       INTEGER NOT NULL DEFAULT 0
                   CONSTRAINT promo_codes_uses_count_non_negative CHECK (uses_count >= 0),
  active           BOOLEAN NOT NULL DEFAULT true,
  expires_at       TIMESTAMPTZ,
  created_by       TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS promo_code_redemptions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code              TEXT NOT NULL REFERENCES promo_codes(code) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redeemed_by_email TEXT NOT NULL DEFAULT '',
  redeemed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (code, user_id)
);

-- ============================================================================
-- 7. Append-Only Immutable Admin Audit Logs
-- ============================================================================
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id            TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL DEFAULT '',
  actor_email   TEXT NOT NULL DEFAULT '',
  actor_role    TEXT NOT NULL DEFAULT '',
  action        TEXT NOT NULL,
  target_type   TEXT NOT NULL DEFAULT '',
  target_id     TEXT NOT NULL DEFAULT '',
  details_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action_created
  ON admin_audit_logs (action, created_at DESC);

-- ============================================================================
-- 8. Mandatory Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================

-- 8a. support_tickets
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_tickets_tenant_isolation ON support_tickets;
CREATE POLICY support_tickets_tenant_isolation ON support_tickets
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- 8b. ticket_messages (users strictly NEVER see is_internal_note = true)
ALTER TABLE ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ticket_messages_select ON ticket_messages;
CREATE POLICY ticket_messages_select ON ticket_messages
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR (
      is_internal_note = false
      AND EXISTS (
        SELECT 1 FROM support_tickets st
        WHERE st.id = ticket_messages.ticket_id
          AND st.user_id = public.app_current_user_id()
      )
    )
  );

DROP POLICY IF EXISTS ticket_messages_insert ON ticket_messages;
CREATE POLICY ticket_messages_insert ON ticket_messages
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR (
      is_internal_note = false
      AND author_role = 'user'
      AND EXISTS (
        SELECT 1 FROM support_tickets st
        WHERE st.id = ticket_messages.ticket_id
          AND st.user_id = public.app_current_user_id()
      )
    )
  );

-- 8c. billing_plans (public catalog read via explicit GUC or admin)
ALTER TABLE billing_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_plans FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS billing_plans_select ON billing_plans;
CREATE POLICY billing_plans_select ON billing_plans
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR current_setting('app.public_catalog_read', true) = 'true'
  );

DROP POLICY IF EXISTS billing_plans_admin_write ON billing_plans;
CREATE POLICY billing_plans_admin_write ON billing_plans
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- 8d. user_subscriptions
ALTER TABLE user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_subscriptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_subscriptions_tenant_isolation ON user_subscriptions;
CREATE POLICY user_subscriptions_tenant_isolation ON user_subscriptions
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND org_id = public.app_current_org_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- 8e. quota_usage_ledger
ALTER TABLE quota_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE quota_usage_ledger FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS quota_usage_ledger_tenant_isolation ON quota_usage_ledger;
CREATE POLICY quota_usage_ledger_tenant_isolation ON quota_usage_ledger
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND org_id = public.app_current_org_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- 8f. integration_secrets (strictly admin or runtime vault load)
ALTER TABLE integration_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_secrets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integration_secrets_select ON integration_secrets;
CREATE POLICY integration_secrets_select ON integration_secrets
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR current_setting('app.vault_runtime_load', true) = 'true'
  );

DROP POLICY IF EXISTS integration_secrets_admin_write ON integration_secrets;
CREATE POLICY integration_secrets_admin_write ON integration_secrets
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- 8g. capability_flags
ALTER TABLE capability_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE capability_flags FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS capability_flags_select ON capability_flags;
CREATE POLICY capability_flags_select ON capability_flags
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR current_setting('app.public_catalog_read', true) = 'true'
  );

DROP POLICY IF EXISTS capability_flags_admin_write ON capability_flags;
CREATE POLICY capability_flags_admin_write ON capability_flags
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- 8h. theme_defaults
ALTER TABLE theme_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE theme_defaults FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS theme_defaults_select ON theme_defaults;
CREATE POLICY theme_defaults_select ON theme_defaults
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR current_setting('app.public_catalog_read', true) = 'true'
  );

DROP POLICY IF EXISTS theme_defaults_admin_write ON theme_defaults;
CREATE POLICY theme_defaults_admin_write ON theme_defaults
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- 8i. promo_codes & promo_code_redemptions
ALTER TABLE promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE promo_codes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS promo_codes_access ON promo_codes;
CREATE POLICY promo_codes_access ON promo_codes
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR (
      NULLIF(current_setting('app.promo_lookup_code', true), '') IS NOT NULL
      AND UPPER(code) = UPPER(NULLIF(current_setting('app.promo_lookup_code', true), ''))
    )
  )
  WITH CHECK (public.app_is_admin());

ALTER TABLE promo_code_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promo_code_redemptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS promo_code_redemptions_isolation ON promo_code_redemptions;
CREATE POLICY promo_code_redemptions_isolation ON promo_code_redemptions
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- 8j. admin_audit_logs (append-only: SELECT + INSERT only)
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_audit_logs_select ON admin_audit_logs;
CREATE POLICY admin_audit_logs_select ON admin_audit_logs
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (public.app_is_admin());

DROP POLICY IF EXISTS admin_audit_logs_insert ON admin_audit_logs;
CREATE POLICY admin_audit_logs_insert ON admin_audit_logs
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (public.app_is_admin());

-- Explicit grants (and append-only enforcement on admin_audit_logs)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  support_tickets,
  ticket_messages,
  billing_plans,
  user_subscriptions,
  quota_usage_ledger,
  integration_secrets,
  capability_flags,
  theme_defaults,
  promo_codes,
  promo_code_redemptions
TO zook_app;

GRANT USAGE, SELECT ON SEQUENCE support_ticket_number_seq TO zook_app;

REVOKE ALL ON admin_audit_logs FROM zook_app;
GRANT SELECT, INSERT ON admin_audit_logs TO zook_app;
