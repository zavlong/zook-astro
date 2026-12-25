import { clamp } from '../math/mathUtils';
import {
  ELEMENT_CATALOG,
  type CustomMolecule,
  type CustomMoleculeStats,
  type ElementSymbol,
} from './moleculeCatalog';
import { SolventType } from './types';

export * from './moleculeCatalog';
export {
  createFromTemplate,
  createStarterLibrary,
  loadSavedMolecules,
  persistSavedMolecules,
} from './moleculeTemplates';

export function getAtomBondOrderSum(mol: CustomMolecule, atomId: number): number {
  let sum = 0;
  for (const b of mol.bonds) {
    if (b.a === atomId || b.b === atomId) sum += b.order;
  }
  return sum;
}

export function attachAtomToTarget(
  mol: CustomMolecule,
  targetAtomId: number,
  element: ElementSymbol,
  order: 1 | 2 | 3 = 1
): CustomMolecule {
  const target = mol.atoms.find((a) => a.id === targetAtomId);
  if (!target) return mol;

  const neighborDirs: { x: number; y: number; z: number }[] = [];
  let hasMultipleBond = order > 1;
  for (const b of mol.bonds) {
    const otherId = b.a === targetAtomId ? b.b : b.b === targetAtomId ? b.a : null;
    if (otherId !== null) {
      if (b.order > 1) hasMultipleBond = true;
      const other = mol.atoms.find((a) => a.id === otherId);
      if (other) {
        const vx = other.x - target.x;
        const vy = other.y - target.y;
        const vz = other.z - target.z;
        const l = Math.hypot(vx, vy, vz) || 1;
        neighborDirs.push({ x: vx / l, y: vy / l, z: vz / l });
      }
    }
  }

  const normalize = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z) || 1;
    return { x: x / l, y: y / l, z: z / l };
  };
  const cross = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  });

  let dir = { x: 0.85, y: 0.35, z: 0.38 };

  if (neighborDirs.length === 1) {
    const d = neighborDirs[0];
    const away = { x: -d.x, y: -d.y, z: -d.z };
    if (order === 3) {
      dir = away;
    } else {
      const ref = Math.abs(d.y) < 0.85 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const perp = normalize(cross(d, ref).x, cross(d, ref).y, cross(d, ref).z);
      const tilt = hasMultipleBond ? Math.PI / 3 : (70.53 * Math.PI) / 180;
      dir = normalize(
        away.x * Math.cos(tilt) + perp.x * Math.sin(tilt),
        away.y * Math.cos(tilt) + perp.y * Math.sin(tilt),
        away.z * Math.cos(tilt) + perp.z * Math.sin(tilt)
      );
    }
  } else if (neighborDirs.length === 2) {
    const d1 = neighborDirs[0];
    const d2 = neighborDirs[1];
    const sumX = -(d1.x + d2.x);
    const sumY = -(d1.y + d2.y);
    const sumZ = -(d1.z + d2.z);
    const sumLen = Math.hypot(sumX, sumY, sumZ);
    const ref = Math.abs(d1.y) < 0.85 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const perpFallback = normalize(cross(d1, ref).x, cross(d1, ref).y, cross(d1, ref).z);
    const bis = sumLen > 0.05 ? { x: sumX / sumLen, y: sumY / sumLen, z: sumZ / sumLen } : perpFallback;
    const nRaw = cross(d1, d2);
    const nLen = Math.hypot(nRaw.x, nRaw.y, nRaw.z);
    const norm =
      nLen > 0.05
        ? { x: nRaw.x / nLen, y: nRaw.y / nLen, z: nRaw.z / nLen }
        : normalize(cross(d1, bis).x, cross(d1, bis).y, cross(d1, bis).z);

    if (hasMultipleBond || target.element === 'B') {
      dir = bis;
    } else {
      const phi = (54.75 * Math.PI) / 180;
      const sign = mol.nextId % 2 === 0 ? 1 : -1;
      dir = normalize(
        bis.x * Math.cos(phi) + norm.x * Math.sin(phi) * sign,
        bis.y * Math.cos(phi) + norm.y * Math.sin(phi) * sign,
        bis.z * Math.cos(phi) + norm.z * Math.sin(phi) * sign
      );
    }
  } else if (neighborDirs.length >= 3) {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const d of neighborDirs) {
      sx += d.x;
      sy += d.y;
      sz += d.z;
    }
    dir = normalize(-sx, -sy, -sz);
  }

  const bondLen = element === 'H' ? 0.85 : order === 2 ? 1.05 : 1.15;
  const newAtomId = mol.nextId;
  const newBondId = mol.nextId + 1;

  return relaxMolecule3D(
    {
      ...mol,
      nextId: mol.nextId + 2,
      atoms: [
        ...mol.atoms,
        {
          id: newAtomId,
          element,
          x: target.x + dir.x * bondLen,
          y: target.y + dir.y * bondLen,
          z: target.z + dir.z * bondLen,
        },
      ],
      bonds: [...mol.bonds, { id: newBondId, a: targetAtomId, b: newAtomId, order }],
    },
    24
  );
}

/** Fast 3D VSEPR / force-directed molecular relaxation. */
export function relaxMolecule3D(mol: CustomMolecule, iterations = 36): CustomMolecule {
  if (mol.atoms.length <= 1) return mol;
  const atoms = mol.atoms.map((a) => ({ ...a }));
  const idToIdx = new Map<number, number>();
  atoms.forEach((a, i) => idToIdx.set(a.id, i));

  const adj: number[][] = atoms.map(() => []);
  const maxOrder: number[] = atoms.map(() => 1);
  const bondedPairs = new Set<string>();
  for (const b of mol.bonds) {
    const ia = idToIdx.get(b.a);
    const ib = idToIdx.get(b.b);
    if (ia !== undefined && ib !== undefined) {
      adj[ia].push(ib);
      adj[ib].push(ia);
      maxOrder[ia] = Math.max(maxOrder[ia], b.order);
      maxOrder[ib] = Math.max(maxOrder[ib], b.order);
      bondedPairs.add(`${Math.min(ia, ib)}_${Math.max(ia, ib)}`);
    }
  }

  for (let iter = 0; iter < iterations; iter++) {
    const fx = new Float64Array(atoms.length);
    const fy = new Float64Array(atoms.length);
    const fz = new Float64Array(atoms.length);

    for (const b of mol.bonds) {
      const ia = idToIdx.get(b.a);
      const ib = idToIdx.get(b.b);
      if (ia === undefined || ib === undefined) continue;
      const a = atoms[ia];
      const bAtom = atoms[ib];
      const ideal = a.element === 'H' || bAtom.element === 'H' ? 0.85 : b.order > 1 ? 1.04 : 1.15;
      const dx = bAtom.x - a.x;
      const dy = bAtom.y - a.y;
      const dz = bAtom.z - a.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      const force = (dist - ideal) * 0.35;
      const ux = (dx / dist) * force;
      const uy = (dy / dist) * force;
      const uz = (dz / dist) * force;
      fx[ia] += ux;
      fy[ia] += uy;
      fz[ia] += uz;
      fx[ib] -= ux;
      fy[ib] -= uy;
      fz[ib] -= uz;
    }

    for (let c = 0; c < atoms.length; c++) {
      const nbrs = adj[c];
      if (nbrs.length < 2) continue;
      const el = atoms[c].element;
      const mOrd = maxOrder[c];
      const idealCos = mOrd === 3 && nbrs.length === 2 ? -1.0 : mOrd === 2 || el === 'B' ? -0.5 : -1 / 3;

      for (let p = 0; p < nbrs.length; p++) {
        for (let q = p + 1; q < nbrs.length; q++) {
          const i1 = nbrs[p];
          const i2 = nbrs[q];
          const v1x = atoms[i1].x - atoms[c].x;
          const v1y = atoms[i1].y - atoms[c].y;
          const v1z = atoms[i1].z - atoms[c].z;
          const l1 = Math.hypot(v1x, v1y, v1z) || 0.001;
          const v2x = atoms[i2].x - atoms[c].x;
          const v2y = atoms[i2].y - atoms[c].y;
          const v2z = atoms[i2].z - atoms[c].z;
          const l2 = Math.hypot(v2x, v2y, v2z) || 0.001;
          const dot = (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2);
          const kAng = 0.24 * (dot - idealCos);
          const sepX = atoms[i2].x - atoms[i1].x;
          const sepY = atoms[i2].y - atoms[i1].y;
          const sepZ = atoms[i2].z - atoms[i1].z;
          const sepL = Math.hypot(sepX, sepY, sepZ) || 0.001;
          fx[i1] -= (sepX / sepL) * kAng;
          fy[i1] -= (sepY / sepL) * kAng;
          fz[i1] -= (sepZ / sepL) * kAng;
          fx[i2] += (sepX / sepL) * kAng;
          fy[i2] += (sepY / sepL) * kAng;
          fz[i2] += (sepZ / sepL) * kAng;
        }
      }
    }

    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        if (bondedPairs.has(`${i}_${j}`)) continue;
        const dx = atoms[j].x - atoms[i].x;
        const dy = atoms[j].y - atoms[i].y;
        const dz = atoms[j].z - atoms[i].z;
        const d2 = dx * dx + dy * dy + dz * dz + 0.08;
        const dist = Math.sqrt(d2);
        if (dist > 2.8) continue;
        const rep = 0.08 / d2;
        const ux = (dx / dist) * rep;
        const uy = (dy / dist) * rep;
        const uz = (dz / dist) * rep;
        fx[i] -= ux;
        fy[i] -= uy;
        fz[i] -= uz;
        fx[j] += ux;
        fy[j] += uy;
        fz[j] += uz;
      }
    }

    for (let i = 0; i < atoms.length; i++) {
      atoms[i].x += clamp(fx[i], -0.18, 0.18);
      atoms[i].y += clamp(fy[i], -0.18, 0.18);
      atoms[i].z += clamp(fz[i], -0.18, 0.18);
    }
  }

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const a of atoms) {
    cx += a.x;
    cy += a.y;
    cz += a.z;
  }
  cx /= atoms.length;
  cy /= atoms.length;
  cz /= atoms.length;
  for (const a of atoms) {
    a.x -= cx;
    a.y -= cy;
    a.z -= cz;
  }

  return { ...mol, atoms };
}

export function saturateWithHydrogens(mol: CustomMolecule): CustomMolecule {
  let nextMol = { ...mol, atoms: [...mol.atoms], bonds: [...mol.bonds] };
  for (const atom of mol.atoms) {
    if (atom.element === 'H') continue;
    const maxV = ELEMENT_CATALOG[atom.element].valence;
    const used = getAtomBondOrderSum(nextMol, atom.id);
    const needed = Math.max(0, Math.min(4, maxV - used));
    for (let k = 0; k < needed; k++) {
      nextMol = attachAtomToTarget(nextMol, atom.id, 'H', 1);
    }
  }
  return nextMol;
}

export function computeCustomMoleculeStats(
  mol: CustomMolecule,
  solvent: SolventType
): CustomMoleculeStats {
  const counts: Partial<Record<ElementSymbol, number>> = {};
  let mw = 0;
  let valenceMatches = 0;

  for (const atom of mol.atoms) {
    counts[atom.element] = (counts[atom.element] || 0) + 1;
    mw += ELEMENT_CATALOG[atom.element].mass;
    const used = getAtomBondOrderSum(mol, atom.id);
    const targetV = ELEMENT_CATALOG[atom.element].valence;
    if (used > 0 && used <= targetV) valenceMatches += 1;
  }

  const order: ElementSymbol[] = ['C', 'H', 'N', 'O', 'P', 'S', 'B', 'Fe', 'Cu'];
  const formula =
    order
      .filter((el) => (counts[el] || 0) > 0)
      .map((el) => `${el}${(counts[el] || 0) > 1 ? counts[el] : ''}`)
      .join('') || '—';

  const stabilityPct =
    mol.atoms.length === 0 ? 0 : clamp(Math.round((valenceMatches / mol.atoms.length) * 100), 15, 100);

  const polarCount = (counts.O || 0) + (counts.P || 0) + (counts.N || 0);
  const cryoCount = (counts.N || 0) + (counts.B || 0) + (counts.S || 0);
  const solventMatchPct =
    solvent === 'water'
      ? clamp(Math.round(52 + polarCount * 7), 20, 100)
      : clamp(Math.round(50 + cryoCount * 8 - (counts.P || 0) * 6), 20, 100);

  const heavyAtoms = mol.atoms.filter((a) => a.element !== 'H').length;
  const hasMetal = (counts.Fe || 0) + (counts.Cu || 0) > 0;
  const enzymeBonusPct = clamp(
    Math.round(heavyAtoms * 1.4 + (hasMetal ? 8 : 0) + (stabilityPct - 60) * 0.15),
    0,
    28
  );

  return {
    formula,
    molecularWeight: Number(mw.toFixed(1)),
    stabilityPct,
    solventMatchPct,
    enzymeBonusPct,
  };
}
