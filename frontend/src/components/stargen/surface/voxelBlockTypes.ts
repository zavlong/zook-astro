/**
 * Zook Astro — Voxel Block Type Registry
 *
 * Every voxel in `occ: Uint8Array` encodes one of these explicit block IDs.
 * Textures are loaded from `/assets/textures/voxels/<filename>` so custom PNGs
 * can be dropped into `public/assets/textures/voxels/` or uploaded at runtime.
 */

export const VOXEL_BLOCK = {
  AIR: 0,
  GRASS: 1,
  STONE: 2,
  ICE: 3,
  BASALT: 4,
  SAND: 5,
  REGOLITH: 6,
  FOLIAGE: 7,
  WOOD: 8,
  LAVA: 9,
  CLOUDS: 10,
  MUD: 11,
  SNOW: 12,
  WATER: 13,
  ALGAL_MAT: 14,
} as const;

export type VoxelBlockId = (typeof VOXEL_BLOCK)[keyof typeof VOXEL_BLOCK];

export interface VoxelBlockMeta {
  id: VoxelBlockId;
  key: string;
  label: string;
  filename: string;
  atlasSlot: number; // 0..15 in 4x4 atlas
  isEmissive?: boolean;
  isCloud?: boolean;
  isLiquid?: boolean;
  isProcedural?: boolean;
}

export const VOXEL_BLOCK_REGISTRY: VoxelBlockMeta[] = [
  { id: VOXEL_BLOCK.GRASS, key: 'grass', label: 'Grass / Flora', filename: 'grass.png', atlasSlot: 0 },
  { id: VOXEL_BLOCK.STONE, key: 'stone', label: 'Stone / Cliff', filename: 'stone.png', atlasSlot: 1 },
  { id: VOXEL_BLOCK.ICE, key: 'ice', label: 'Glacial Ice', filename: 'ice.png', atlasSlot: 2 },
  { id: VOXEL_BLOCK.BASALT, key: 'basalt', label: 'Basalt Bedrock', filename: 'basalt.png', atlasSlot: 3 },
  { id: VOXEL_BLOCK.SAND, key: 'sand', label: 'Dune Sand', filename: 'sand.png', atlasSlot: 4 },
  { id: VOXEL_BLOCK.REGOLITH, key: 'regolith', label: 'Regolith Dust', filename: 'regolith.png', atlasSlot: 5 },
  { id: VOXEL_BLOCK.FOLIAGE, key: 'foliage', label: 'Tree Canopy', filename: 'foliage.png', atlasSlot: 6 },
  { id: VOXEL_BLOCK.WOOD, key: 'wood', label: 'Tree Trunk', filename: 'wood.png', atlasSlot: 7 },
  { id: VOXEL_BLOCK.LAVA, key: 'lava', label: 'Active Magma', filename: 'lava.png', atlasSlot: 8, isEmissive: true },
  { id: VOXEL_BLOCK.CLOUDS, key: 'clouds', label: 'Cloud Vapor', filename: 'clouds.png', atlasSlot: 9, isCloud: true },
  { id: VOXEL_BLOCK.MUD, key: 'mud', label: 'Alluvial Mud', filename: 'mud.png', atlasSlot: 10 },
  { id: VOXEL_BLOCK.SNOW, key: 'snow', label: 'Alpine Snow', filename: 'snow.png', atlasSlot: 11 },
  { id: VOXEL_BLOCK.WATER, key: 'water', label: 'Liquid Water / Solvent', filename: 'water.png', atlasSlot: 12, isLiquid: true, isProcedural: true },
  { id: VOXEL_BLOCK.ALGAL_MAT, key: 'algal_mat', label: 'Algal Mat / Biofilm', filename: 'algal_mat.png', atlasSlot: 13, isProcedural: true },
];

export const BLOCK_META_BY_ID: Record<number, VoxelBlockMeta> = Object.fromEntries(
  VOXEL_BLOCK_REGISTRY.map((m) => [m.id, m])
);

/**
 * Maps a surface column's biome & topography into an explicit VoxelBlockId.
 */
export function classifySurfaceBlockType(params: {
  biomeId: number;
  isIce: boolean;
  isLava: boolean;
  isOcean: boolean;
  isAlgalSurface?: boolean;
  hasBiosphere: boolean;
  hasLiquid: boolean;
  hY: number;
  seaLevelY: number;
  maxSlope: number;
}): VoxelBlockId {
  const {
    biomeId,
    isIce,
    isLava,
    isOcean,
    isAlgalSurface,
    hasBiosphere,
    hasLiquid,
    hY,
    seaLevelY,
    maxSlope,
  } = params;

  if (isLava) return VOXEL_BLOCK.LAVA;
  if (isOcean || (hasLiquid && seaLevelY > hY && biomeId <= 2)) return VOXEL_BLOCK.MUD;
  if (hY > 52) return VOXEL_BLOCK.SNOW;
  if (isIce || biomeId === 8 || biomeId === 13 || biomeId === 18 || biomeId === 21) return VOXEL_BLOCK.ICE;
  if (maxSlope >= 3) return VOXEL_BLOCK.STONE;
  if (isAlgalSurface) return VOXEL_BLOCK.ALGAL_MAT;
  if (hasLiquid && Math.abs(hY - seaLevelY) <= 1) return VOXEL_BLOCK.SAND;
  if (biomeId === 10 || biomeId === 9) return VOXEL_BLOCK.SAND;
  if (biomeId === 14) return VOXEL_BLOCK.BASALT;
  if (biomeId === 16 || biomeId === 7) return VOXEL_BLOCK.REGOLITH;
  if (biomeId === 11 || biomeId === 12) return VOXEL_BLOCK.STONE;
  if (biomeId === 3) return hasBiosphere ? VOXEL_BLOCK.MUD : VOXEL_BLOCK.SAND;
  if (hasBiosphere && (biomeId === 4 || biomeId === 5 || biomeId === 6)) return VOXEL_BLOCK.GRASS;
  return VOXEL_BLOCK.REGOLITH;
}
