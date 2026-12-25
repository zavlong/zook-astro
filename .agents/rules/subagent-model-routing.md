# Subagent & Model Routing Strategy

**Forbidden in swarms and subagents:** NEVER use **Gemini Hydrogen** (`gemini-4-hydrogen-*`) or **Gemini Carbon** (`gemini-4-carbon-*`).

Always optimize model usage across all chats and swarms by routing strictly between **Gemini Neon**, **Gemini Helium**, and **Claude Opus (UI Design Only)**:

- **Gemini Helium (`gemini-helium-high`) — UI Rollout, Refactors, Boilerplate, Lookups & QA**:
  - Use `gemini-helium-high` for all bulk UI implementation after design scaffolding is set, layout/CSS/Tailwind styling, modal/drawer/panel wiring, `<= 500`-line file decomposition, strangler cutovers, dead-code removal, codebase searches, and build/test QA grunt work.

- **Gemini Neon (`gemini-4-neon-high`) — Heavy Math, WebGPU/TSL, Go Backend & Security/RLS**:
  - Use `gemini-4-neon-high` for astrophysics engines, orbital mechanics, golden parity ports, WebGPU/TSL (`three/webgpu` + `three/tsl`) shader architecture, multi-tenant Postgres RLS/auth security, Go vertical backend modules, and complex multi-system debugging.

- **Claude Opus (`claude-opus-5-5-high`) — UI Design Systems & Scaffold ONLY**:
  - Opus may be used strictly for initial visual design systems, typography/token foundations, shared UI primitives, and reference layout scaffolds.
  - Once the design scaffold is merged, hand off all remaining UI grunt work immediately to **Gemini Helium (`gemini-helium-high`)** (or **Gemini Neon (`gemini-4-neon-high`)** for complex shader/architecture pieces).
  - Only fall back in-place from Opus to **Gemini Neon (`gemini-4-neon-high`)** if Opus runs out of quota.
