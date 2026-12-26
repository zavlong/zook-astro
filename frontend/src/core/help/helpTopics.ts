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
    title: 'Home',
    stage: null,
    summary:
      'Start at the Galaxy and zoom through Sector, Star System, and Surface — or open the Cell Designer.',
    shortcuts: [
      { keys: ['PgUp'], label: 'Open the Galaxy map' },
      PAGE_KEYS[2],
    ],
    tourId: 'shell',
  },
  'galaxy-gen': {
    mode: 'galaxy-gen',
    title: 'Galaxy',
    stage: 1,
    summary:
      'A 50×50 grid of sectors across a spiral galaxy. Adjust shape and star mix, click any sector, and open it.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Click'], label: 'Select a sector' },
    ],
    tourId: 'galaxy-gen',
  },
  'sector-hex': {
    mode: 'sector-hex',
    title: 'Sector',
    stage: 2,
    summary:
      'A hex map of star systems, nebulae, and borders inside one sector. Click any star to open its system.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Click'], label: 'Select a star system' },
    ],
    tourId: 'sector-hex',
  },
  'stargen-lab': {
    mode: 'stargen-lab',
    title: 'Star System',
    stage: 3,
    summary:
      'Browse a star system’s stars, orbits, planets, and moons in 2D or 3D. Open any world to visit its surface.',
    shortcuts: [
      ...PAGE_KEYS,
      { keys: ['Click'], label: 'Inspect a planet, moon, or ring' },
    ],
    tourId: 'stargen-lab',
  },
  'surface-gen': {
    mode: 'surface-gen',
    title: 'Surface',
    stage: 4,
    summary:
      'Explore a planet’s map, globe, terrain, oceans, weather, and life up close in overview or first-person.',
    shortcuts: [
      PAGE_KEYS[0],
      PAGE_KEYS[2],
      { keys: ['Drag'], label: 'Orbit or look around' },
    ],
    tourId: 'surface-gen',
  },
  'cell-designer': {
    mode: 'cell-designer',
    title: 'Cell Designer',
    stage: null,
    summary:
      'Design a cell’s membrane, genetics, and organelles and test it in water or ammonia oceans.',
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
  title: 'Quick tour',
  steps: [
    {
      id: 'welcome',
      title: 'Welcome to Zook Astro',
      body: 'Explore a galaxy down to individual worlds. This quick tour shows where everything lives.',
    },
    {
      id: 'pipeline',
      target: '[data-tour="pipeline"]',
      title: 'Four scales',
      body: 'Galaxy › Sector › Star System › Surface. Each view zooms into what you pick in the previous one.',
    },
    {
      id: 'sandboxes',
      target: '[data-tour="sandboxes"]',
      title: 'Cell Designer',
      body: 'A standalone lab for building and testing simple ocean cells.',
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
    title: 'Surface',
    steps: [
      {
        id: 'surface-canvas',
        target: '[data-tour="surface-canvas"]',
        title: 'Planet surface',
        body: 'Switch between map, globe, overview, and first-person views to explore terrain, oceans, weather, and biomes.',
      },
      {
        id: 'surface-inspector',
        target: '[data-tour="surface-inspector"]',
        title: 'World details',
        body: 'Inspect local temperature, pressure, elevation, cloud cover, and life across the planet.',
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
