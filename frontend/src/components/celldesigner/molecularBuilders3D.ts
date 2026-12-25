import * as THREE from 'three';
import { CustomMolecule, ELEMENT_CATALOG } from '../../core/celldesigner/customMolecule';
import { GeneticConfig } from '../../core/celldesigner/genetics';
import { COFACTOR_INFO, ProteinConfig } from '../../core/celldesigner/proteins';

export function addBond(
  parent: THREE.Group,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  mat: THREE.Material
) {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  if (len < 0.001) return;
  const geom = new THREE.CylinderGeometry(radius, radius, len, 8);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
}

/**
 * Builds a chemically detailed 3D ball-and-stick genetic double helix whose
 * backbone functional groups (PO4, PNA amide, PS, BO4), sugar rings
 * (deoxyribose, ribose + 2'-OH, threose 4-ring, acyclic GNA), and purine/pyrimidine
 * base-pair rings & substituents visibly update with `genetics`.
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
  const matHBond = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, transparent: true, opacity: 0.78 });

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

  const buildBackboneUnit = (
    center: THREE.Vector3,
    outDir: THREE.Vector3,
    upDir: THREE.Vector3
  ) => {
    const side = new THREE.Vector3().crossVectors(outDir, upDir).normalize();
    if (genetics.backbone === 'peptide_pna') {
      // Uncharged Peptide Amide: -NH-CH2-C(=O)-
      const nPos = putAtom(center.clone().addScaledVector(upDir, -0.14), sN, matN);
      const hPos = putAtom(nPos.clone().addScaledVector(outDir, 0.22), sH, matH);
      const cPos = putAtom(center.clone().addScaledVector(upDir, 0.16), sC, matC);
      const oPos = putAtom(cPos.clone().addScaledVector(outDir, 0.26).addScaledVector(side, 0.12), sO, matO);
      addBond(group, nPos, hPos, 0.032, matBond);
      addBond(group, nPos, cPos, 0.048, matBond);
      addBond(group, cPos, oPos, 0.045, matBond);
      return cPos;
    }

    // Tetrahedral Phosphorus / Sulfur-Phosphorus / Borate unit
    const coreMat =
      genetics.backbone === 'borate_ester'
        ? matB
        : genetics.backbone === 'phosphorothioate'
        ? matP
        : matP;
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

  const buildSugarUnit = (
    anchor: THREE.Vector3,
    inward: THREE.Vector3,
    upDir: THREE.Vector3
  ): THREE.Vector3 => {
    const side = new THREE.Vector3().crossVectors(inward, upDir).normalize();
    if (genetics.sugar === 'glycerol_gna') {
      // Acyclic 3-carbon glycol chain (no closed ring)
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
      // 4-membered tetrose ring (3 C + 1 O)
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

    // 5-membered Furanose ring (Deoxyribose or Ribose with 2'-OH)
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

    // 2'-OH Hydroxyl group distinguishes Ribose (RNA) from Deoxyribose (DNA)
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

  const steps = 12;
  const twistRate = 0.52 + genetics.supercoilDensity * 0.26;
  const grooveOffset = 2.25;
  const radius = 2.45;
  const rise = 0.85;

  const renderCustomMolAt = (
    mol: CustomMolecule,
    origin: THREE.Vector3,
    inwardDir: THREE.Vector3,
    scale: number
  ) => {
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

    // If custom nucleobases are slotted in the Gene Strand Sequence, render them!
    if (customBases.length > 0) {
      const baseMol = customBases[i % customBases.length];
      const rungDir = new THREE.Vector3().subVectors(baseStart2, baseStart1).normalize();
      renderCustomMolAt(
        baseMol,
        baseStart1.clone().addScaledVector(rungDir, 0.55),
        rungDir,
        0.34
      );
      renderCustomMolAt(
        baseMol,
        baseStart2.clone().addScaledVector(rungDir, -0.55),
        rungDir.clone().negate(),
        0.34
      );
      // Central H-bonds bridging the two custom bases
      const mid1 = baseStart1.clone().lerp(baseStart2, 0.44);
      const mid2 = baseStart1.clone().lerp(baseStart2, 0.56);
      addBond(group, mid1, mid2, 0.025, matHBond);
      continue;
    }

    // Base-pair rung connecting baseStart1 -> baseStart2
    const dir = new THREE.Vector3().subVectors(baseStart2, baseStart1);
    const dist = dir.length();
    const u = dir.clone().normalize();
    const perp = new THREE.Vector3(-u.z, 0, u.x).normalize();

    const isTriple = (i % 4) / 4 < genetics.gcRatio;

    // 6-ring Pyrimidine (left)
    const p1 = putAtom(baseStart1.clone().addScaledVector(u, dist * 0.14), sN, matN);
    const p2 = putAtom(p1.clone().addScaledVector(perp, 0.24).addScaledVector(u, 0.18), sC, matC);
    const p3 = putAtom(p1.clone().addScaledVector(perp, -0.24).addScaledVector(u, 0.18), sC, matC);
    const p4 = putAtom(p2.clone().addScaledVector(u, 0.24), sN, matN);
    const p5 = putAtom(p3.clone().addScaledVector(u, 0.24), sC, matC);
    const p6 = putAtom(baseStart1.clone().addScaledVector(u, dist * 0.42), sN, matN);
    addBond(group, baseStart1, p1, 0.04, matBond);
    addBond(group, p1, p2, 0.04, matBond);
    addBond(group, p1, p3, 0.04, matBond);
    addBond(group, p2, p4, 0.04, matBond);
    addBond(group, p3, p5, 0.04, matBond);
    addBond(group, p4, p6, 0.04, matBond);
    addBond(group, p5, p6, 0.04, matBond);

    // Exocyclic =O or -NH2 / -SH substituents depending on BaseAlphabet
    if (genetics.baseAlphabet === 'hachimoji_8' && i % 2 === 1) {
      const subO = putAtom(p2.clone().addScaledVector(perp, 0.24), sO, matO);
      const subN = putAtom(p3.clone().addScaledVector(perp, -0.24), sN, matN);
      addBond(group, p2, subO, 0.036, matBond);
      addBond(group, p3, subN, 0.036, matBond);
    } else if (genetics.baseAlphabet === 'keto_enol_6') {
      const subN = putAtom(p2.clone().addScaledVector(perp, 0.24), sN, matN);
      const subH1 = putAtom(subN.clone().addScaledVector(perp, 0.16), sH, matH);
      addBond(group, p2, subN, 0.036, matBond);
      addBond(group, subN, subH1, 0.028, matBond);
    } else {
      const subO = putAtom(p2.clone().addScaledVector(perp, 0.22), sO, matO);
      addBond(group, p2, subO, 0.036, matBond);
    }

    // Fused 6+5 Purine (right)
    const q1 = putAtom(baseStart2.clone().addScaledVector(u, -dist * 0.14), sN, matN);
    const q2 = putAtom(q1.clone().addScaledVector(perp, 0.26).addScaledVector(u, -0.18), sC, matC);
    const q3 = putAtom(q1.clone().addScaledVector(perp, -0.26).addScaledVector(u, -0.18), sN, matN);
    const q4 = putAtom(q2.clone().addScaledVector(u, -0.24), sC, matC);
    const q5 = putAtom(q3.clone().addScaledVector(u, -0.24), sC, matC);
    const q6 = putAtom(baseStart2.clone().addScaledVector(u, -dist * 0.42), sN, matN);
    addBond(group, baseStart2, q1, 0.04, matBond);
    addBond(group, q1, q2, 0.04, matBond);
    addBond(group, q1, q3, 0.04, matBond);
    addBond(group, q2, q4, 0.04, matBond);
    addBond(group, q3, q5, 0.04, matBond);
    addBond(group, q4, q6, 0.04, matBond);
    addBond(group, q5, q6, 0.04, matBond);

    // Metal coordination bridge vs dashed Hydrogen bonds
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

export function buildProteinRibbonGroup(protein: ProteinConfig): THREE.Group {
  const group = new THREE.Group();
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(protein.ribbonColor),
    roughness: 0.32,
    metalness: 0.08,
  });
  const loopMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(protein.ribbonColor).multiplyScalar(0.85),
    roughness: 0.4,
    metalness: 0.05,
  });

  const pts: THREE.Vector3[] = [];
  const totalPts = 140;
  const helixFreq = 6 + Math.round(protein.helixRatio * 10);

  for (let i = 0; i <= totalPts; i++) {
    const t = i / totalPts;
    const angle = t * Math.PI * 2;

    if (protein.fold === 'globin_alpha') {
      const lobe = Math.sin(t * Math.PI * 4) * 1.45;
      const hx = Math.cos(angle * 2) * (1.8 + lobe * 0.45) + Math.cos(t * Math.PI * helixFreq) * 0.34;
      const hy = Math.sin(t * Math.PI * 3) * 1.7 + Math.sin(t * Math.PI * helixFreq) * 0.34;
      const hz = Math.sin(angle * 2) * (1.7 - lobe * 0.35) + Math.cos(t * Math.PI * 5) * 0.45;
      pts.push(new THREE.Vector3(hx, hy, hz));
    } else if (protein.fold === 'beta_barrel') {
      const strand = Math.floor(t * 8);
      const localT = (t * 8) % 1;
      const dir = strand % 2 === 0 ? 1 : -1;
      const y = (localT - 0.5) * 3.4 * dir;
      const barrelAngle = (strand / 8) * Math.PI * 2 + localT * 0.18;
      const r = 1.85 + Math.sin(localT * Math.PI) * 0.15;
      pts.push(new THREE.Vector3(Math.cos(barrelAngle) * r, y, Math.sin(barrelAngle) * r));
    } else if (protein.fold === 'tim_barrel') {
      const outer = Math.sin(t * Math.PI * 8) > 0;
      const r = outer ? 2.45 : 1.15;
      const coil = outer ? Math.sin(t * Math.PI * helixFreq) * 0.28 : 0;
      pts.push(
        new THREE.Vector3(
          Math.cos(angle * 4) * r + coil,
          Math.sin(t * Math.PI * 8) * 1.65,
          Math.sin(angle * 4) * r + coil
        )
      );
    } else {
      const turns = 5.5;
      const y = (t - 0.5) * 4.2;
      const a = t * Math.PI * 2 * turns;
      const tri = 1 + 0.22 * Math.cos(a * 3);
      pts.push(new THREE.Vector3(Math.cos(a) * 1.55 * tri, y, Math.sin(a) * 1.55 * tri));
    }
  }

  const curve = new THREE.CatmullRomCurve3(pts);
  const tubeRadius = 0.14 + protein.helixRatio * 0.08;
  const ribbonGeom = new THREE.TubeGeometry(curve, 220, tubeRadius, 10, false);
  group.add(new THREE.Mesh(ribbonGeom, ribbonMat));

  const sMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3 });
  for (let b = 0; b < protein.disulfideBridges; b++) {
    const pA = curve.getPoint((0.12 + b * 0.15) % 0.95);
    const pB = curve.getPoint((0.55 + b * 0.13) % 0.95);
    if (pA.distanceTo(pB) < 3.4) {
      addBond(group, pA, pB, 0.055, sMat);
    }
  }

  const cofInfo = COFACTOR_INFO[protein.cofactor];
  const cofGroup = new THREE.Group();
  cofGroup.position.set(0.25, 0.05, 0.2);
  cofGroup.rotation.set(0.45, 0.3, -0.35);

  const metalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cofInfo.metalColor),
    roughness: 0.2,
    metalness: 0.45,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cofInfo.ringColor),
    roughness: 0.35,
  });
  const ligandMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cofInfo.ligandColor),
    roughness: 0.25,
  });

  if (protein.cofactor === 'fe_s_cluster') {
    const offsets = [
      [-0.35, -0.35, -0.35],
      [0.35, 0.35, -0.35],
      [0.35, -0.35, 0.35],
      [-0.35, 0.35, 0.35],
    ];
    const sOffsets = [
      [0.35, -0.35, -0.35],
      [-0.35, 0.35, -0.35],
      [-0.35, -0.35, 0.35],
      [0.35, 0.35, 0.35],
    ];
    const feGeom = new THREE.SphereGeometry(0.18, 12, 12);
    const sGeom = new THREE.SphereGeometry(0.16, 12, 12);
    const fePts = offsets.map((o) => {
      const m = new THREE.Mesh(feGeom, metalMat);
      m.position.set(o[0], o[1], o[2]);
      cofGroup.add(m);
      return m.position;
    });
    const sPts = sOffsets.map((o) => {
      const m = new THREE.Mesh(sGeom, ligandMat);
      m.position.set(o[0], o[1], o[2]);
      cofGroup.add(m);
      return m.position;
    });
    for (const fp of fePts) {
      for (const sp of sPts) {
        if (fp.distanceTo(sp) < 0.85) addBond(cofGroup, fp, sp, 0.045, ringMat);
      }
    }
  } else {
    const ringPts: THREE.Vector3[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const r = k % 2 === 0 ? 0.82 : 0.65;
      ringPts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    for (let k = 0; k < 8; k++) {
      addBond(cofGroup, ringPts[k], ringPts[(k + 1) % 8], 0.055, ringMat);
      if (k % 2 === 0) {
        addBond(cofGroup, new THREE.Vector3(0, 0, 0), ringPts[k], 0.04, loopMat);
      }
    }
    cofGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 14), metalMat));

    const lig1 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), ligandMat);
    lig1.position.set(0, 0.42, 0.12);
    const lig2 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), ligandMat);
    lig2.position.set(0.18, 0.68, 0.22);
    cofGroup.add(lig1, lig2);
  }

  group.add(cofGroup);
  return group;
}

/**
 * Builds a 3D ball-and-stick group for a user-designed CustomMolecule,
 * tagging each atom mesh with `userData.atomId` for raycast editing.
 */
export function buildCustomMoleculeGroup(
  mol: CustomMolecule,
  selectedAtomId: number | null
): THREE.Group {
  const group = new THREE.Group();
  const matBond = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42 });
  const matSelect = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x0891b2,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0.45,
  });

  const atomMap = new Map<number, THREE.Vector3>();
  for (const atom of mol.atoms) {
    const info = ELEMENT_CATALOG[atom.element];
    const pos = new THREE.Vector3(atom.x, atom.y, atom.z);
    atomMap.set(atom.id, pos);

    const geom = new THREE.SphereGeometry(info.radius * 1.15, 16, 16);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(info.color),
      roughness: 0.3,
      metalness: atom.element === 'Fe' || atom.element === 'Cu' ? 0.45 : 0.1,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.copy(pos);
    mesh.userData.atomId = atom.id;
    group.add(mesh);

    if (selectedAtomId === atom.id) {
      const halo = new THREE.Mesh(new THREE.SphereGeometry(info.radius * 1.55, 16, 16), matSelect);
      halo.position.copy(pos);
      group.add(halo);
    }
  }

  for (const bond of mol.bonds) {
    const p1 = atomMap.get(bond.a);
    const p2 = atomMap.get(bond.b);
    if (!p1 || !p2) continue;

    const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
    const ref = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const perp = new THREE.Vector3().crossVectors(dir, ref).normalize();

    if (bond.order === 1) {
      addBond(group, p1, p2, 0.055, matBond);
    } else if (bond.order === 2) {
      addBond(group, p1.clone().addScaledVector(perp, 0.065), p2.clone().addScaledVector(perp, 0.065), 0.042, matBond);
      addBond(group, p1.clone().addScaledVector(perp, -0.065), p2.clone().addScaledVector(perp, -0.065), 0.042, matBond);
    } else {
      addBond(group, p1, p2, 0.038, matBond);
      addBond(group, p1.clone().addScaledVector(perp, 0.09), p2.clone().addScaledVector(perp, 0.09), 0.038, matBond);
      addBond(group, p1.clone().addScaledVector(perp, -0.09), p2.clone().addScaledVector(perp, -0.09), 0.038, matBond);
    }
  }

  return group;
}

