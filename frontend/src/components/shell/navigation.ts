import type { ActiveAppMode } from '../../types/astrophysics';

/** The 4-stage universe pipeline, in zoom order. Single source for CommandBar + Home. */
export const PIPELINE_STAGES: ReadonlyArray<{
  mode: ActiveAppMode;
  index: string;
  label: string;
  scale: string;
  blurb: string;
}> = [
  {
    mode: 'galaxy-gen',
    index: '01',
    label: 'Galaxy',
    scale: '10⁵ ly',
    blurb: 'Generate a barred spiral and survey its 50×50 sector grid for density, age and metallicity.',
  },
  {
    mode: 'sector-hex',
    index: '02',
    label: 'Sector',
    scale: '10² ly',
    blurb: 'Descend into one sector: a hex atlas of individual star systems, nebulae and giants.',
  },
  {
    mode: 'stargen-lab',
    index: '03',
    label: 'Star System',
    scale: '10² AU',
    blurb: 'Derive stars, disks, migration and every planet and moon from mass, age and [Fe/H].',
  },
  {
    mode: 'surface-gen',
    index: '04',
    label: 'Surface',
    scale: '10³ km',
    blurb: 'Stand on a world: tectonics, climate bands, biomes and xenoflora on a full sphere.',
  },
];

export const SANDBOXES: ReadonlyArray<{ mode: ActiveAppMode; label: string; short: string; blurb: string }> = [
  {
    mode: 'sector-3d',
    label: '3D Sector Sim',
    short: '3D Sim',
    blurb: 'Fly through ~1,000 evolving stars. Scrub stellar evolution and inspect habitable zones.',
  },
  {
    mode: 'astro-architect',
    label: 'Astro-Architect',
    short: 'Architect',
    blurb: 'Hand-build clusters, hyperlanes and 4-tier hierarchies; export Stellaris initializers.',
  },
  {
    mode: 'cell-designer',
    label: 'Cell Designer',
    short: 'Cell',
    blurb: 'Tune membranes and metabolism of a single cell in water or ammonia oceans.',
  },
];

export function pipelineIndexOf(mode: ActiveAppMode): number {
  return PIPELINE_STAGES.findIndex((s) => s.mode === mode);
}
