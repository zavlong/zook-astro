# Agent Instructions for Zook Astro

## Subagent & Model Routing Strategy (Neon + Helium + Opus Design Only)
**Forbidden in swarms and subagents:** NEVER use **Gemini Hydrogen** (`gemini-4-hydrogen-*`) or **Gemini Carbon** (`gemini-4-carbon-*`).

Match every task to the approved model tier:

1. **Gemini Helium (`gemini-helium-high`) — UI Rollout, Refactors, Boilerplate & QA**:
   - **When to use**: UI implementation after design scaffold is set, layout/CSS/Tailwind styling, modal/drawer/panel wiring, `<= 500`-line file decomposition, strangler cutovers, dead-code cleanup, codebase searches, and build/test QA grunt work.
   - **Action**: Route all routine engineering, bulk UI rollout, and verification workers to **`gemini-helium-high`**.

2. **Gemini Neon (`gemini-4-neon-high`) — Heavy Math, WebGPU/TSL, Go Backend & Security/RLS**:
   - **When to use**: Astrophysics modeling, orbital mechanics, golden parity engines, WebGPU/TSL (`three/webgpu` + `three/tsl`) shader architecture, multi-tenant Postgres RLS/auth security, Go vertical backend modules, complex algorithmic optimization, and tricky multi-system debugging.
   - **Action**: Route all complex backend, math, shader, and security work to **`gemini-4-neon-high`** (also serves as the in-place fallback if Claude Opus quota runs out during UI design).

3. **Claude Opus (`claude-opus-5-5-high`) — UI Design Systems & Scaffold ONLY**:
   - **When to use**: Establishing initial visual design systems, typography/token foundations, shared UI primitives, and reference layout scaffolds so interfaces never look generic.
   - **Handoff & Fallback**: Immediately hand off bulk UI rollout and grunt work to **Gemini Helium (`gemini-helium-high`)** or **Gemini Neon (`gemini-4-neon-high`)** once the scaffold merges. Only fall back from Opus to **Gemini Neon (`gemini-4-neon-high`)** if Opus runs out of quota.

## Modular Architecture & Efficiency Guidelines
- **500-Line File Target**: Keep files focused, modular, and under **~500 lines** whenever logically separable; avoid monolithic multi-thousand-line files.
- **Shared Custom Libraries**: Centralize reusable math (`clamp`, `lerp`, `smoothstep`, `log10`, `hash2`, `hash3`), color conversion (`hexToRgb`, `rgbToHex`), and formatting helpers in `frontend/src/core/math/` and `frontend/src/core/utils/` instead of duplicating inline across components.
- **Pure Domain Modules**: Authoritative simulation, astrophysics, export, and AI proxy logic belongs in `backend-go/` (`internal/engines/`, `internal/modules/`), decoupled from React `.tsx` components.
- **View & Sub-Component Extraction**: Distinct views, sub-panels, and drawers must be extracted into dedicated modular components under `views/`, `panels/`, `modals/`, or `shell/`. (See `.agents/rules/modular-architecture.md`).

## Automatic Git Commits & Pushes
- Upon completing every user request, refactor, or feature update:
  1. Ensure the code compiles cleanly (`npm.cmd run build`).
  2. Stage all modifications (`git add .`).
  3. Create a semantic commit with a clear description (`git commit -m "..."`).
  4. Push to GitHub (`git push origin main`).
  5. Summarize the commit in the user-facing response.

