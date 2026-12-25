export type SectorPresetKey =
  | 'empty'
  | 'disk'
  | 'young-cluster'
  | 'nebula-complex'
  | 'old-halo'
  | 'dense-core'
  | 'galactic-nucleus';

export interface SectorPreset {
  id: SectorPresetKey;
  label: string;
  description: string;
  density: number;
  meanAge: number;
  ageSigma: number;
  metallicityMean: number;
  metallicitySigma: number;
  hasNebula?: boolean;
  coord?: string;
}

export const SECTOR_PRESETS: SectorPreset[] = [
  {
    id: 'empty',
    label: 'Empty Canvas',
    description: 'Completely empty sector (0 stars) to place star systems from scratch.',
    density: 0,
    meanAge: 4.5,
    ageSigma: 1.8,
    metallicityMean: 0.0,
    metallicitySigma: 0.2,
    hasNebula: false,
  },
  {
    id: 'disk',
    label: 'Galactic Thin Disk',
    description: 'Solar neighborhood mix of stars with moderate metallicity and balanced ages.',
    density: 0.38,
    meanAge: 4.8,
    ageSigma: 1.8,
    metallicityMean: 0.04,
    metallicitySigma: 0.22,
    hasNebula: false,
  },
  {
    id: 'young-cluster',
    label: 'Young Open Cluster',
    description: 'Recent star-forming nursery with high OB frequency and enriched metals.',
    density: 0.55,
    meanAge: 0.9,
    ageSigma: 0.5,
    metallicityMean: 0.24,
    metallicitySigma: 0.12,
    hasNebula: true,
  },
  {
    id: 'nebula-complex',
    label: 'Nebula Starburst',
    description: 'Dense H-II ionized gas & dust cloud complex packed with young OB stars.',
    density: 0.52,
    meanAge: 0.7,
    ageSigma: 0.45,
    metallicityMean: 0.22,
    metallicitySigma: 0.14,
    hasNebula: true,
  },
  {
    id: 'old-halo',
    label: 'Ancient Galactic Halo',
    description: 'Ancient, metal-poor Population II stars with abundant white dwarf remnants.',
    density: 0.24,
    meanAge: 10.2,
    ageSigma: 1.6,
    metallicityMean: -0.95,
    metallicitySigma: 0.35,
    hasNebula: false,
  },
  {
    id: 'dense-core',
    label: 'Galactic Bulge Core',
    description: 'High stellar density environment with chaotic stellar interactions.',
    density: 0.65,
    meanAge: 7.5,
    ageSigma: 2.0,
    metallicityMean: 0.18,
    metallicitySigma: 0.28,
    hasNebula: false,
  },
  {
    id: 'galactic-nucleus',
    label: 'Galactic Nucleus (2525)',
    description:
      'Center of galaxy (Sector 2525) with 1,000,000 M☉ Supermassive Black Hole (Sagittarius A*).',
    density: 1.25,
    meanAge: 8.5,
    ageSigma: 2.2,
    metallicityMean: 0.25,
    metallicitySigma: 0.18,
    hasNebula: false,
    coord: '2525',
  },
];
