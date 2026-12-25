import * as THREE from 'three';
import { CustomMolecule, ELEMENT_CATALOG } from '../../core/celldesigner/customMolecule';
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
  group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 220, tubeRadius, 10, false), ribbonMat));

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
      if (k % 2 === 0) addBond(cofGroup, new THREE.Vector3(0, 0, 0), ringPts[k], 0.04, loopMat);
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
