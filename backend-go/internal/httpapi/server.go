package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/config"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/middleware"
	"github.com/zookastro/backend-go/internal/platform/adminportal"
	"github.com/zookastro/backend-go/internal/platform/auth"
	"github.com/zookastro/backend-go/internal/platform/billing"
	"github.com/zookastro/backend-go/internal/platform/db"
	"github.com/zookastro/backend-go/internal/platform/orgs"
	"github.com/zookastro/backend-go/internal/platform/quota"
	"github.com/zookastro/backend-go/internal/platform/secrets"
	"github.com/zookastro/backend-go/internal/platform/telemetry"
	"github.com/zookastro/backend-go/internal/platform/tickets"
	"github.com/zookastro/backend-go/migrations"
)

// Option customizes Server initialization (primarily for vertical module plugins
// and offline unit tests).
type Option func(*options)

type options struct {
	pool           *pgxpool.Pool
	skipMigrations bool
	modules        []core.Module
}

// WithPool injects an existing *pgxpool.Pool (Server.Close will not close an injected pool).
func WithPool(pool *pgxpool.Pool) Option {
	return func(o *options) {
		o.pool = pool
	}
}

// WithSkipMigrations disables automatic startup SQL migration execution.
func WithSkipMigrations() Option {
	return func(o *options) {
		o.skipMigrations = true
	}
}

// WithModules registers Phase 2/3 vertical core.Module plugins during startup.
func WithModules(mods ...core.Module) Option {
	return func(o *options) {
		o.modules = append(o.modules, mods...)
	}
}

// HealthResponse is returned by GET /api/health.
type HealthResponse struct {
	Status   string          `json:"status"`
	Service  string          `json:"service"`
	Env      string          `json:"env"`
	Database db.HealthStatus `json:"database"`
}

// Server owns all Phase 1 platform services, the core.ModuleRegistry hook for
// Phase 2/3 vertical modules, and the hardened HTTP handler stack.
type Server struct {
	Config    config.Config
	Pool      *pgxpool.Pool
	ownsPool  bool
	Bus       *eventbus.Bus
	Registry  *core.ModuleRegistry
	Auth      *auth.Service
	Orgs      *orgs.Service
	Billing   *billing.Service
	Quota     *quota.Service
	Secrets   *secrets.Vault
	Tickets   *tickets.Service
	Telemetry *telemetry.Collector
	Admin     *adminportal.Service

	mux     *http.ServeMux
	handler http.Handler
}

// New initializes migrations, PostgreSQL connection pool (when DatabaseURL is configured),
// all Phase 1 platform services, super_admin bootstrap, routes, and the middleware stack.
func New(ctx context.Context, cfg config.Config, opts ...Option) (*Server, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	var o options
	for _, fn := range opts {
		if fn != nil {
			fn(&o)
		}
	}

	// 1. Run idempotent embedded SQL migrations first (ensures zook_app role & tables exist).
	if !o.skipMigrations && strings.TrimSpace(cfg.MigrationDatabaseURL) != "" {
		if err := migrations.ApplyMigrations(ctx, cfg.MigrationDatabaseURL); err != nil {
			return nil, fmt.Errorf("httpapi: apply migrations: %w", err)
		}
	}

	// 2. Connect pgxpool as the least-privilege runtime role (zook_app).
	pool := o.pool
	ownsPool := false
	if pool == nil && strings.TrimSpace(cfg.DatabaseURL) != "" {
		var err error
		pool, err = db.NewPool(ctx, cfg.DatabaseURL)
		if err != nil {
			return nil, fmt.Errorf("httpapi: connect postgres pool: %w", err)
		}
		ownsPool = true
	}

	// 3. Instantiate shared EventBus and platform stores (PG when configured, memory fallback for offline tests).
	bus := eventbus.New()
	bus.SetPanicHandler(func(evt eventbus.Event, recovered any) {
		log.Printf("[eventbus] panic recovered on %s: %v", evt.Type, recovered)
	})

	var (
		authStore   auth.Store
		orgsStore   orgs.Store
		billStore   billing.Store
		quotaStore  quota.Store
		secretStore secrets.Store
		ticketStore tickets.Store
		adminStore  adminportal.Store
	)
	if pool != nil {
		authStore = auth.NewPGStore(pool)
		orgsStore = orgs.NewPGStore(pool)
		billStore = billing.NewPGStore(pool)
		quotaStore = quota.NewPGStore(pool, quota.DefaultLimitUnits, quota.DefaultBudgetCapUSD)
		secretStore = secrets.NewPGStore(pool)
		ticketStore = tickets.NewPGStore(pool)
		adminStore = adminportal.NewPGStore(pool)
	} else {
		authStore = auth.NewMemoryStore()
		orgsStore = orgs.NewMemoryStore()
		billStore = billing.NewMemoryStore()
		quotaStore = quota.NewMemoryStore(quota.DefaultLimitUnits, quota.DefaultBudgetCapUSD)
		secretStore = secrets.NewMemoryStore()
		ticketStore = tickets.NewMemoryStore()
		adminStore = adminportal.NewMemoryStore()
	}

	// 4. Instantiate platform services.
	vault := secrets.NewVault(secretStore, secrets.Config{
		MasterKey:  cfg.IntegrationMasterKey,
		LiveProbes: true,
	})
	if pool != nil {
		if err := vault.Load(ctx); err != nil {
			log.Printf("[httpapi] warning: vault preload failed: %v", err)
		}
	}

	quotaSvc := quota.NewService(quotaStore, bus)
	billingSvc := billing.NewService(billStore, billing.Config{
		AppEnv:              cfg.AppEnv,
		SandboxMode:         cfg.StripeSandboxMode,
		StripeSecretKey:     cfg.StripeSecretKey,
		StripeWebhookSecret: cfg.StripeWebhookSecret,
		Secrets:             vault,
		Quota:               quotaSvc,
		Publisher:           bus,
	})

	collector := telemetry.NewCollector(cfg.AppEnv)
	if pool != nil {
		collector.AttachPostgres(pool, &pgPoolStatAdapter{pool: pool})
	}

	authSvc := auth.NewService(auth.ServiceConfig{
		Store:             authStore,
		AppEnv:            cfg.AppEnv,
		SessionSecret:     cfg.SessionSecret,
		CookieDomain:      cfg.CookieDomain,
		SessionTTL:        cfg.SessionTTL,
		DemoLoginPassword: cfg.DemoLoginPassword,
		GoogleOAuth: auth.GoogleOAuthConfig{
			ClientID:     cfg.GoogleOAuthClientID,
			ClientSecret: cfg.GoogleOAuthClientSecret,
			RedirectURL:  cfg.GoogleOAuthRedirectURL,
		},
	})

	orgsSvc := orgs.NewService(orgs.ServiceConfig{
		Store:       orgsStore,
		ShareSecret: cfg.SessionSecret,
	})

	auditProxy := &lazyAuditLogger{}
	ticketsSvc := tickets.NewService(ticketStore, auditProxy, bus)

	adminSvc := adminportal.NewService(adminStore, adminportal.Deps{
		Vault:        vault,
		Billing:      billingSvc,
		Tickets:      ticketsSvc,
		SystemHealth: collector,
		AITelemetry:  quotaSvc,
		Quota:        quotaSvc,
		Publisher:    bus,
	})
	auditProxy.target = adminSvc

	registry := core.NewModuleRegistry(adminSvc)

	// 5. Idempotently bootstrap super_admin when configured.
	if strings.TrimSpace(cfg.AdminBootstrapEmail) != "" && strings.TrimSpace(cfg.AdminBootstrapPassword) != "" {
		adminName := strings.TrimSpace(cfg.AdminBootstrapName)
		if adminName == "" {
			adminName = "Zook Astro Admin"
		}
		if _, err := authSvc.BootstrapSuperAdmin(ctx, cfg.AdminBootstrapEmail, cfg.AdminBootstrapPassword, adminName); err != nil {
			if ownsPool {
				pool.Close()
			}
			return nil, fmt.Errorf("httpapi: bootstrap super admin: %w", err)
		}
	}

	s := &Server{
		Config:    cfg,
		Pool:      pool,
		ownsPool:  ownsPool,
		Bus:       bus,
		Registry:  registry,
		Auth:      authSvc,
		Orgs:      orgsSvc,
		Billing:   billingSvc,
		Quota:     quotaSvc,
		Secrets:   vault,
		Tickets:   ticketsSvc,
		Telemetry: collector,
		Admin:     adminSvc,
		mux:       http.NewServeMux(),
	}

	s.registerCoreRoutes()
	for _, mod := range o.modules {
		if err := s.Registry.Register(mod); err != nil {
			s.Close()
			return nil, fmt.Errorf("httpapi: register module %s: %w", mod.ID(), err)
		}
	}
	s.Registry.Mount(s.mux, s.ModuleDeps())
	s.handler = s.buildHandler()

	return s, nil
}

// Handler returns the fully wrapped root http.Handler.
func (s *Server) Handler() http.Handler {
	return s.handler
}

// Close releases resources owned by Server (such as the PostgreSQL pool).
func (s *Server) Close() {
	if s != nil && s.ownsPool && s.Pool != nil {
		s.Pool.Close()
		s.Pool = nil
	}
}

// AuthContext returns a contracts.AuthContext reader backed by request context.
func (s *Server) AuthContext() contracts.AuthContext {
	return contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext)
}

// ModuleDeps returns the dependency bundle injected into Phase 2/3 vertical core.Module plugins.
func (s *Server) ModuleDeps() core.Deps {
	return core.Deps{
		Bus:          s.Bus,
		Publisher:    s.Bus,
		Auth:         s.AuthContext(),
		Quota:        s.Quota,
		Secrets:      s.Secrets,
		Audit:        s.Admin,
		Catalog:      s.Billing,
		Capabilities: s.Admin,
		AIUsage:      s.Quota,
	}
}

// RegisterModule registers and mounts an additional vertical core.Module cleanly
// after Server creation (enabling Phase 2/3 modules with minimal server.go edits).
func (s *Server) RegisterModule(mod core.Module) error {
	if s == nil {
		return errors.New("httpapi: nil server")
	}
	if err := s.Registry.Register(mod); err != nil {
		return err
	}
	s.Registry.Mount(s.mux, s.ModuleDeps())
	return nil
}

func (s *Server) registerCoreRoutes() {
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.Auth.RegisterRoutes(s.mux)
	s.Orgs.RegisterRoutes(s.mux, s.extractOrgCaller)
	billing.RegisterRoutes(s.mux, s.Billing, s.AuthContext())
	tickets.RegisterRoutes(s.mux, s.Tickets, s.AuthContext())
	adminportal.RegisterRoutes(s.mux, s.Admin, contracts.PrincipalFromContext)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	dbHealth := db.CheckHealth(r.Context(), s.Pool)
	statusCode := http.StatusOK
	overall := "ok"
	if s.Pool != nil && !dbHealth.OK {
		statusCode = http.StatusServiceUnavailable
		overall = "degraded"
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(statusCode)
	_ = json.NewEncoder(w).Encode(HealthResponse{
		Status:   overall,
		Service:  "zookastro-backend",
		Env:      s.Config.AppEnv,
		Database: dbHealth,
	})
}

func (s *Server) buildHandler() http.Handler {
	// Innermost: module kill-switch wrapper around ServeMux.
	var h http.Handler = s.Registry.KillSwitchMiddleware(s.mux)

	// Bridge middleware.Principal -> contracts.Principal (plus optional X-Org-ID resolution).
	h = s.principalBridgeMiddleware(h)

	// Fail-closed /api/* prefix guard + CSRF origin check for cookie-only mutations.
	h = middleware.AuthPrefixGuard(middleware.AuthPrefixGuardConfig{
		Authenticator:    middleware.AuthenticatorFunc(s.authenticateRequest),
		ProtectedPrefix:  "/api/",
		PublicExactPaths: []string{"/api/billing/stripe/webhook"},
		AllowedOrigins:   s.Config.AllowedOrigins,
		SessionCookie:    auth.SessionCookieName,
	}, h)

	// Compression, credentialed CORS allowlist, security headers, and outermost RequestID + telemetry.
	h = middleware.Gzip(h)
	h = middleware.CORSWithBaseDomain(s.Config.AllowedOrigins, s.Config.BaseDomain, h)
	h = middleware.SecurityHeaders(h)
	h = middleware.RequestIDAndMetrics(middleware.LatencyRecorderFunc(func(method, path string, status int, dur time.Duration) {
		s.Telemetry.RecordRequest(method, path, status, float64(dur.Microseconds())/1000.0)
	}), h)

	return h
}

func (s *Server) authenticateRequest(ctx context.Context, r *http.Request) (middleware.Principal, error) {
	u, claims, err := s.Auth.AuthenticateRequest(ctx, r)
	if err != nil {
		return middleware.Principal{}, err
	}
	return middleware.Principal{
		UserID:         u.ID,
		Email:          u.Email,
		DisplayName:    u.DisplayName,
		PlatformRole:   u.PlatformRole,
		OrgID:          claims.OrgID,
		SessionVersion: u.SessionVersion,
		AuthMethod:     "session",
	}, nil
}

// principalBridgeMiddleware populates contracts.WithPrincipal from middleware.Principal
// (and lazily authenticates authenticated sub-operations under public prefixes such as
// DELETE /api/shares/{shareId}).
func (s *Server) principalBridgeMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		mp, ok := middleware.PrincipalFromContext(ctx)
		if !ok && strings.HasPrefix(r.URL.Path, "/api/shares/") && r.Method != http.MethodGet {
			if authed, err := s.authenticateRequest(ctx, r); err == nil && strings.TrimSpace(authed.UserID) != "" {
				mp = authed
				ok = true
				ctx = middleware.WithPrincipal(ctx, mp)
			}
		}
		if ok && strings.TrimSpace(mp.UserID) != "" {
			cp := contracts.Principal{
				UserID:         mp.UserID,
				Email:          mp.Email,
				DisplayName:    mp.DisplayName,
				PlatformRole:   mp.PlatformRole,
				OrgID:          mp.OrgID,
				OrgRole:        mp.OrgRole,
				SessionVersion: mp.SessionVersion,
			}
			if reqOrg := strings.TrimSpace(r.Header.Get("X-Org-ID")); reqOrg != "" {
				if org, mem, err := s.Orgs.ResolveMembership(ctx, mp.UserID, mp.PlatformRole, reqOrg); err == nil {
					mp.OrgID = org.ID
					mp.OrgRole = mem.Role
					cp.OrgID = org.ID
					cp.OrgRole = mem.Role
					ctx = middleware.WithPrincipal(ctx, mp)
					ctx = middleware.WithOrgContext(ctx, middleware.OrgContext{
						OrgID:   org.ID,
						OrgName: org.Name,
						OrgKind: org.Kind,
						Role:    mem.Role,
					})
				}
			}
			ctx = contracts.WithPrincipal(ctx, cp)
			r = r.WithContext(ctx)
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) extractOrgCaller(r *http.Request) (orgs.CallerIdentity, bool) {
	if cp, ok := contracts.PrincipalFromContext(r.Context()); ok && cp.IsAuthenticated() {
		return orgs.CallerIdentity{
			UserID:       cp.UserID,
			PlatformRole: cp.PlatformRole,
		}, true
	}
	if mp, ok := middleware.PrincipalFromContext(r.Context()); ok && strings.TrimSpace(mp.UserID) != "" {
		return orgs.CallerIdentity{
			UserID:       mp.UserID,
			PlatformRole: mp.PlatformRole,
		}, true
	}
	return orgs.CallerIdentity{}, false
}

type lazyAuditLogger struct {
	target contracts.AuditLogger
}

func (l *lazyAuditLogger) LogAudit(ctx context.Context, entry contracts.AuditEntry) error {
	if l == nil || l.target == nil {
		return nil
	}
	return l.target.LogAudit(ctx, entry)
}

type pgPoolStatAdapter struct {
	pool *pgxpool.Pool
}

func (a *pgPoolStatAdapter) AcquiredConns() int32           { return a.pool.Stat().AcquiredConns() }
func (a *pgPoolStatAdapter) IdleConns() int32               { return a.pool.Stat().IdleConns() }
func (a *pgPoolStatAdapter) TotalConns() int32              { return a.pool.Stat().TotalConns() }
func (a *pgPoolStatAdapter) MaxConns() int32                { return a.pool.Stat().MaxConns() }
func (a *pgPoolStatAdapter) EmptyAcquireCount() int64       { return a.pool.Stat().EmptyAcquireCount() }
func (a *pgPoolStatAdapter) AcquireDuration() time.Duration { return a.pool.Stat().AcquireDuration() }
