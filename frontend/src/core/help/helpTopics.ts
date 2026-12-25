/**
 * Help registry: contextual topics per module + spotlight tours across all 8 observatory
 * views and Admin HQ. Steps whose `target` selector is hidden fall back to a centered card.
 */
import type { ActiveAppMode } from '../../types/astrophysics';
import type { HelpTopic, HelpTour } from './types';

const PAGE_KEYS = [
  { keys: ['PgUp'], label: 'Zoom out one pipeline stage' },
  { keys: ['PgDn'], label: 'Zoom into the selection' },
  { keys: ['U'], label: 'Cinema mode (hide all chrome)' },
];

export const HELP_TOPICS: Record<ActiveAppMode, HelpTopic> = {
  home: {
    mode: 'home',
    title: 'Observatory home',
    stage: null,
    summary:
      'Start at the Galaxy and zoom down the 4-stage pipeline — Galaxy, Sector, Star System, Surface — or jump into a specialised sandbox.',
    shortcuts: [
      { keys: ['PgUp'], label: 'Open the Galaxy map' },
      PAGE_KEYS[2],
    ],
    tourId: 'shell',
  },
  'galaxy-gen': {
    mode: 'galaxy-gen',
    title: 'Stage 1 · Galaxy',
    stage: 1,
    summary:
      'A 50×50 sector survey of a procedurally generated spiral galaxy. Tune morphology and metallicity, inspect any sector, then descend into its starfield.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Click'], label: 'Select a galactic sector' },
    ],
    tourId: 'galaxy-gen',
  },
  'sector-hex': {
    mode: 'sector-hex',
    title: 'Stage 2 · Sector',
    stage: 2,
    summary:
      'A 50×50 hex survey of individual star systems, nebulae and empire borders inside one galactic sector. Pick any star to synthesize its planetary hierarchy.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Click'], label: 'Inspect a hex or star system' },
    ],
    tourId: 'sector-hex',
  },
  'stargen-lab': {
    mode: 'stargen-lab',
    title: 'Stage 3 · Star System',
    stage: 3,
    summary:
      'Physically derived star system: IMF multiplicity, protoplanetary disk partitioning, migration, planets and moons. Open any rocky world on its surface.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Click'], label: 'Inspect planet, moon or orbital ring' },
    ],
    tourId: 'stargen-lab',
  },
  'surface-gen': {
    mode: 'surface-gen',
    title: 'Stage 4 · Surface',
    stage: 4,
    summary:
      'Full-bleed planetary surface: plate tectonics, radiative-convective climate, biomes, xenobiology and voxel exploration on a Goldberg tile globe.',
    shortcuts: [
      PAGE_KEYS[0],
      PAGE_KEYS[2],
      { keys: ['Drag'], label: 'Orbit the planetary globe' },
    ],
    tourId: 'surface-gen',
  },
  'sector-3d': {
    mode: 'sector-3d',
    title: '3D Sector Sim',
    stage: null,
    summary:
      'Sandbox: a free-flying 3D volume of evolving stars. Filter spectral classes, scrub stellar evolution and inspect circumstellar habitable zones.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Drag'], label: 'Orbit 3D star cluster' },
    ],
    tourId: 'sector-3d',
  },
  'astro-architect': {
    mode: 'astro-architect',
    title: 'Astro-Architect',
    stage: null,
    summary:
      'Sandbox: hand-build star clusters, hyperlane networks and 4-tier celestial hierarchies, synthesize systems with StarGen and compile Stellaris initializers.',
    shortcuts: [
      PAGE_KEYS[0],
      PAGE_KEYS[2],
      { keys: ['Shift', 'Drag'], label: 'Pan 3D galaxy or orrery camera' },
    ],
    tourId: 'astro-architect',
  },
  'cell-designer': {
    mode: 'cell-designer',
    title: 'Cell Designer',
    stage: null,
    summary:
      'Sandbox: tune membrane chemistry, genetic helices, custom 3D molecules and organelle layouts in water or cryogenic ammonia oceans.',
    shortcuts: [
      { keys: ['W', 'A', 'S', 'D'], label: 'Swim horizontally' },
      { keys: ['R', 'F'], label: 'Ascend or dive in ocean depth' },
      { keys: ['E'], label: 'Flagellar burst dash' },
      PAGE_KEYS[2],
    ],
    tourId: 'cell-designer',
  },
};

export const SHELL_TOUR: HelpTour = {
  id: 'shell',
  title: 'Observatory orientation',
  steps: [
    {
      id: 'welcome',
      title: 'Welcome to the observatory',
      body: 'Zook Astro models a universe at four nested scales. This 30-second tour shows where everything lives.',
    },
    {
      id: 'pipeline',
      target: '[data-tour="pipeline"]',
      title: 'The universe pipeline',
      body: 'Galaxy › Sector › Star System › Surface. Each stage zooms into the selection of the previous one.',
    },
    {
      id: 'sandboxes',
      target: '[data-tour="sandboxes"]',
      title: 'Specialised sandboxes',
      body: 'Free-form tools outside the pipeline: the 3D Sector Sim, Astro-Architect and Cell Designer.',
    },
    {
      id: 'workspace',
      target: '[data-tour="workspace"]',
      title: 'Workspaces & lobbies',
      body: 'Work locally, or switch into a shared multiplayer galaxy using an invite code.',
    },
    {
      id: 'sync',
      target: '[data-tour="sync"]',
      title: 'Cloud sync',
      body: 'Shows whether your worlds are saved to the cloud, syncing, or kept on this device only.',
    },
    {
      id: 'help',
      target: '[data-tour="help"]',
      title: 'Help & support',
      body: 'Context help for the current module lives here. “Need help?” opens a support ticket with scene context.',
    },
    {
      id: 'cinema',
      target: '[data-tour="cinema"]',
      title: 'Cinema mode',
      body: 'Press U to hide every control for screenshots. A small exit capsule stays in the top-right corner.',
    },
  ],
};

const BUILTIN_TOURS: HelpTour[] = [
  SHELL_TOUR,
  {
    id: 'galaxy-gen',
    title: 'Stage 1 · Galaxy',
    steps: [
      {
        id: 'galaxy-params',
        target: '[data-tour="galaxy-params"]',
        title: 'Shape the spiral galaxy',
        body: 'Adjust spiral arms, core bulge, density and metallicity in the left parameter drawer.',
      },
      {
        id: 'galaxy-canvas',
        target: '[data-tour="galaxy-canvas"]',
        title: 'Select any 50×50 sector',
        body: 'Click a region on the galactic disk to inspect its stellar age distribution and open it as a Sector.',
      },
      {
        id: 'galaxy-toolbar',
        target: '[data-tour="galaxy-toolbar"]',
        title: 'Switch survey overlays',
        body: 'Toggle between sector tiles, compact view and empire or age overlays from the top toolbar.',
      },
    ],
  },
  {
    id: 'sector-hex',
    title: 'Stage 2 · Sector',
    steps: [
      {
        id: 'sector-params',
        target: '[data-tour="sector-params"]',
        title: 'Tune sector density & empires',
        body: 'Control star density, nebulae and procedural empire territories from the left drawer.',
      },
      {
        id: 'sector-canvas',
        target: '[data-tour="sector-canvas"]',
        title: 'Explore individual star hexes',
        body: 'Click any star system hex to inspect its spectral composition and launch Stage 3 StarGen.',
      },
    ],
  },
  {
    id: 'stargen-lab',
    title: 'Stage 3 · Star System',
    steps: [
      {
        id: 'stargen-params',
        target: '[data-tour="stargen-params"]',
        title: 'Stellar & disk synthesis',
        body: 'Set system mass, age and [Fe/H] or roll an IMF star system to partition protoplanetary zones.',
      },
      {
        id: 'stargen-toolbar',
        target: '[data-tour="stargen-toolbar"]',
        title: 'Schematic & 3D orrery views',
        body: 'Switch between the orbital schematic, live 3D orrery and colony cityscape views.',
      },
      {
        id: 'stargen-inspector',
        target: '[data-tour="stargen-inspector"]',
        title: 'Planetary dossier & surface launch',
        body: 'Inspect atmospheric chemistry, hydrosphere and launch any rocky world into Stage 4 Surface.',
      },
    ],
  },
  {
    id: 'surface-gen',
    title: 'Stage 4 · Planetary Surface',
    steps: [
      {
        id: 'surface-canvas',
        target: '[data-tour="surface-canvas"]',
        title: 'Full-bleed planetary globe',
        body: 'Drag to orbit the Goldberg tile sphere and inspect continents, oceans, ice caps and biomes.',
      },
      {
        id: 'surface-inspector',
        target: '[data-tour="surface-inspector"]',
        title: 'Climate, xenobiology & voxel explorer',
        body: 'Review radiative-convective climate telemetry, native xenoflora and descend to first-person voxel terrain.',
      },
    ],
  },
  {
    id: 'sector-3d',
    title: '3D Sector Sim',
    steps: [
      {
        id: 'sector3d-canvas',
        target: '[data-tour="sector3d-canvas"]',
        title: 'Free-flying 3D starfield',
        body: 'Orbit and zoom through ~1,000 evolving stars with live habitable-zone shells.',
      },
      {
        id: 'sector3d-controls',
        target: '[data-tour="sector3d-controls"]',
        title: 'Spectral filters & time scrubber',
        body: 'Filter OBAFGKM spectral classes or scrub stellar evolution forward across gigayears.',
      },
    ],
  },
  {
    id: 'astro-architect',
    title: 'Astro-Architect',
    steps: [
      {
        id: 'architect-params',
        target: '[data-tour="architect-params"]',
        title: 'Hierarchy & StarGen bridge',
        body: 'Edit 4-tier stars, planets, moons and sub-moons, or synthesize a physical system directly from StarGen.',
      },
      {
        id: 'architect-toolbar',
        target: '[data-tour="architect-toolbar"]',
        title: 'Galaxy map, orrery & hyperlanes',
        body: 'Switch between Galaxy Cartographer, System Orrery and Linear Track, and place or link star nodes.',
      },
      {
        id: 'architect-canvas',
        target: '[data-tour="architect-canvas"]',
        title: 'Interactive 3D viewport',
        body: 'Click any galaxy node to enter its orrery, or click planets to focus the camera.',
      },
    ],
  },
  {
    id: 'cell-designer',
    title: 'Cell Designer',
    steps: [
      {
        id: 'cell-biochem',
        target: '[data-tour="cell-biochem"]',
        title: 'Solvent & molecular chemistry',
        body: 'Switch between Water and Ammonia oceans, design XNA helices or build custom 3D molecules atom by atom.',
      },
      {
        id: 'cell-canvas',
        target: '[data-tour="cell-canvas"]',
        title: 'Semi-3D ocean survival',
        body: 'Swim with WASD or click-and-hold, dive to thermal vents with R/F and engulf weaker microbes for EP.',
      },
      {
        id: 'cell-evolution',
        target: '[data-tour="cell-evolution"]',
        title: 'Organelle layout & mitosis',
        body: 'Drag organelles onto the cell blueprint and trigger Mitosis once Biomass fills to spawn clones.',
      },
    ],
  },
  {
    id: 'admin-hq',
    title: 'Admin Center HQ',
    steps: [
      {
        id: 'admin-overview',
        title: 'Executive control rooms',
        body: '11 role-gated operator rooms covering live KPIs, 5-column ticket Kanban, AI spend, billing plans and PG 16 health.',
      },
      {
        id: 'admin-vault',
        title: 'AES-256-GCM Vault & Kill-Switches',
        body: 'Super admins manage encrypted provider keys with live connectivity probes and GA/BETA/DISABLED capability switches.',
      },
    ],
  },
];

const tours = new Map<string, HelpTour>(BUILTIN_TOURS.map((t) => [t.id, t]));

export function registerHelpTour(tour: HelpTour): void {
  tours.set(tour.id, tour);
}

export function getHelpTour(id: string | null | undefined): HelpTour | null {
  if (!id) return null;
  return tours.get(id) ?? null;
}

export function getHelpTopic(mode: ActiveAppMode): HelpTopic {
  return HELP_TOPICS[mode];
}
