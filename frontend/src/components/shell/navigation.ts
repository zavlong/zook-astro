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
    blurb: 'Explore a spiral galaxy split into a 50×50 grid of sectors.',
  },
  {
    mode: 'sector-hex',
    index: '02',
    label: 'Sector',
    scale: '10² ly',
    blurb: 'Open any sector to browse its star systems, nebulae, and borders.',
  },
  {
    mode: 'stargen-lab',
    index: '03',
    label: 'Star System',
    scale: '10² AU',
    blurb: 'Inspect stars, orbits, planets, and moons in 2D or 3D.',
  },
  {
    mode: 'surface-gen',
    index: '04',
    label: 'Surface',
    scale: '10³ km',
    blurb: 'Visit a planet surface with terrain, oceans, weather, and life.',
  },
];

export const SANDBOXES: ReadonlyArray<{ mode: ActiveAppMode; label: string; short: string; blurb: string }> = [
  {
    mode: 'cell-designer',
    label: 'Cell Designer',
    short: 'Cell',
    blurb: 'Design a simple cell and test it in water or ammonia oceans.',
  },
];

export function pipelineIndexOf(mode: ActiveAppMode): number {
  return PIPELINE_STAGES.findIndex((s) => s.mode === mode);
}
