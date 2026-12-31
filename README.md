# Zook Astro

Full-stack scientific space-simulation and 4X exploration platform spanning five connected scales — **Galaxy**, **Sector & Empires**, **Star System**, **Planetary Surface & Xenobiology**, and **Cell Designer / Cell Stage** — backed by a **Go 1.24** authoritative API, **PostgreSQL 16** with `FORCE ROW LEVEL SECURITY`, and a **React 19 + WebGPU / Three.js** frontend.

![Zook Astro Full-Stack System Architecture](docs/diagrams/system-architecture.svg)

---

## Core Modules

| Scale | Module | Highlights |
| :--- | :--- | :--- |
| **01 · Galaxy** | `frontend/src/components/galaxy/` · `internal/modules/galaxies/` | 75,000-star 3D spiral galaxy, 50×50 sector grid, compact & sector modes, cloud campaigns, named checkpoints, and solo → multiplayer lobby promotion (`keep_empire` / `fresh_start`). |
| **02 · Sector & Empires** | `frontend/src/components/sector/` · `internal/modules/sectors/`, `empires/` | Procedural hex sectors with sparse delta overrides, empire founding, atomic territory claims, alliances, bilateral diplomacy (`share_star_charts`, `share_sensors`), server-computed treasury & stardate turns (`manual` / `all_ready` / `scheduled`). |
| **03 · Star System Lab** | `frontend/src/components/stargen/` · `internal/modules/stargen/` | Multi-star hierarchies, Keplerian orbits, Kopparapu habitable zones, atmospheric/black-hole physics, and galaxy-scoped `stargen_system_overrides`. |
| **04 · Planetary Surface & Xenobiology** | `frontend/src/components/surface/`, `stargen/surface/` · `internal/modules/surface/` | WebGPU terrain & globe rendering, first-person horizon exploration, Field Scanner & resource prospecting (`volcano`, `hydrothermal`, `reef`, `crater`, `ice_cliff`, `ring`), persistent Field Beacons, Colony Outposts, and Xenobiology Discovery Log. |
| **05 · Cell Designer & Cell Stage** | `frontend/src/components/celldesigner/` · `internal/modules/celldesigner/` | Custom 3D molecule & organelle editor, **planet-seeded Cell Stage** saves launched from discovered Codex planets, 7 exotic biochemical/organelle unlocks, Global Codex auto-sync, and Community Showcase with one-click remixing. |

---

## Gamification & Save-Progress Loop (Phases 1A–1D)

![Zook Astro Gamification and Save-Progress Loop](docs/diagrams/gamification-loop.svg)

- **Seed + Delta Persistence:** Procedural stars, hex grids, terrain tiles, and voxels are never stored as DB rows. Only canonical seeds, sparse overrides, discoveries, checkpoints, and authoritative campaign ledgers are persisted.
- **Server-First Business Logic:** XP, Explorer Rank, Achievements, atomic First-Discoverer race checks (`2×` XP for winner), competitive fog-of-war redaction, golden-parity colony/station economy math (`backend-go/internal/engines/economy`), and stardate turn ticks all execute authoritatively in Go.
- **Zero-Trust Security:** Every tenant and gamification table enforces `ENABLE + FORCE ROW LEVEL SECURITY` under the least-privilege `zook_app` (`NOBYPASSRLS`) role with zero `USING (true)` policies. Public leaderboards and showcase projections use non-PII `SECURITY DEFINER` helpers (never exposing emails).
- **Competitive Fog-of-War:** Rival claims, system overrides, First-Discoverer credits, and live/replayed WebSocket & SSE events are redacted server-side until scouted or shared via **Star Chart Trade** or **Active Sensor Link / Federation**.

---

## Quick Start

### Option A — Full Local Stack with Docker Compose (Recommended)

```bash
docker compose up -d --build
```

- **App (HTTP via Traefik v3):** `http://zook.localhost:18180`
- **App (HTTPS via Traefik v3):** `https://zook.localhost:18443`
- **Health check:** `curl -sf http://zook.localhost:18180/api/health`
- **PostgreSQL 16 (host port):** `127.0.0.1:5434` (`zookastro` / `zook_app`)

Migrations `0001`–`0014` are embedded in `backend-go/migrations/` and run automatically and idempotently on server startup.

### Option B — Local Development (Go + Vite)

```bash
# Backend (Go 1.24)
cd backend-go
go run ./cmd/server

# Frontend (React 19 + Vite)
cd frontend
npm install
npm run dev
```

---

## Repository Layout

```text
zook-astro/
├── backend-go/
│   ├── cmd/server/                 # Go HTTP server entrypoint
│   ├── migrations/                 # Embedded SQL migrations 0001–0014 + security tests
│   └── internal/
│       ├── core/                   # Module registry, EventBus & shared contracts
│       ├── engines/                # Pure compute: galaxy, sector, stargen, surface_model, xenobiology, prng, economy
│       ├── httpapi/                # Server bootstrap, routes & cross-module wiring
│       ├── middleware/             # AuthPrefixGuard, CSRF origin check, CORS, RequestID, Gzip
│       ├── modules/                # galaxies, sectors, empires, stargen, surface, celldesigner, progression, realtime, architect, ai_media
│       └── platform/               # auth (Google/Firebase + cookies), orgs, billing, quota, secrets, tickets, adminportal, db
├── frontend/
│   └── src/
│       ├── components/             # galaxy, sector, stargen, surface, celldesigner, campaign, progression, economy, shell, ui, admin
│       ├── core/                   # api clients, auth, campaign context, economy, astrophysics, rendering/webgpu
│       ├── hooks/                  # Router / pathname helpers
│       └── styles/                 # Astrogation Bridge tokens.css
├── docs/
│   ├── diagrams/                   # Astrogation Bridge SVG architecture diagrams
│   ├── GAMIFICATION_AND_PERSISTENCE_PLAN.md
│   ├── DESIGN_SYSTEM.md
│   └── CLOUD_DEPLOYMENT.md
├── infra/                          # Traefik dynamic routing & certs
├── scripts/                        # GCP Always-Free Postgres provisioning helpers
├── docker-compose.yml              # Local full-stack orchestration
├── firebase.json                   # Firebase Hosting config for GCP deploys
└── Makefile                        # Common test, build & audit targets
```

---

## Verification & Common Commands

```bash
make test-go       # Run Go test suite
make test-fe       # Frontend typecheck + Vitest suite
make build-all     # Build Go binary + Vite production bundle
make audit-sizes   # Check source file line counts (<= 500-line modular target)

# Strict Go race-detector verification
cd backend-go && go vet ./... && go test -race -count=1 ./...

# Full frontend check
cd frontend && npm run typecheck && npm test && npm run build
```

---

## Documentation Index

- [Gamification & Save-Progress Master Architecture Plan](docs/GAMIFICATION_AND_PERSISTENCE_PLAN.md) — Phases 1A–1D status, API surface, resolved audit gaps, fog-of-war & schema ERDs.
- [Astrogation Bridge Design System](docs/DESIGN_SYSTEM.md) — Color tokens, typography, spatial glass primitives, HUD layout zones & Phase 1A–1D UI suites.
- [Google Cloud Deployment Guide](docs/CLOUD_DEPLOYMENT.md) — Firebase Hosting + Cloud Run + Always-Free GCE `e2-micro` PostgreSQL 16 + migrations `0001`–`0014`.
- [Astrophysics & Math Reference (Legacy Spec)](GALACTIC_SECTOR_SIMULATOR_DOCUMENTATION.md) — Original single-file mathematical derivations and astrophysical formulas.

### Architecture Diagrams (`docs/diagrams/`)

- [system-architecture.svg](docs/diagrams/system-architecture.svg) — Full-stack monorepo & deployment topology
- [cloud-deployment.svg](docs/diagrams/cloud-deployment.svg) — Google Cloud deployment topology (Firebase Hosting, Cloud Run, Direct VPC Egress & Always-Free `e2-micro` PostgreSQL 16)
- [gamification-loop.svg](docs/diagrams/gamification-loop.svg) — Phases 1A–1D save, scan, economy & Cell Stage loop
- [fog-and-rls-flow.svg](docs/diagrams/fog-and-rls-flow.svg) — Competitive Fog-of-War & PostgreSQL 16 `FORCE RLS` pipeline
- [schema-erd-0011-0014.svg](docs/diagrams/schema-erd-0011-0014.svg) — Visual ERD for migrations `0011`–`0014`
