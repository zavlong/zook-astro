/**
 * Help registry: contextual topics per module + spotlight tours.
 * Stage 4B: register module tours from the module entry file, e.g.
 *   registerHelpTour({ id: 'galaxy-gen', title: 'Galaxy map', steps: [...] });
 * and tag targets with `data-tour="galaxy-toolbar"` etc.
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
    shortcuts: [{ keys: ['PgUp'], label: 'Open the Galaxy map' }, PAGE_KEYS[2]],
    tourId: 'shell',
  },
  'galaxy-gen': {
    mode: 'galaxy-gen',
    title: 'Stage 1 · Galaxy',
    stage: 1,
    summary:
      'A 50×50 sector map of a procedurally generated spiral galaxy. Select a sector to inspect its density, age and metallicity, then open it as a Sector.',
    shortcuts: PAGE_KEYS,
    tourId: 'galaxy-gen',
  },
  'sector-hex': {
    mode: 'sector-hex',
    title: 'Stage 2 · Sector',
    stage: 2,
    summary:
      'A hex map of individual star systems inside one galactic sector. Pick a system to generate its full stellar & planetary hierarchy.',
    shortcuts: PAGE_KEYS,
    tourId: 'sector-hex',
  },
  'stargen-lab': {
    mode: 'stargen-lab',
    title: 'Stage 3 · Star System',
    stage: 3,
    summary:
      'Physically derived star system: multiplicity, disk partitioning, migration, planets and moons. Open any rocky world on its surface.',
    shortcuts: PAGE_KEYS,
    tourId: 'stargen-lab',
  },
  'surface-gen': {
    mode: 'surface-gen',
    title: 'Stage 4 · Surface',
    stage: 4,
    summary:
      'Full-bleed planetary surface: tectonics, climate, biomes and xenobiology on a Goldberg tile sphere.',
    shortcuts: [PAGE_KEYS[0], PAGE_KEYS[2]],
    tourId: 'surface-gen',
  },
  'sector-3d': {
    mode: 'sector-3d',
    title: '3D Sector Sim',
    stage: null,
    summary:
      'Sandbox: a free-flying 3D volume of ~1,000 evolving stars. Filter spectral classes, scrub stellar evolution and inspect habitable zones.',
    shortcuts: PAGE_KEYS,
  },
  'astro-architect': {
    mode: 'astro-architect',
    title: 'Astro-Architect',
    stage: null,
    summary:
      'Sandbox: hand-build star clusters, hyperlanes and 4-tier celestial hierarchies, then export Stellaris initializers.',
    shortcuts: [PAGE_KEYS[0], PAGE_KEYS[2]],
  },
  'cell-designer': {
    mode: 'cell-designer',
    title: 'Cell Designer',
    stage: null,
    summary:
      'Sandbox: tune membrane chemistry and metabolism of a single-celled organism in water or ammonia oceans.',
    shortcuts: [PAGE_KEYS[2]],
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
      body: 'Galaxy › Sector › Star System › Surface. Each stage zooms into the selection of the previous one. PgUp / PgDn move between them.',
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
      body: 'Work locally, or switch into a shared multiplayer galaxy. Join friends with an invite code.',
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
      body: 'Context help for the current module lives here. “Need help?” opens a support ticket without leaving your scene.',
    },
    {
      id: 'cinema',
      target: '[data-tour="cinema"]',
      title: 'Cinema mode',
      body: 'Press U to hide every control for screenshots. A small capsule stays on screen so you can always get back.',
    },
  ],
};

const tours = new Map<string, HelpTour>([[SHELL_TOUR.id, SHELL_TOUR]]);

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
