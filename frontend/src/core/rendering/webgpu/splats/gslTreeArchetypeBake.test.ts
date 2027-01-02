import { describe, expect, it } from 'vitest';
import {
  TREE_TEMPLATE_SPLATS_PER_ARCH,
  TREE_TEMPLATE_TOTAL_SPLATS,
  bakeTreeArchetypeTemplates,
} from './gslTreeArchetypeBake';

function f16ToF32(h: number): number {
  const sign = (h & 0x8000) !== 0 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x03ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (mant / 1024);
  if (exp === 31) return mant === 0 ? sign * Infinity : NaN;
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
}

function unpackLo(packed: number): number { return f16ToF32(packed & 0xffff); }
function unpackHi(packed: number): number { return f16ToF32((packed >>> 16) & 0xffff); }

describe('gslTreeArchetypeBake', () => {
  const t0 = performance.now();
  const baked = bakeTreeArchetypeTemplates();
  const elapsedMs = performance.now() - t0;

  it('produces exact Contract B buffer sizes and completes within CI time budget', () => {
    expect(TREE_TEMPLATE_SPLATS_PER_ARCH).toBe(20_480);
    expect(TREE_TEMPLATE_TOTAL_SPLATS).toBe(307_200);
    expect(baked.splatsPerArch).toBe(20_480);
    expect(baked.totalSplats).toBe(307_200);
    expect(baked.posMeta).toBeInstanceOf(Float32Array);
    expect(baked.attrs).toBeInstanceOf(Uint32Array);
    expect(baked.posMeta.length).toBe(307_200 * 4);
    expect(baked.attrs.length).toBe(307_200 * 4);
    expect(elapsedMs).toBeLessThan(2_500);
  });

  it('contains zero NaN/Infinity values and valid unit-tree positions across all 307,200 splats', () => {
    const { posMeta, attrs } = baked;
    let nonFiniteCount = 0;
    let outOfBoundsPos = 0;
    let badHash = 0;
    for (let i = 0; i < TREE_TEMPLATE_TOTAL_SPLATS; i++) {
      const o = i * 4;
      const x = posMeta[o], y = posMeta[o + 1], z = posMeta[o + 2], w = posMeta[o + 3];
      const qx = unpackLo(attrs[o]), qy = unpackHi(attrs[o]);
      const qz = unpackLo(attrs[o + 1]), qw = unpackHi(attrs[o + 1]);
      const sx = unpackLo(attrs[o + 2]), sy = unpackHi(attrs[o + 2]);
      const sz = unpackLo(attrs[o + 3]), hash01 = unpackHi(attrs[o + 3]);
      if (
        !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(w) ||
        !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw) ||
        !Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz) || !Number.isFinite(hash01)
      ) {
        nonFiniteCount++;
      }
      if (y < 0 || y > 1 || Math.abs(x) >= 1.0 || Math.abs(z) >= 1.0) outOfBoundsPos++;
      if (hash01 < 0 || hash01 > 1) badHash++;
    }
    expect(nonFiniteCount).toBe(0);
    expect(outOfBoundsPos).toBe(0);
    expect(badHash).toBe(0);
  });

  it('maintains 12%..20% wood twig ratio, valid unit quaternions, and realistic botanical scales per archetype', () => {
    const { posMeta, attrs } = baked;
    for (let arch = 0; arch < 15; arch++) {
      const base = arch * TREE_TEMPLATE_SPLATS_PER_ARCH;
      let woodCount = 0, accentCount = 0, woodIn256 = 0, woodIn1200 = 0, woodIn4800 = 0;
      let badMeta = 0, badScale = 0, badWoodScale = 0, badLeafScale = 0;
      let minQuatLen = Infinity, maxQuatLen = 0;
      let minSx = Infinity, maxSx = 0;

      for (let i = 0; i < TREE_TEMPLATE_SPLATS_PER_ARCH; i++) {
        const o = (base + i) * 4;
        const w = posMeta[o + 3];
        const isWood = w < 0;
        if (isWood) {
          woodCount++;
          if (i < 256) woodIn256++;
          if (i < 1200) woodIn1200++;
          if (i < 4800) woodIn4800++;
          if (-w <= 0 || -w > 1.0001) badMeta++;
        } else if (w > 1.5) {
          accentCount++;
          if (w - 2.0 < 0 || w - 2.0 > 1.0001) badMeta++;
        } else {
          if (w < 0 || w > 1.0001) badMeta++;
        }

        const qLen = Math.hypot(unpackLo(attrs[o]), unpackHi(attrs[o]), unpackLo(attrs[o + 1]), unpackHi(attrs[o + 1]));
        if (qLen < minQuatLen) minQuatLen = qLen;
        if (qLen > maxQuatLen) maxQuatLen = qLen;

        const sx = unpackLo(attrs[o + 2]), sy = unpackHi(attrs[o + 2]), sz = unpackLo(attrs[o + 3]);
        if (sx < minSx) minSx = sx;
        if (sx > maxSx) maxSx = sx;
        if (sx < 0.003 || sx > 0.032 || sy <= 0.0015 || sy > 0.01 || sz <= 0.0005 || sz > 0.008 || sx < sy || sy < sz - 1e-4) {
          badScale++;
        }
        if (isWood) {
          if (sx < 0.0098 || sx > 0.0245 || sy < 0.0021 || sy > 0.0056) badWoodScale++;
        } else {
          if (sx < 0.0068 || sx > 0.0155 || sy < 0.0029 || sy > 0.0069 || sz < 0.00095 || sz > 0.0021) badLeafScale++;
        }
      }

      expect(badMeta).toBe(0);
      expect(badScale).toBe(0);
      expect(badWoodScale).toBe(0);
      expect(badLeafScale).toBe(0);
      expect(woodCount / TREE_TEMPLATE_SPLATS_PER_ARCH).toBeGreaterThanOrEqual(0.12);
      expect(woodCount / TREE_TEMPLATE_SPLATS_PER_ARCH).toBeLessThanOrEqual(0.20);
      expect(woodIn256 / 256).toBeGreaterThanOrEqual(0.12);
      expect(woodIn256 / 256).toBeLessThanOrEqual(0.20);
      expect(woodIn1200 / 1200).toBeGreaterThanOrEqual(0.12);
      expect(woodIn1200 / 1200).toBeLessThanOrEqual(0.20);
      expect(woodIn4800 / 4800).toBeGreaterThanOrEqual(0.12);
      expect(woodIn4800 / 4800).toBeLessThanOrEqual(0.20);
      expect(accentCount).toBeGreaterThan(100);
      expect(minQuatLen).toBeGreaterThan(0.99);
      expect(maxQuatLen).toBeLessThan(1.01);
      expect(minSx).toBeGreaterThanOrEqual(0.0065);
      expect(maxSx).toBeLessThanOrEqual(0.025);
    }
  });

  it('delivers uniform progressive-LOD spatial coverage in the first 256 splats vs full 20,480', () => {
    const { posMeta } = baked;
    for (let arch = 0; arch < 15; arch++) {
      const base = arch * TREE_TEMPLATE_SPLATS_PER_ARCH;
      const measure = (count: number) => {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
        let sumX = 0, sumY = 0, sumZ = 0;
        for (let i = 0; i < count; i++) {
          const o = (base + i) * 4;
          const x = posMeta[o], y = posMeta[o + 1], z = posMeta[o + 2];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
          sumX += x; sumY += y; sumZ += z;
        }
        const cx = sumX / count, cy = sumY / count, cz = sumZ / count;
        let octMask = 0;
        for (let i = 0; i < count; i++) {
          const o = (base + i) * 4;
          const bit = (posMeta[o] >= cx ? 1 : 0) | (posMeta[o + 1] >= cy ? 2 : 0) | (posMeta[o + 2] >= cz ? 4 : 0);
          octMask |= 1 << bit;
        }
        return { spanX: maxX - minX, spanY: maxY - minY, spanZ: maxZ - minZ, cx, cy, cz, octMask };
      };

      const full = measure(TREE_TEMPLATE_SPLATS_PER_ARCH);
      const far256 = measure(256);

      expect(far256.octMask).toBe(0xff);
      expect(far256.spanX / full.spanX).toBeGreaterThan(0.75);
      expect(far256.spanY / full.spanY).toBeGreaterThan(0.75);
      expect(far256.spanZ / full.spanZ).toBeGreaterThan(0.75);
      expect(Math.hypot(far256.cx - full.cx, far256.cy - full.cy, far256.cz - full.cz)).toBeLessThan(0.03);
    }
  });

  it('aligns distinct biome silhouettes 1:1 with terrainTreeMesh.ts limbs', () => {
    const { posMeta } = baked;
    const stats = (arch: number) => {
      const base = arch * TREE_TEMPLATE_SPLATS_PER_ARCH;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      let sumX = 0, sumY = 0, sumZ = 0, lowR = 0, lowN = 0, hiR = 0, hiN = 0;
      let minDepth = Infinity, maxDepth = 0, accents = 0;
      for (let i = 0; i < TREE_TEMPLATE_SPLATS_PER_ARCH; i++) {
        const o = (base + i) * 4;
        const x = posMeta[o], y = posMeta[o + 1], z = posMeta[o + 2], w = posMeta[o + 3];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumX += x; sumY += y; sumZ += z;
        const r = Math.hypot(x, z);
        if (y < 0.45) { lowR += r; lowN++; }
        if (y > 0.72) { hiR += r; hiN++; }
        if (w >= 0) {
          const d = w > 1.5 ? w - 2.0 : w;
          if (w > 1.5) accents++;
          if (d < minDepth) minDepth = d;
          if (d > maxDepth) maxDepth = d;
        }
      }
      return {
        cx: sumX / TREE_TEMPLATE_SPLATS_PER_ARCH, cy: sumY / TREE_TEMPLATE_SPLATS_PER_ARCH, cz: sumZ / TREE_TEMPLATE_SPLATS_PER_ARCH,
        spanX: maxX - minX, spanY: maxY - minY,
        lowR: lowN ? lowR / lowN : 0, hiR: hiN ? hiR / hiN : 0, minDepth, maxDepth, accents,
      };
    };

    // Biome 0 (Spruce): conical spire tapering significantly from lower whorls to top
    const spruce = stats(0);
    expect(spruce.spanY).toBeGreaterThan(0.75);
    expect(spruce.lowR).toBeGreaterThan(spruce.hiR * 1.4);

    // Biome 1 (Maple): elevated broadleaf crown with deep interior AO & outer highlights
    const maple = stats(4);
    expect(maple.cy).toBeGreaterThan(0.62);
    expect(maple.spanX).toBeGreaterThan(0.60);
    expect(maple.minDepth).toBeLessThan(0.35);
    expect(maple.maxDepth).toBeGreaterThan(0.92);

    // Biome 2 v=1 (Palm): fronds anchored at terrainTreeMesh trunk top (0.138, 0.80, -0.028)
    const palm = stats(7);
    expect(Math.abs(palm.cx - 0.138)).toBeLessThan(0.05);
    expect(Math.abs(palm.cz - (-0.028))).toBeLessThan(0.05);
    expect(palm.cy).toBeGreaterThan(0.72);

    // Biome 3 v=0 (Umbrella Acacia): wide flat-topped savanna parasol
    const acacia = stats(9);
    expect(acacia.spanX / acacia.spanY).toBeGreaterThan(2.0);
    expect(acacia.cy).toBeGreaterThan(0.68);

    // Biome 4 v=2 (Flowering Heath): low compact shrub with abundant blossom accents
    const heath = stats(14);
    expect(heath.cy).toBeLessThan(0.50);
    expect(heath.accents).toBeGreaterThan(1500);
  });

  it('is 100% deterministic across repeated calls', () => {
    const second = bakeTreeArchetypeTemplates();
    expect(second.posMeta.length).toBe(baked.posMeta.length);
    expect(second.attrs.length).toBe(baked.attrs.length);
    let mismatches = 0;
    for (let i = 0; i < baked.posMeta.length; i += 997) {
      if (second.posMeta[i] !== baked.posMeta[i] || second.attrs[i] !== baked.attrs[i]) mismatches++;
    }
    expect(mismatches).toBe(0);
  });
});
