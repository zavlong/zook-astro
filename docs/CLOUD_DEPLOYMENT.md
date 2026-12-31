# Zook Astro — Google Cloud Deployment Guide

Zook Astro mirrors the CompanySmith and TreeFarm Google Cloud architecture: **Firebase Hosting + Cloud Run (Direct VPC Egress) + Always-Free GCE `e2-micro` PostgreSQL 16 VM**.

**Traefik, Nginx, and Cloud SQL are NOT deployed to Google Cloud.**

![Zook Astro Google Cloud Deployment Architecture](diagrams/cloud-deployment.svg)

## Local Dev vs. Google Cloud

| Layer | Local Dev (`docker-compose.yml`) | Google Cloud (Stage / Prod) |
| :--- | :--- | :--- |
| **TLS & Routing** | Traefik v3 (`:18180` HTTP, `:18443` LAN HTTPS) | Firebase Hosting (managed TLS + CDN + `/api/**` rewrite) |
| **Frontend SPA** | `frontend/Dockerfile` (`nginx:1.27-alpine`) | Firebase Hosting serving `frontend/dist` |
| **Go 1.24 Backend** | `zookastro-backend` container (`APP_ENV=development`) | Cloud Run (`zookastro-api-stage` / `zookastro-api-prod`, distroless) |
| **PostgreSQL 16** | `postgres:16-alpine` on `127.0.0.1:5434` | Always-Free GCE `e2-micro` VM (`30 GB pd-standard`, private VPC IP only) |
| **DB Networking** | Docker bridge network (`zookastro_net`) | Cloud Run Direct VPC Egress (`--vpc-egress=private-ranges-only`, no Cloud NAT) |
| **DB Pool Defaults** | `DB_MAX_CONNS=20`, `DB_MIN_CONNS=2` | `DB_MAX_CONNS=8`, `DB_MIN_CONNS=1` (fits 1 GB RAM `e2-micro`) |

---

## Always-Free `e2-micro` Checklist

1. **Eligible US regions only:** Deploy the DB VM in `us-east1` (default `us-east1-b`), `us-central1`, or `us-west1`.
2. **Standard disk (`<= 30 GB pd-standard`):** Do not use `pd-balanced` or `pd-ssd` if staying on the Always-Free tier.
3. **Zero public IP charge:** After the startup script installs `postgresql-16`, delete the temporary `external-nat` access config so the VM uses only its private VPC IP (`10.142.0.x`). Admin SSH goes exclusively through Cloud IAP (`35.235.240.0/20`).
4. **TLS + least-privilege RLS:** `pg_hba.conf` requires `hostssl` + `scram-sha-256` on the VPC subnet. `DATABASE_URL` authenticates as `zook_app` (`NOBYPASSRLS`), while `MIGRATION_DATABASE_URL` runs embedded migrations as `zookastro`.
   - **Firebase Hosting `__session` cookie requirement:** Firebase Hosting strips every incoming cookie except `__session` on Cloud Run `/api/**` rewrites. `backend-go` therefore emits HttpOnly `__session` (with legacy `zook_session` read/clear fallback for local migration) and sets `Cache-Control: private, no-store, no-cache, must-revalidate` + `Vary: Cookie, Authorization` on every `/api/` response so user sessions and `401` responses are never stripped or cached at the CDN edge.
5. **1 GB RAM connection budget:**
   - VM `max_connections = 50`, `shared_buffers = 256MB`, `1 GB` swapfile.
   - Cloud Run `--min-instances=0 --max-instances=3 --memory=512Mi`.
   - `DB_MAX_CONNS=8`, `DB_MIN_CONNS=1` → at most `24` pooled connections (+ `3` dedicated `LISTEN/NOTIFY` connections = `27` total), leaving generous headroom for migrations and ops.
6. **Staging/Production grants invariant:** `0002_zook_app_role.sql` is skipped outside `development` (to avoid resetting the password). `0010_ensure_zook_app_grants.sql` idempotently applies base table, sequence, function, and default privileges in all environments with zero password statements. Migrations `0011`–`0014` add **11 new `FORCE ROW LEVEL SECURITY` tables** (`campaign_checkpoints`, `explorer_profiles`, `explorer_achievements`, `codex_entries`, `galaxy_exploration_progress`, `galaxy_first_discoveries`, `empire_treasuries`, `empire_colony_ledger`, `galaxy_turn_history`, `explorer_unlocks`, `cell_stage_saves`) with explicit `zook_app` grants and zero `PASSWORD` statements.

### Embedded SQL Migration Sequence (`backend-go/migrations/`)
- `0001`–`0010`: Multi-tenant RLS base, `zook_app` role (dev only), auth/sessions/MFA/orgs, admin/tickets/billing/vault, galaxies/sectors, empires/celldesigner, architect/ai_media, stargen overrides, surface discoveries, idempotent `zook_app` grants.
- `0011_campaign_saves_and_designations.sql`: Campaign stage/stardate/turn config, member resume pose, `campaign_checkpoints`, galaxy-scoped stargen uniqueness, Tourism/Trade/Energy station designations.
- `0012_explorer_profile_codex_fog.sql`: Explorer profiles, achievements, Global Codex, exploration progress, atomic `galaxy_first_discoveries`, non-PII `SECURITY DEFINER` helpers.
- `0013_empire_economy_turns_intel.sql`: `share_star_charts` / `share_sensors`, `empire_treasuries`, `empire_colony_ledger`, `galaxy_turn_history`.
- `0014_cell_stage_and_unlocks.sql`: `explorer_unlocks`, `cell_stage_saves`, `celldesigner_loadouts.remix_count`.

See [`diagrams/cloud-deployment.svg`](diagrams/cloud-deployment.svg), [`diagrams/schema-erd-0011-0014.svg`](diagrams/schema-erd-0011-0014.svg), and [`diagrams/system-architecture.svg`](diagrams/system-architecture.svg).

---

## Step 1: Provision the Always-Free PostgreSQL 16 VM

Preview the validated `gcloud` commands first:

```bash
./scripts/provision-gcp-free-db-vm.sh --dry-run --project zook-astro --env stage --zone us-east1-b
```

Run it when ready to provision, then follow the printed post-install commands to:
1. Read `/root/.zookastro-db-creds` via Cloud IAP SSH.
2. Remove the temporary external IP (`delete-access-config`).
3. Upload DSNs to Secret Manager (`?sslmode=require`).

---

## Step 2: Secret Manager Secrets

Create these secrets in each GCP project (`zook-astro` (`990008392270`) / `zookastro-prod`) and grant `roles/secretmanager.secretAccessor` to `zookastro-runtime@<PROJECT_ID>.iam.gserviceaccount.com`:

| Secret Name | Env Var | Notes |
| :--- | :--- | :--- |
| `zookastro-session-secret` | `SESSION_SECRET` | Random `>= 32` chars (fail-closed outside dev) |
| `zookastro-vault-master-key` | `INTEGRATION_MASTER_KEY` | Random `>= 32` chars for AES-256-GCM API vault |
| `zookastro-<env>-database-url` | `DATABASE_URL` | `postgres://zook_app:<pw>@10.142.0.x:5432/zookastro?sslmode=require` |
| `zookastro-<env>-migration-database-url` | `MIGRATION_DATABASE_URL` | `postgres://zookastro:<pw>@10.142.0.x:5432/zookastro?sslmode=require` |
| `zookastro-admin-bootstrap-password` | `ADMIN_BOOTSTRAP_PASSWORD` | Initial `super_admin` bootstrap password |

---

## Step 3: GitHub Actions CI/CD (`.github/workflows/ci-deploy.yml`)

Deployment uses **keyless Workload Identity Federation (WIF)**. Configure these in GitHub **Settings → Environments** for `staging` (and `production` when ready):

**Secrets (or Variables fallback):**
- `GCP_PROJECT_ID` (defaults to `zook-astro` in `.github/workflows/ci-deploy.yml`)
- `FIREBASE_PROJECT_ID` (defaults to `zook-astro` in `.github/workflows/ci-deploy.yml`)
- `WIF_PROVIDER` (full Workload Identity Pool Provider resource name — required once provisioned in GCP project `zook-astro` / `990008392270`)
- `WIF_SERVICE_ACCOUNT` (deploy service account email — required once provisioned in GCP project `zook-astro` / `990008392270`)

**Variables (optional defaults shown):**
- `GCP_REGION` (`us-east1`)
- `APP_DOMAIN` (`zook.astro`)
- `ALLOWED_ORIGINS` (defaults to `https://<FIREBASE_PROJECT_ID>.web.app,https://<FIREBASE_PROJECT_ID>.firebaseapp.com`)
- `ADMIN_BOOTSTRAP_EMAIL` (`zavierlong@gmail.com`)
- `ADMIN_BOOTSTRAP_NAME` (`Zook Astro Admin`)

> **Safe rollout default:** Pull requests and pushes to `main` run `verify` only (automatic prod deploy on merge to `main` is skipped until `production` is provisioned). Pushes to `stage`, `feat/**`, or `fix/**` deploy to `staging` once WIF secrets are configured; manual `workflow_dispatch` supports both `stage` and `prod`.
