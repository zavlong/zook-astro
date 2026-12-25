# Zook Astro — Precision Observatory Design System

> Stage 4A spec. Audience: Stage 4B workers rolling the system out across `galaxy/`, `sector/`,
> `stargen/`, `surface/`, `architect/`, `celldesigner/` and Admin HQ rooms.
> Source of truth: [`tokens.css`](../frontend/src/styles/tokens.css), [`index.css`](../frontend/src/index.css),
> [`components/ui/`](../frontend/src/components/ui/index.ts), [`components/shell/`](../frontend/src/components/shell/index.ts).

## 1. Character

A scientific instrument, not a game launcher. Think JWST telemetry consoles, Leica product pages,
Linear / Cron restraint: **obsidian & graphite surfaces, hairline structure, one warm signal color,
optical typography, tabular numbers.** The 3D scene is always the hero; chrome recedes.

### Anti-"AI-slop" rules (hard requirements — reviewers reject PRs that break them)

| ❌ Never | ✅ Instead |
| --- | --- |
| Rainbow / neon gradients (`from-cyan-500 via-indigo-600 to-purple-600`), gradient text | Solid `bg-ink` primary buttons, `text-ink` headings. One accent: `--zk-accent` (sodium amber). |
| Colored glows (`shadow-cyan-500/30`, `drop-shadow` halos, `animate-pulse` on decorative icons) | `--zk-shadow-2/3` (neutral drop + 1px inner highlight). Pulse only live-status dots. |
| Card-inside-card-inside-card | Max **one** surface level over a stage. Group inside a panel with hairlines (`border-line`, `divide-line`) and whitespace. |
| Emoji as icons (☀️🪐📜), ALL-CAPS paragraphs, `✦` sparkles | `lucide-react` 14–16px icons; uppercase only for `.zk-label` micro-labels. |
| Raw Tailwind palette (`slate-900`, `cyan-400`, `#38bdf8`) in new code | Semantic utilities: `bg-surface-1`, `text-ink-2`, `border-line`, `text-accent` … |
| `font-black` / 900 weights, `tracking-widest` everywhere | 400–600 weights; display headlines in Instrument Serif. |
| Blocking full-screen modals for parameters | Non-blocking `GlassDrawer`. `Dialog` only for auth / confirm / destructive. |
| Marketing copy inside tools ("Sensational!", "MISSION CONTROL //") | Plain, precise labels with units. |

## 2. Color tokens

All semantic tokens are `light-dark()` pairs with `@media (prefers-color-scheme)` fallback.
Use the **Tailwind utility** column; use the CSS var only in inline styles / canvas code.

| Role | CSS var | Tailwind | Dark | Light |
| --- | --- | --- | --- | --- |
| Page canvas | `--zk-canvas` | `bg-canvas` | `#08090b` | `#f4f3ef` |
| Structural panel | `--zk-surface-1` | `bg-surface-1` | `#0f1013` | `#fbfaf7` |
| Raised control | `--zk-surface-2` | `bg-surface-2` | `#15161a` | `#ffffff` |
| Hover / inset / selected | `--zk-surface-3` | `bg-surface-3` | `#1c1e23` | `#ecebe6` |
| Glass over 3D | `--zk-overlay` | `bg-overlay` / `.zk-overlay-panel` | 80% obsidian | 86% paper |
| Hairline | `--zk-line` | `border-line`, `divide-line` | white 7% | ink 9% |
| Strong hairline | `--zk-line-strong` | `border-line-strong` | white 13% | ink 16% |
| Primary text | `--zk-text` | `text-ink` / `bg-ink` | `#ecedee` | `#17181b` |
| Secondary text | `--zk-text-2` | `text-ink-2` | `#a3a6ad` | `#52555c` |
| Tertiary / labels | `--zk-text-3` | `text-ink-3` | `#6c7079` | `#858891` |
| Signal accent | `--zk-accent` | `text-accent`, `bg-accent`, `border-accent` | `#e3a849` | `#a5640c` |
| Accent wash | `--zk-accent-soft` | `bg-accent-soft` | amber 12% | amber 10% |
| Data / info | `--zk-signal` | `text-signal` | `#8db7dc` | `#2f6f9f` |
| Status | `--zk-ok/warn/danger` | `text-ok`, `bg-danger/10` … | | |

**Accent budget:** at most one accent element per viewport region — the current pipeline stage,
the selected item, focus rings, a live value. Opacity modifiers work (`bg-signal/12`).

**Scientific color is exempt.** Stellar blackbody colors, biome palettes, heatmaps and spectral
classes keep their physically meaningful hues *inside the canvas / data viz*. Chrome around them
stays neutral.

## 3. Theme mechanism

- `index.html`: `<meta name="color-scheme" content="light dark">` + 1-line inline script that
  applies `localStorage['color-scheme']` before paint (no FOUC).
- `tokens.css`: `:root { color-scheme: light dark }` and
  `:root:has(> head > meta[name="color-scheme"][content="dark"|"light"])` overrides.
- JS API: `useColorScheme()` / `setColorSchemePreference()` in `core/utils/colorScheme.ts`.
  UI: `shell/AppearanceToggle` (System · Dark · Light; "System" shows the current resolution).
- **Optical stage rule:** everything under `.zk-stage` (the AppShell viewport) and any
  `.zk-night` element is forced `color-scheme: dark`. 3D viewports always render on a night sky;
  CommandBar, Dialogs, Toasts and **Admin HQ follow the user theme**. Tokens re-resolve automatically
  — never hardcode a dark hex inside a stage "because it's always dark".
- Never toggle a `.dark` class; never read `matchMedia` to style.

## 4. Typography

| Use | Family | Utility | Size / weight |
| --- | --- | --- | --- |
| UI text | Instrument Sans | `font-sans` (default) | 13px base, 400/500/600 |
| Editorial display (home hero, Admin room titles) | Instrument Serif | `font-display` | 34–84px, 400, italic for emphasis |
| Telemetry, IDs, coordinates, kbd | JetBrains Mono | `font-mono` or `.zk-num` | 10–13px |

- **Every physical quantity** renders with `.zk-num` (tabular, slashed zero) — values never jitter
  while sliders move. Units are lighter: `<TelemetryStat value="5.78" unit="kK" />`.
- `.zk-label` = 10px mono uppercase 0.08em `text-ink-3`: section heads, stat labels, eyebrows.
- Scale: 10 · 11 · 12 · 13 · 15 · 17 · 26 · 34 · clamp(44–84). Body copy max ~70ch.
- Use real glyphs: `−` (minus), `×`, `°`, `′`, `″`, `⊙`, superscripts `10⁵`.

## 5. Spacing, radius, elevation, motion

- 4px grid. Panel padding 16px (`p-4`), drawer gutters 16px, toolbar inner 4px (`p-1`).
- Radius: `rounded-xs` 4 (chips, kbd) · `rounded-sm` 6 (buttons, inputs) · `rounded-md` 10
  (panels, popovers) · `rounded-lg` 14 (dialogs). No `rounded-2xl/3xl` pills-on-cards.
- Elevation: `shadow-zk-1` (segmented thumb) · `shadow-zk-2` (floating HUD) · `shadow-zk-3`
  (popover, dialog, toast). Nothing else.
- Motion: `--zk-dur-1/2/3` = 120/220/360ms, `--zk-ease`. Animate `transform`/`opacity` only.
  `prefers-reduced-motion` collapses all durations globally (index.css).
- Control heights: 24 (`xs`) · 28 (`sm`, toolbars/CommandBar) · 32 (`md`, forms) · 40 (`lg`, hero CTAs).

## 6. Primitive catalog (`import { … } from '../ui'`)

| Primitive | Use for | Notes |
| --- | --- | --- |
| `Button` | all actions | `variant`: `primary` (1 per region) · `secondary` · `ghost` (toolbars) · `accent` (rare, live/commit) · `danger`. `iconOnly` needs `aria-label`. `aria-pressed` styles toggles. `kbd="G"` hint. |
| `Badge` | status, enums, roles | `tone` + `variant="outline"/"soft"`, `dot`. Never as a button. |
| `TelemetryStat` | any labelled number | `size` sm/md/lg, `tone`, `hint` for uncertainty/source. |
| `SyncStatusPill` | cloud state | `synced · syncing · offline · error · local`. |
| `GlassDrawer` | parameters, inspectors, support | non-blocking, see §8. |
| `CommandBar`, `CommandBarDivider`, `CommandBarLabel` | the one top bar | Only AppShell / AdminLayout render it. |
| `BreadcrumbTrail` | ordered stage paths | `status: complete/current/upcoming`, `index="01"`. |
| `Tabs` | view/filter switching | `segmented` (toolbars, drawers) or `underline` (pages). Roving ←/→ focus. |
| `Select` | enum choice ≥ 4 options | native `<select>` — keeps platform pickers. |
| `Slider` | continuous params | label + tabular readout + `unit`; use `onCommit` for expensive regenerations. |
| `TextField` | text / textarea | `label` required, `hint`, `error`. |
| `Dialog` | auth, confirm, destructive | native `<dialog>.showModal()`; Esc / click-outside; `dismissible={false}` for forced choices. |
| `toast()` + `ToastViewport` | async results | `toast({ tone: 'ok', title })`. Viewport already mounted by shells. |
| `EmptyState` | no data / no access | `size="inline"` in drawers, `"page"` in rooms. |
| `Popover`, `PopoverItem` | menus, switchers | light-dismiss, Esc. Don't place inside `overflow-hidden`. |
| `HelpPopover` | contextual "?" | short copy + `actions` (e.g. start a tour). |

Legacy domain panels (`SectorControls`, `StellarInspector`, `PlanetDossier`, `GenerationLoadingOverlay`,
`AppErrorBoundary`, `Header`) still compile unchanged; `Header` is no longer mounted (superseded by
`AppCommandBar`) and may be deleted once nothing imports it.

## 7. Spatial HUD layout zones (non-collision contract)

Inside `.zk-stage` (full width × `100vh − 44px`), every module places floating UI **only** in these
zones. Inset = `var(--zk-hud-inset)` (12px). Toolbar height = `var(--zk-toolbar-h)` (40px).

```
┌──────────────────────────── CommandBar 44px (AppShell) ─────────────────────────────┐
├─ L-DRAWER ─┬──────────── TOP-CENTER: view toolbar (filters, modes) ───┬─ R-DRAWER ─┤
│ params     │                                                          │ inspector  │
│ 340px max  │                  3D SCENE (unobstructed)                 │ 340px max  │
│            │                                                          │ / support  │
│            ├── BOTTOM-LEFT: legend / scale bar ─┬─ BOTTOM-RIGHT: camera / zoom ──┤│
└────────────┴─────────────── BOTTOM-CENTER: primary action toolbar ──────────────┴┘
```

Rules:

1. **Top-right corner is reserved** (cinema exit capsule lives there when chrome is hidden). No
   module UI in the top 56px of the right edge except a right drawer.
2. Toolbars are single-row `zk-overlay-panel p-1 flex items-center gap-1` with `sm` ghost buttons.
   They must **never wrap**: set `max-w-[calc(100%-2*var(--zk-drawer-w)-48px)]` when both drawers can
   be open, overflow extra actions into a `Popover` "More" menu, and hide labels below `lg`
   (`<span className="hidden lg:inline">`). Never `flex-wrap` a toolbar.
3. Drawers start at `top: inset` and end at `bottom: inset + toolbar-h + 8px` when a bottom toolbar
   exists (`<GlassDrawer offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)" />`).
   Bottom-center toolbars then shift inward via `left/right: calc(var(--zk-drawer-w) + 24px)`.
4. No module renders its own top header / title bar / "Back to Home" button — navigation is the
   CommandBar pipeline. Module titles, if needed, go into the drawer `eyebrow`.
5. Everything floating honors `showUI`: when `false` (cinema), render **nothing** but the canvas.
6. Z-order: canvas 0 · HUD toolbars 20 · drawers 30 · support drawer 40 · CommandBar/popovers 40–50 ·
   toasts 70 · tour 80 · `<dialog>` top layer.

## 8. Drawer pattern — replacing blocking parameter modals

`GalaxyParametersModal`, `SectorParametersModal`, `PreProgramStarModal` (and any `fixed inset-0`
overlay with a form) become **live, collapsible drawers**: the scene re-renders while you edit.

```tsx
const [paramsOpen, setParamsOpen] = useState(true);
<GlassDrawer
  side="left" eyebrow="Stage 01 · Galaxy" title="Galaxy parameters"
  open={showUI && paramsOpen} onOpenChange={setParamsOpen}
  showHandle={showUI}                       // slim edge tab to re-open
  footer={<><Button variant="ghost" onClick={reset}>Reset</Button>
            <Button variant="primary" className="ml-auto" onClick={regenerate}>Regenerate</Button></>}
>
  <div className="flex flex-col gap-5">
    <section className="flex flex-col gap-3">
      <h3 className="zk-label">Structure</h3>
      <Slider label="Arms" min={2} max={6} value={arms} onChange={setArms} onCommit={regenerate} />
      <Select label="Morphology" options={…} value={m} onChange={setM} />
    </section>
    <section className="flex flex-col gap-3 pt-4 border-t border-line">…</section>
  </div>
</GlassDrawer>
```

- Sections inside a drawer are separated by `border-t border-line` — **not** nested panels.
- Cheap params update live (`onChange`); expensive ones regenerate on `onCommit` or a footer button.
- Esc collapses the drawer when focus is inside; collapsed drawers are `inert`.
- Parent must be `relative overflow-hidden` (the `.zk-stage` already is).

## 9. Shell, cinema mode & navigation

- `AppShell` owns: `AppCommandBar` (brand · pipeline `Galaxy › Sector › Star System › Surface` ·
  sandboxes `3D Sim · Architect · Cell` · LobbySwitcher · SyncStatusPill · Need help? · Help ·
  Appearance · Cinema · Account), `SupportDrawer`, `AuthModal`, `SpotlightTour`, `ToastViewport`.
- `showUI` **defaults to `true`**. `U`/`H` toggles cinema mode; `Esc` always exits it. Cinema keeps
  only the "Exit cinema · U" capsule (top-right, 55% opacity until hover).
- Modules trigger shell surfaces without props via `shellCommands` (`shell/shellEvents.ts`):
  `shellCommands.openSupport('Galaxy froze')`, `.startTour('galaxy-gen')`, `.openAuth()`, `.setCinema(true)`.
- Pipeline zoom-out from the CommandBar reuses the cinematic return transitions in `App.tsx`.

## 10. Admin HQ operator aesthetic (`components/admin/`)

- Route: `/admin`, rooms by hash (`/admin#tickets`) so deep links survive the relative asset base.
  `AdminLayout` adds `<meta name="robots" content="noindex, nofollow">` while mounted.
- Theme-aware (no `.zk-stage`), opaque surfaces only — **no glass, no 3D, no blur**.
- Layout: 248px `bg-surface-1` sidebar (5 groups / 11 rooms from `adminRooms.ts`, role locks) +
  44px header (breadcrumb, role `Badge`, appearance, account) + content `max-w-[1200px] px-8 py-7`.
- Room header: `.zk-label` group → `font-display` 34px title → 13px `text-ink-2` summary → hairline.
- Data tables: `w-full text-[13px]`, header row `.zk-label` with `border-b border-line`, rows
  `h-10 border-b border-line hover:bg-surface-3/50`, numbers right-aligned `.zk-num`, status via
  `Badge`, row actions as `ghost xs` buttons revealed on row hover. No zebra stripes, no card grids
  for tabular data. KPI rows: `grid grid-cols-4 divide-x divide-line zk-panel` of `TelemetryStat size="lg"`.
- Wire rooms via `renderRoom={(room) => room.id === 'tickets' ? <TicketsRoom/> : null}`; every
  room's backing endpoints are listed in `adminRooms.ts`.

## 11. Full-bleed viewport rules

- 3D modules fill the stage edge-to-edge: no outer padding, no rounded frame, no border.
- **PlanetarySurface** is the most immersive view: the planet canvas must be `absolute inset-0` of the
  stage; its scrollable dossier/analysis content goes in a right `GlassDrawer` (420px) — never a
  page that scrolls the globe away. Biome/legend keys use the BOTTOM-LEFT zone.
- Loading: reuse `GenerationLoadingOverlay` centered over the stage with `accentColor="#e3a849"`.

## 12. Help & walkthroughs (`core/help/`)

- `HELP_TOPICS[mode]` feeds the CommandBar "?" popover (summary + shortcuts + walkthrough button).
- Register a module tour once at module load and tag targets:

```ts
registerHelpTour({ id: 'galaxy-gen', title: 'Galaxy map', steps: [
  { id: 'params', target: '[data-tour="galaxy-params"]', title: 'Shape the galaxy', body: '…' },
  { id: 'select', target: '[data-tour="galaxy-canvas"]', title: 'Pick a sector', body: '…' },
]});
```

- Steps whose target is hidden fall back to a centered card. Keep bodies ≤ 2 sentences.

## 13. GPU backend status slot (WebGPU migration)

Reserved for `fe-webgpu-core`: a `Badge` in the stage BOTTOM-RIGHT zone (or drawer footer) —
`<Badge tone="ok" dot>WebGPU</Badge>` / `<Badge tone="warn" dot>WebGL2</Badge>`, shown only when
`showUI`. Do not put it in the CommandBar.

## 14. Stage 4B migration checklist (per module)

1. Delete module-level headers, "Home"/"Back" buttons and `Show UI` toggles; rely on CommandBar.
2. Replace blocking param modals with `GlassDrawer` (§8); keep inspectors as right drawers.
3. Collapse toolbars into single-row overlay toolbars in the zones of §7; verify at 1280×800 and
   1440×900 with both drawers open — nothing wraps, clips or overlaps.
4. Swap legacy classes: `bg-slate-950/90`→`bg-overlay`, `bg-slate-900`→`bg-surface-2`,
   `border-slate-800`→`border-line`, `text-slate-400`→`text-ink-2`, `text-slate-500`→`text-ink-3`,
   `text-white`→`text-ink`, `cyan-*/sky-*` accents→`text-accent` or neutral, `glass-hud`→`zk-overlay-panel`.
5. Remove gradients, glows, emoji, `font-black`, `uppercase tracking-widest` paragraphs.
6. Numbers → `TelemetryStat` / `.zk-num`; buttons → `Button`; ranges → `Slider`; selects → `Select`.
7. Add `data-tour` targets + `registerHelpTour` for the module.
8. Keep files ≤ 450 lines; `npm run typecheck && npm test && npm run build` green.
