import * as THREE from 'three';
import { CustomMolecule, ELEMENT_CATALOG } from '../../core/celldesigner/customMolecule';
import { GeneticConfig } from '../../core/celldesigner/genetics';
import { addBond } from './molecularGeometryHelpers';

export {
  addBond,
  buildProteinRibbonGroup,
  buildCustomMoleculeGroup,
} from './molecularGeometryHelpers';

/**
 * Builds a chemically detailed 3D ball-and-stick genetic double helix whose
 * backbone functional groups, sugar rings, and base-pair rings update with `genetics`.
 */
export function buildDnaHelixGroup(
  genetics: GeneticConfig,
  customBackbone?: CustomMolecule,
  customBases: CustomMolecule[] = []
): THREE.Group {
  const group = new THREE.Group();

  const matC = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.1 });
  const matN = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.3, metalness: 0.1 });
  const matO = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.1 });
  const matH = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.05 });
  const matP = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.15 });
  const matS = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.28, metalness: 0.15 });
  const matB = new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.28, metalness: 0.15 });
  const matCu = new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.2, metalness: 0.55 });
  const matBond = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45 });
  const matHBond = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.4,
    transparent: true,
    opacity: 0.78,
  });

  const sC = new THREE.SphereGeometry(0.145, 11, 11);
  const sN = new THREE.SphereGeometry(0.155, 11, 11);
  const sO = new THREE.SphereGeometry(0.155, 11, 11);
  const sH = new THREE.SphereGeometry(0.085, 9, 9);
  const sHeavy = new THREE.SphereGeometry(0.22, 13, 13);

  const putAtom = (pos: THREE.Vector3, geom: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.copy(pos);
    group.add(m);
    return pos;
  };

  const buildBackboneUnit = (center: THREE.Vector3, outDir: THREE.Vector3, upDir: THREE.Vector3) => {
    const side = new THREE.Vector3().crossVectors(outDir, upDir).normalize();
    if (genetics.backbone === 'peptide_pna') {
      const nPos = putAtom(center.clone().addScaledVector(upDir, -0.14), sN, matN);
      const hPos = putAtom(nPos.clone().addScaledVector(outDir, 0.22), sH, matH);
      const cPos = putAtom(center.clone().addScaledVector(upDir, 0.16), sC, matC);
      const oPos = putAtom(cPos.clone().addScaledVector(outDir, 0.26).addScaledVector(side, 0.12), sO, matO);
      addBond(group, nPos, hPos, 0.032, matBond);
      addBond(group, nPos, cPos, 0.048, matBond);
      addBond(group, cPos, oPos, 0.045, matBond);
      return cPos;
    }

    const coreMat = genetics.backbone === 'borate_ester' ? matB : matP;
    const core = putAtom(center, sHeavy, coreMat);
    const o1 = putAtom(center.clone().addScaledVector(outDir, 0.3).addScaledVector(upDir, 0.16), sO, matO);
    const o2Mat = genetics.backbone === 'phosphorothioate' ? matS : matO;
    const o2Geom = genetics.backbone === 'phosphorothioate' ? sHeavy : sO;
    const o2 = putAtom(center.clone().addScaledVector(outDir, 0.28).addScaledVector(upDir, -0.18), o2Geom, o2Mat);
    const o3 = putAtom(center.clone().addScaledVector(side, 0.25), sO, matO);
    addBond(group, core, o1, 0.045, matBond);
    addBond(group, core, o2, 0.045, matBond);
    addBond(group, core, o3, 0.045, matBond);
    return core;
  };

  const buildSugarUnit = (anchor: THREE.Vector3, inward: THREE.Vector3, upDir: THREE.Vector3): THREE.Vector3 => {
    const side = new THREE.Vector3().crossVectors(inward, upDir).normalize();
    if (genetics.sugar === 'glycerol_gna') {
      const c1 = putAtom(anchor.clone(), sC, matC);
      const c2 = putAtom(anchor.clone().addScaledVector(inward, 0.34).addScaledVector(upDir, 0.14), sC, matC);
      const c3 = putAtom(anchor.clone().addScaledVector(inward, 0.68), sC, matC);
      const h1 = putAtom(c2.clone().addScaledVector(side, 0.22), sH, matH);
      addBond(group, c1, c2, 0.045, matBond);
      addBond(group, c2, c3, 0.045, matBond);
      addBond(group, c2, h1, 0.03, matBond);
      return c3;
    }

    if (genetics.sugar === 'threose') {
      const c1 = putAtom(anchor.clone(), sC, matC);
      const oRing = putAtom(anchor.clone().addScaledVector(inward, 0.24).addScaledVector(upDir, 0.22), sO, matO);
      const c2 = putAtom(anchor.clone().addScaledVector(inward, 0.24).addScaledVector(upDir, -0.22), sC, matC);
      const c3 = putAtom(anchor.clone().addScaledVector(inward, 0.48), sC, matC);
      addBond(group, c1, oRing, 0.042, matBond);
      addBond(group, c1, c2, 0.042, matBond);
      addBond(group, oRing, c3, 0.042, matBond);
      addBond(group, c2, c3, 0.042, matBond);
      return c3;
    }

    const c4 = putAtom(anchor.clone(), sC, matC);
    const oRing = putAtom(anchor.clone().addScaledVector(inward, 0.22).addScaledVector(upDir, 0.26), sO, matO);
    const c3 = putAtom(anchor.clone().addScaledVector(inward, 0.22).addScaledVector(upDir, -0.24), sC, matC);
    const c2 = putAtom(anchor.clone().addScaledVector(inward, 0.52).addScaledVector(upDir, -0.18), sC, matC);
    const c1 = putAtom(anchor.clone().addScaledVector(inward, 0.58).addScaledVector(upDir, 0.14), sC, matC);
    addBond(group, c4, oRing, 0.042, matBond);
    addBond(group, oRing, c1, 0.042, matBond);
    addBond(group, c4, c3, 0.042, matBond);
    addBond(group, c3, c2, 0.042, matBond);
    addBond(group, c2, c1, 0.042, matBond);

    if (genetics.sugar === 'ribose') {
      const ohO = putAtom(c2.clone().addScaledVector(upDir, -0.26).addScaledVector(side, 0.16), sO, matO);
      const ohH = putAtom(ohO.clone().addScaledVector(upDir, -0.18), sH, matH);
      addBond(group, c2, ohO, 0.04, matBond);
      addBond(group, ohO, ohH, 0.03, matBond);
    } else {
      const h2 = putAtom(c2.clone().addScaledVector(upDir, -0.22), sH, matH);
      addBond(group, c2, h2, 0.03, matBond);
    }
    return c1;
  };

  const renderCustomMolAt = (mol: CustomMolecule, origin: THREE.Vector3, inwardDir: THREE.Vector3, scale: number) => {
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(inwardDir, up).normalize();
    const posMap = new Map<number, THREE.Vector3>();
    for (const a of mol.atoms) {
      const info = ELEMENT_CATALOG[a.element];
      const p = origin
        .clone()
        .addScaledVector(inwardDir, a.x * scale)
        .addScaledVector(up, a.y * scale)
        .addScaledVector(side, a.z * scale);
      posMap.set(a.id, p);
      const geom = new THREE.SphereGeometry(info.radius * 0.68, 10, 10);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(info.color),
        roughness: 0.3,
        metalness: a.element === 'Fe' || a.element === 'Cu' ? 0.45 : 0.1,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.copy(p);
      group.add(mesh);
    }
    for (const b of mol.bonds) {
      const p1 = posMap.get(b.a);
      const p2 = posMap.get(b.b);
      if (p1 && p2) addBond(group, p1, p2, 0.036, matBond);
    }
  };

  const steps = 12;
  const twistRate = 0.52 + genetics.supercoilDensity * 0.26;
  const grooveOffset = 2.25;
  const radius = 2.45;
  const rise = 0.85;
  let prevS1: THREE.Vector3 | null = null;
  let prevS2: THREE.Vector3 | null = null;

  for (let i = 0; i < steps; i++) {
    const y = (i - (steps - 1) / 2) * rise;
    const a1 = i * twistRate;
    const a2 = a1 + grooveOffset;
    const out1 = new THREE.Vector3(Math.cos(a1), 0, Math.sin(a1));
    const out2 = new THREE.Vector3(Math.cos(a2), 0, Math.sin(a2));
    const up = new THREE.Vector3(0, 1, 0);
    const bb1Pos = out1.clone().multiplyScalar(radius).add(new THREE.Vector3(0, y, 0));
    const bb2Pos = out2.clone().multiplyScalar(radius).add(new THREE.Vector3(0, y, 0));

    let bb1Anchor = bb1Pos;
    let bb2Anchor = bb2Pos;
    if (customBackbone && customBackbone.atoms.length > 0) {
      renderCustomMolAt(customBackbone, bb1Pos, out1.clone().negate(), 0.24);
      renderCustomMolAt(customBackbone, bb2Pos, out2.clone().negate(), 0.24);
    } else {
      bb1Anchor = buildBackboneUnit(bb1Pos, out1, up);
      bb2Anchor = buildBackboneUnit(bb2Pos, out2, up.clone().negate());
    }

    const s1Anchor = bb1Pos.clone().addScaledVector(out1, -0.45);
    const s2Anchor = bb2Pos.clone().addScaledVector(out2, -0.45);
    addBond(group, bb1Anchor, s1Anchor, 0.045, matBond);
    addBond(group, bb2Anchor, s2Anchor, 0.045, matBond);
    if (prevS1) addBond(group, prevS1, bb1Anchor, 0.045, matBond);
    if (prevS2) addBond(group, prevS2, bb2Anchor, 0.045, matBond);
    prevS1 = s1Anchor;
    prevS2 = s2Anchor;

    const baseStart1 = buildSugarUnit(s1Anchor, out1.clone().negate(), up);
    const baseStart2 = buildSugarUnit(s2Anchor, out2.clone().negate(), up.clone().negate());

    if (customBases.length > 0) {
      const baseMol = customBases[i % customBases.length];
      const rungDir = new THREE.Vector3().subVectors(baseStart2, baseStart1).normalize();
      renderCustomMolAt(baseMol, baseStart1.clone().addScaledVector(rungDir, 0.55), rungDir, 0.34);
      renderCustomMolAt(baseMol, baseStart2.clone().addScaledVector(rungDir, -0.55), rungDir.clone().negate(), 0.34);
      addBond(group, baseStart1.clone().lerp(baseStart2, 0.44), baseStart1.clone().lerp(baseStart2, 0.56), 0.025, matHBond);
      continue;
    }

    const dir = new THREE.Vector3().subVectors(baseStart2, baseStart1);
    const dist = dir.length();
    const u = dir.clone().normalize();
    const perp = new THREE.Vector3(-u.z, 0, u.x).normalize();
    const isTriple = (i % 4) / 4 < genetics.gcRatio;

    const p1 = putAtom(baseStart1.clone().addScaledVector(u, dist * 0.14), sN, matN);
    const p2 = putAtom(p1.clone().addScaledVector(perp, 0.24).addScaledVector(u, 0.18), sC, matC);
    const p3 = putAtom(p1.clone().addScaledVector(perp, -0.24).addScaledVector(u, 0.18), sC, matC);
    const p4 = putAtom(p2.clone().addScaledVector(u, 0.24), sN, matN);
    const p5 = putAtom(p3.clone().addScaledVector(u, 0.24), sC, matC);
    const p6 = putAtom(baseStart1.clone().addScaledVector(u, dist * 0.42), sN, matN);
    [
      [baseStart1, p1], [p1, p2], [p1, p3], [p2, p4], [p3, p5], [p4, p6], [p5, p6],
    ].forEach(([a, b]) => addBond(group, a, b, 0.04, matBond));

    if (genetics.baseAlphabet === 'hachimoji_8' && i % 2 === 1) {
      addBond(group, p2, putAtom(p2.clone().addScaledVector(perp, 0.24), sO, matO), 0.036, matBond);
      addBond(group, p3, putAtom(p3.clone().addScaledVector(perp, -0.24), sN, matN), 0.036, matBond);
    } else if (genetics.baseAlphabet === 'keto_enol_6') {
      const subN = putAtom(p2.clone().addScaledVector(perp, 0.24), sN, matN);
      addBond(group, p2, subN, 0.036, matBond);
      addBond(group, subN, putAtom(subN.clone().addScaledVector(perp, 0.16), sH, matH), 0.028, matBond);
    } else {
      addBond(group, p2, putAtom(p2.clone().addScaledVector(perp, 0.22), sO, matO), 0.036, matBond);
    }

    const q1 = putAtom(baseStart2.clone().addScaledVector(u, -dist * 0.14), sN, matN);
    const q2 = putAtom(q1.clone().addScaledVector(perp, 0.26).addScaledVector(u, -0.18), sC, matC);
    const q3 = putAtom(q1.clone().addScaledVector(perp, -0.26).addScaledVector(u, -0.18), sN, matN);
    const q4 = putAtom(q2.clone().addScaledVector(u, -0.24), sC, matC);
    const q5 = putAtom(q3.clone().addScaledVector(u, -0.24), sC, matC);
    const q6 = putAtom(baseStart2.clone().addScaledVector(u, -dist * 0.42), sN, matN);
    [
      [baseStart2, q1], [q1, q2], [q1, q3], [q2, q4], [q3, q5], [q4, q6], [q5, q6],
    ].forEach(([a, b]) => addBond(group, a, b, 0.04, matBond));

    if (genetics.baseAlphabet === 'metal_pair_4') {
      const midMetal = putAtom(p6.clone().lerp(q6, 0.5), sHeavy, matCu);
      addBond(group, p6, midMetal, 0.042, matBond);
      addBond(group, q6, midMetal, 0.042, matBond);
    } else {
      const hbOffsets = isTriple ? [-0.14, 0, 0.14] : [-0.1, 0.1];
      for (const off of hbOffsets) {
        const ha = p6.clone().addScaledVector(perp, off);
        const hb = q6.clone().addScaledVector(perp, off);
        addBond(group, ha, ha.clone().lerp(hb, 0.35), 0.025, matHBond);
        addBond(group, ha.clone().lerp(hb, 0.65), hb, 0.025, matHBond);
      }
    }
  }

  return group;
}
