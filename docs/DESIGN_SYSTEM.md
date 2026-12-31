# Zook Astro — Astrogation Bridge Design System

> Current spec (Wave 1 AAA + Phases 1A–1D Gamification & Persistence UI suites).
> Source of truth: [`tokens.css`](../frontend/src/styles/tokens.css), [`index.css`](../frontend/src/index.css),
> [`components/ui/`](../frontend/src/components/ui/index.ts), [`components/shell/`](../frontend/src/components/shell/index.ts).

## 1. Character

A $200M space-sim bridge, not a docs site: *Star Citizen* ARK Starmap × *Elite Dangerous* × *NASA Eyes* ×
*VisionOS* smoked glass. **Full-bleed 3D is the hero; chrome is translucent smoked-obsidian glass with a
specular top edge, luminous rims, Solar Amber for intent and Ice Cyan for telemetry.**

| ❌ Never | ✅ Instead |
| --- | --- |
| Flat opaque gray boxes over a stage (`bg-surface-1` drawers, `#0d0f13` cards) | `.zk-overlay-panel` / `GlassDrawer` spatial glass (`--zk-glass` + blur 24px + saturate 175%). |
| Purple/pink neon, rainbow gradients, gradient text | Two optics only: **Solar Amber** `--zk-solar #f5b84c` (CTAs, current stage, focal beacons) and **Ice Cyan** `--zk-ice #58c4ff` (telemetry, reticles, hairlines). |
| Blog serif / italic display type | `font-display` = Space Grotesk (uppercase hero caps, drawer titles), `font-sans` = Plus Jakarta Sans, `font-mono`/`.zk-num` = JetBrains Mono. |
| Flat white primary buttons | `Button variant="primary"` = luminous `.zk-btn-solar`. |
| Card-in-card-in-card, glass on glass | One glass level over a stage. Group inside with hairlines (`border-line`) / `.zk-hairline-glow`. |
| Random glows everywhere | Glow is semantic: solar glow = primary/current; cyan glow = live/focused; status dots glow in their tone. |
| 3D squeezed between static side columns | Canvas `absolute inset-0`; controls in collapsible `GlassDrawer`s (see `shell/Sector3DStage.tsx`). |
| Emoji icons, marketing copy in tools | `lucide-react` 14–16px; precise labels with units. |

## 2. Tokens

All semantic colors are `light-dark()` pairs (+ `@media` fallback). Use the **Tailwind** column; CSS vars only in inline styles / canvas.

| Role | CSS var | Tailwind | Dark | Light |
| --- | --- | --- | --- | --- |
| Canvas | `--zk-canvas` | `bg-canvas` | `#03060d` | `#eef2f7` |
| Opaque panels (admin) | `--zk-surface-1..3` | `bg-surface-1..3` | `#080d17 / #0d1421 / #141d2d` | paper whites |
| Spatial glass | `--zk-glass` (= `--zk-overlay`) | `bg-glass`, `.zk-overlay-panel` | `rgb(7 11 20 / .62)` | `rgb(246 248 252 / .7)` |
| Dense glass (flyouts) | `--zk-glass-strong` | `.zk-glass-strong` | 88% obsidian | 92% paper |
| Luminous rim | `--zk-rim` | `border-rim` | `rgb(148 197 255 / .14)` | navy 14% |
| Specular edge | `--zk-spec` | `shadow-[inset_0_1px_0_var(--zk-spec)]` | white 16% | white 95% |
| Ambient shade | `--zk-shade` | used by `shadow-zk-*` | black 55% | navy 16% |
| Control fills | `--zk-fill-1/2/3` | `bg-fill-1` rest · `bg-fill-2` hover · `bg-fill-3` selected | cyan-tinted 5/9/14% | navy 4/8% · white |
| Hairlines | `--zk-line`, `--zk-line-strong` | `border-line(-strong)` | cyan 8/15% | navy 10/18% |
| Text | `--zk-text/-2/-3` | `text-ink`, `text-ink-2`, `text-ink-3` | `#eaf1fb #a2b2c8 #66778f` | `#0a1220 #3f4d63 #75839a` |
| Solar accent | `--zk-accent` | `text-accent`, `bg-accent-soft`, `border-accent/40` | `#f5b84c` | `#b56d00` |
| Ice telemetry | `--zk-signal` | `text-signal`, `bg-signal/12` | `#58c4ff` | `#0a7cc2` |
| Status | `--zk-ok/warn/danger` | `text-ok` … | `#4fd6a2 #f5b84c #ff5d6e` | |
| Fixed optics | `--zk-solar(-hi/-lo/-ink)`, `--zk-ice` | `text-solar`, `text-ice`, `shadow-glow-solar`, `shadow-glow-ice` | scheme-independent | |

Elevation: `shadow-zk-1/2/3` = specular inset + ambient drop (re-resolves per scheme). Radius: xs 4 · sm 7 · md 12 · lg 16.
Motion: `--zk-dur-1/2/3` 120/220/380ms, `--zk-ease`, `--zk-ease-out` (drawers, hover lifts). Animate transform/opacity only.

**Scientific color is exempt** inside canvases/data-viz (blackbody, biomes, heatmaps).

## 3. Theme mechanism (unchanged contract)

- `index.html` FOUC script applies `localStorage['color-scheme']` to `<meta name="color-scheme">` before paint.
- `.zk-stage` (AppShell viewport) and `.zk-night` force `color-scheme: dark` — 3D is always night. The CommandBar,
  Dialogs, Toasts and Admin HQ follow the user theme (light mode = crisp daylight flight deck glass).
- Never toggle a `.dark` class; never hardcode a dark hex inside a stage.

## 4. Typography

| Use | Family | Utility |
| --- | --- | --- |
| Hero / display caps, drawer & dialog titles, h1–h3 | Space Grotesk 300–700 | `font-display`, `.zk-display-caps` |
| UI text (13px base) | Plus Jakarta Sans 400–700 | `font-sans` (default) |
| Telemetry, coordinates, IDs, kbd, labels | JetBrains Mono | `font-mono`, `.zk-num`, `.zk-label` |

- Every physical quantity uses `.zk-num` / `TelemetryStat`. `.zk-label` = 10px mono caps 0.1em.
- Hero lockup: `uppercase font-semibold leading-[0.9] tracking-[-0.035em]` + a solar period. Stage labels: 11.5px caps 0.09em.

## 5. Utility classes (Wave 2 toolkit, `index.css`)

| Class | Use |
| --- | --- |
| `.zk-overlay-panel` (alias `.zk-glass`) | Any floating HUD surface over a stage: toolbars, legends, cards. |
| `.zk-glass-strong` | Popovers, dialogs, toasts (text-dense). |
| `.zk-hud-pill` | Capsule readouts: coordinates, status, small toggles. |
| `.zk-corner-ticks` (+ `.zk-corner-ticks-solar`) | 8px viewfinder brackets on focal cards / drawers (`--zk-tick`, `--zk-tick-c` tunable). |
| `.zk-btn-solar` | Luminous amber CTA (already used by `Button variant="primary"`). |
| `.zk-vignette` | `absolute inset-0` cinematic edge vignette; centre stays clear. Put right above the canvas. |
| `.zk-hairline-glow` | 1px ice gradient separator (section/header bottoms). |
| `.zk-beacon` | Slow pulse for live dots only. |
| `.zk-drawer-embed` | Wrapper that strips legacy `.zk-panel` chrome when a legacy panel is mounted in a `GlassDrawer`. |

## 6. Primitive catalog (`import { … } from '../ui'`) — APIs unchanged

| Primitive | Notes |
| --- | --- |
| `Button` | `primary` solar CTA (1 per region) · `secondary` frosted glass · `ghost` toolbar (`aria-pressed` = cyan rim) · `accent` ice-cyan live/commit · `danger`. `lg` = 44px display caps hero CTA. |
| `Badge` | `tone` + `outline`/`soft`; `dot` glows in tone. |
| `TelemetryStat` | cyan reticle tick on label; `tone="accent"` glows. |
| `SyncStatusPill` | mono caps capsule with glowing dot. |
| `GlassDrawer` | smoked glass on a backing layer (fixed children escape), corner ticks, cyan eyebrow, display title, amber edge handle. |
| `CommandBar` | 52px glass deck; glass on a backing layer so deck popovers keep real blur. |
| `BreadcrumbTrail` | new optional `meta` (scale micro-label); current = solar beam on the deck's bottom edge. |
| `Tabs` | segmented: inset glass track, selected = `bg-fill-3` + amber rim; underline: solar beam. |
| `Select`, `TextField` | glass fields, cyan focus glow. |
| `Slider` | ice→solar filled beam, illuminated solar thumb, boxed readout. |
| `Dialog`, `Popover`, `HelpPopover`, `Toast`, `EmptyState` | `.zk-glass-strong`; toast has a glowing tone beam; empty state uses a reticle icon. |

## 7. Spatial HUD layout zones (non-collision contract)

Inside `.zk-stage` (`100vh − 52px`), floating UI lives **only** in these zones. Inset `--zk-hud-inset` 12px, toolbar 40px.

```
┌──────────────────────────── CommandBar 52px (AppShell) ─────────────────────────────┐
├─ L-DRAWER ─┬──────────── TOP-CENTER: view toolbar (filters, modes) ───┬─ R-DRAWER ─┤
│ params     │                  3D SCENE (full-bleed, inset-0)          │ inspector  │
│ 340px      ├── BOTTOM-LEFT: legend / scale ─┬─ BOTTOM-RIGHT: camera / GPU badge ─┤ 340–420px │
└────────────┴─────────────── BOTTOM-CENTER: primary action toolbar ──────────────┴───────────┘
```

1. Top-right 56px reserved (cinema exit capsule). 2. Toolbars are single-row `zk-overlay-panel p-1`, never wrap;
   **center them between open drawers** by animating `left/right` insets (reference: `Sector3DStage.tsx`).
3. Drawers clear bottom toolbars via `offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"`.
4. No module headers / Back buttons — navigation is the deck. 5. Everything floating honors `showUI`.
6. Z-order: canvas 0 · vignette 0 · toolbars 20 · drawers 30 · support 40 · deck/popovers 40–50 · toasts 70 · tour 80 · dialog top layer.

**Home exception:** AppShell floats the deck (`zk-night`, absolute) over the full-viewport Milky Way; ShowcaseHome pads by `--zk-commandbar-h`.

## 8. Full-bleed stage recipe (Wave 2 must follow)

```tsx
<main className="relative w-full h-full overflow-hidden">
  <div className="absolute inset-0"><Canvas3D /></div>
  <div aria-hidden className="zk-vignette opacity-70" />
  {showUI && <TopCenterToolbar style={{ left: leftInset, right: rightInset }} />}
  <GlassDrawer side="left" eyebrow="Stage 01 · Galaxy" title="Parameters"
    open={showUI && paramsOpen} onOpenChange={setParamsOpen} showHandle={showUI}
    footer={<Button variant="primary" className="ml-auto">Regenerate</Button>}>…</GlassDrawer>
  <GlassDrawer side="right" width={360} eyebrow="Inspector" title={name} …>…</GlassDrawer>
</main>
```

- Legacy `.zk-panel` components inside a drawer: `bodyClassName="!p-0 !overflow-hidden flex flex-col"` + `<div className="zk-drawer-embed flex-1 min-h-0 flex flex-col [&>aside]:flex-1">`.
- Sections inside drawers separate with `border-t border-line`; cheap params live, expensive on `onCommit`/footer.
- Loading overlays: `GenerationLoadingOverlay accentColor="#f5b84c"`.

## 9. Shell & navigation

- `AppCommandBar`: brand reticle · `01 GALAXY 10⁵ ly › 02 SECTOR 10² ly › 03 STAR SYSTEM 10² AU › 04 SURFACE 10³ km`
  (meta from `navigation.ts`) · Sandboxes segmented group `3D Sim · Architect · Cell` (inline ≥1400px, popover below) ·
  Lobby · Sync · Need help? · Help · Appearance · Cinema · Account.
- Cinema (`U`/`H`, `Esc` exits) leaves a single `.zk-hud-pill` exit capsule. `shellCommands.*` unchanged.

## 10. Admin HQ

Theme-aware, opaque `zk-panel` surfaces (no glass, no 3D). Room titles `font-display` 30–34px; tables `.zk-label` headers,
`.zk-num` right-aligned numbers, `Badge` status. KPI rows: `TelemetryStat size="lg"`.

## 11. Wave 2 rollout checklist (per module)

1. Make the canvas `absolute inset-0`; delete static side columns / resizable column layouts.
2. Move params/inspectors into `GlassDrawer`s (§8); toolbars to §7 zones, centered between drawers.
3. Swap legacy chrome: `bg-slate-*`/`bg-surface-1` over stage → `zk-overlay-panel`; `border-slate-*` → `border-rim`/`border-line`;
   `text-slate-400` → `text-ink-2`; `cyan-*`/`sky-*` → `text-signal`; amber/yellow CTAs → `Button variant="primary"`; `glass-hud` → `zk-overlay-panel`.
4. Headings → `font-display`; numbers → `TelemetryStat`/`.zk-num`; ranges → `Slider`; enums → `Select`/`Tabs`.
5. Add `zk-vignette` over every 3D canvas; `zk-corner-ticks` only on the 1–2 focal surfaces per view.
6. Verify 1280×800 and 1440×900, both drawers open, dark + light: nothing wraps, clips or overlaps.
7. Files ≤ 450 lines; `npm run typecheck && npm test && npm run build` green.

## 12. Phases 1A–1D Spatial-Glass UI Suites

All new progression, persistence, economy, and launcher components reuse the smoked-obsidian tokens and primitives above:

| Suite / Component | Path | Role |
| :--- | :--- | :--- |
| **Campaign & Launcher** | `frontend/src/components/campaign/` | `CampaignManagerModal`, `CampaignCheckpointPanel`, `CampaignPromotePanel`, `CampaignSavesTab`, `NewGameLauncherModal`, `DiscoveredPlanetPicker`, `InviteCodePill`, `CampaignStageBadge`. |
| **Progression & Codex** | `frontend/src/components/progression/` | `CodexModal` (7 wrapping tabs), `ExplorerProfileHeader`, `AchievementsGrid`, `CodexEntryGrid`, `CodexShowcaseTab`, `CodexShowcaseContainer`, `CodexLeaderboard`, `RarityBadge`, `FirstDiscovererBadge`. |
| **Economy & Turns** | `frontend/src/components/economy/` | `EmpireTreasuryBar` (6-resource stockpile + signed annual deltas + breakdown popover) and `StardateTurnControl` (`Advance Year` / `Ready` + timer + Turn History popover). |
| **Surface Field Tools** | `frontend/src/components/stargen/surface/field/` | `SurfaceFieldScanner`, `SurfaceBookmarksDrawer`, `SurfaceDiscoveryLog`, `SurfaceFieldOverlay`, and `useSurfacePersistence` (offset cleanly below toggle pills). |
| **Fog & Diplomacy Intel** | `frontend/src/components/sector/panels/` | `FoggedSystemCard`, `SystemSurveyBadges`, and `DiplomacyIntelPanel` (`Star Charts`, `Active Sensors`, Federation auto-lock, War lock). |
| **Cell Stage & Unlocks** | `frontend/src/components/celldesigner/` | `CellStageStatusBar`, `CellUnlockBadges` (7 unlock rules), and `useCellStagePersistence`. |
| **Shell Hosts** | `frontend/src/components/shell/` | `CampaignManagerHost`, `CodexModalHost`, `NewGameLauncherHost`, upgraded `LobbySwitcher` (backed by `CampaignContext`). |
