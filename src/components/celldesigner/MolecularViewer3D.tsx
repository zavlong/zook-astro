import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { BACKBONE_INFO, GeneticConfig } from '../../core/celldesigner/genetics';
import { COFACTOR_INFO, ProteinConfig } from '../../core/celldesigner/proteins';
import { clamp } from '../../core/math/mathUtils';

interface MolecularViewer3DProps {
  mode: 'dna' | 'protein';
  genetics: GeneticConfig;
  protein: ProteinConfig;
}

function addBond(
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

function buildDnaHelixGroup(genetics: GeneticConfig): THREE.Group {
  const group = new THREE.Group();
  const bbInfo = BACKBONE_INFO[genetics.backbone];

  const matC = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.1 });
  const matN = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.3, metalness: 0.1 });
  const matO = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.1 });
  const matH = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.05 });
  const matBB = new THREE.MeshStandardMaterial({ color: new THREE.Color(bbInfo.color), roughness: 0.28, metalness: 0.15 });
  const matBond = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5 });
  const matHBond = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.4, transparent: true, opacity: 0.75 });

  const sphereC = new THREE.SphereGeometry(0.16, 12, 12);
  const sphereN = new THREE.SphereGeometry(0.17, 12, 12);
  const sphereO = new THREE.SphereGeometry(0.17, 12, 12);
  const sphereH = new THREE.SphereGeometry(0.095, 10, 10);
  const sphereBB = new THREE.SphereGeometry(0.24, 14, 14);

  const addAtom = (pos: THREE.Vector3, geom: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.copy(pos);
    group.add(m);
    return pos;
  };

  const steps = 13;
  const twistRate = 0.52 + genetics.supercoilDensity * 0.28;
  const grooveOffset = 2.25; // Asymmetric offset creates realistic Major & Minor grooves
  const radius = 2.15;
  const rise = 0.78;

  let prevP1: THREE.Vector3 | null = null;
  let prevP2: THREE.Vector3 | null = null;

  for (let i = 0; i < steps; i++) {
    const y = (i - (steps - 1) / 2) * rise;
    const a1 = i * twistRate;
    const a2 = a1 + grooveOffset;

    // Strand 1 & Strand 2 Backbone Atoms
    const p1 = addAtom(new THREE.Vector3(Math.cos(a1) * radius, y, Math.sin(a1) * radius), sphereBB, matBB);
    const p2 = addAtom(new THREE.Vector3(Math.cos(a2) * radius, y, Math.sin(a2) * radius), sphereBB, matBB);

    // Flanking Oxygen atoms on backbone
    const o1a = addAtom(p1.clone().add(new THREE.Vector3(Math.cos(a1) * 0.28, 0.14, Math.sin(a1) * 0.28)), sphereO, matO);
    const o2a = addAtom(p2.clone().add(new THREE.Vector3(Math.cos(a2) * 0.28, -0.14, Math.sin(a2) * 0.28)), sphereO, matO);
    addBond(group, p1, o1a, 0.045, matBond);
    addBond(group, p2, o2a, 0.045, matBond);

    // Sugar ring anchor moving inward
    const s1 = addAtom(
      new THREE.Vector3(Math.cos(a1 - 0.22) * (radius * 0.74), y + 0.08, Math.sin(a1 - 0.22) * (radius * 0.74)),
      sphereC,
      matC
    );
    const s2 = addAtom(
      new THREE.Vector3(Math.cos(a2 + 0.22) * (radius * 0.74), y - 0.08, Math.sin(a2 + 0.22) * (radius * 0.74)),
      sphereC,
      matC
    );
    addBond(group, p1, s1, 0.05, matBond);
    addBond(group, p2, s2, 0.05, matBond);

    // Sugar hydrogens & ring oxygen
    const h1 = addAtom(s1.clone().add(new THREE.Vector3(0, 0.24, 0)), sphereH, matH);
    const h2 = addAtom(s2.clone().add(new THREE.Vector3(0, -0.24, 0)), sphereH, matH);
    addBond(group, s1, h1, 0.03, matBond);
    addBond(group, s2, h2, 0.03, matBond);

    if (prevP1) addBond(group, prevP1, s1, 0.05, matBond);
    if (prevP2) addBond(group, prevP2, s2, 0.05, matBond);
    prevP1 = p1;
    prevP2 = p2;

    // Purine-Pyrimidine base-pair rung across the helix
    const dir = new THREE.Vector3().subVectors(s2, s1);
    const dist = dir.length();
    const u = dir.clone().normalize();
    const perp = new THREE.Vector3(-u.z, 0, u.x).normalize();

    const isTriple = (i % 4) / 4 < genetics.gcRatio;
    const mid = s1.clone().addScaledVector(u, dist * 0.52);

    // Pyrimidine ring (left) & Purine ring (right)
    const b1a = addAtom(s1.clone().addScaledVector(u, dist * 0.22), sphereN, matN);
    const b1b = addAtom(b1a.clone().addScaledVector(perp, 0.26).addScaledVector(u, 0.22), sphereC, matC);
    const b1c = addAtom(b1a.clone().addScaledVector(perp, -0.26).addScaledVector(u, 0.22), sphereN, matN);
    const b1d = addAtom(mid.clone().addScaledVector(u, -0.22), sphereC, matC);
    addBond(group, s1, b1a, 0.045, matBond);
    addBond(group, b1a, b1b, 0.045, matBond);
    addBond(group, b1a, b1c, 0.045, matBond);
    addBond(group, b1b, b1d, 0.045, matBond);
    addBond(group, b1c, b1d, 0.045, matBond);

    const b2a = addAtom(s2.clone().addScaledVector(u, -dist * 0.22), sphereN, matN);
    const b2b = addAtom(b2a.clone().addScaledVector(perp, 0.28).addScaledVector(u, -0.22), sphereC, matC);
    const b2c = addAtom(b2a.clone().addScaledVector(perp, -0.28).addScaledVector(u, -0.22), sphereN, matN);
    const b2d = addAtom(mid.clone().addScaledVector(u, 0.22), sphereN, matN);
    addBond(group, s2, b2a, 0.045, matBond);
    addBond(group, b2a, b2b, 0.045, matBond);
    addBond(group, b2a, b2c, 0.045, matBond);
    addBond(group, b2b, b2d, 0.045, matBond);
    addBond(group, b2c, b2d, 0.045, matBond);

    // Dashed Hydrogen Bonds (2 or 3)
    const hbOffsets = isTriple ? [-0.14, 0, 0.14] : [-0.1, 0.1];
    for (const off of hbOffsets) {
      const ha = b1d.clone().addScaledVector(perp, off);
      const hb = b2d.clone().addScaledVector(perp, off);
      const seg1 = ha.clone().lerp(hb, 0.35);
      const seg2 = ha.clone().lerp(hb, 0.65);
      addBond(group, ha, seg1, 0.025, matHBond);
      addBond(group, seg2, hb, 0.025, matHBond);
    }
  }

  return group;
}

function buildProteinRibbonGroup(protein: ProteinConfig): THREE.Group {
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

  // 1. Build folded backbone segments based on chosen architecture
  const pts: THREE.Vector3[] = [];
  const totalPts = 140;
  const helixFreq = 6 + Math.round(protein.helixRatio * 10);

  for (let i = 0; i <= totalPts; i++) {
    const t = i / totalPts;
    const angle = t * Math.PI * 2;

    if (protein.fold === 'globin_alpha') {
      // Globin multi-helix bundle wrapping a central cofactor pocket
      const lobe = Math.sin(t * Math.PI * 4) * 1.45;
      const hx = Math.cos(angle * 2) * (1.8 + lobe * 0.45) + Math.cos(t * Math.PI * helixFreq) * 0.34;
      const hy = Math.sin(t * Math.PI * 3) * 1.7 + Math.sin(t * Math.PI * helixFreq) * 0.34;
      const hz = Math.sin(angle * 2) * (1.7 - lobe * 0.35) + Math.cos(t * Math.PI * 5) * 0.45;
      pts.push(new THREE.Vector3(hx, hy, hz));
    } else if (protein.fold === 'beta_barrel') {
      // Transmembrane beta-barrel cylinder
      const strand = Math.floor(t * 8);
      const localT = (t * 8) % 1;
      const dir = strand % 2 === 0 ? 1 : -1;
      const y = (localT - 0.5) * 3.4 * dir;
      const barrelAngle = (strand / 8) * Math.PI * 2 + localT * 0.18;
      const r = 1.85 + Math.sin(localT * Math.PI) * 0.15;
      pts.push(new THREE.Vector3(Math.cos(barrelAngle) * r, y, Math.sin(barrelAngle) * r));
    } else if (protein.fold === 'tim_barrel') {
      // Alternating inner beta-strands & outer alpha-helices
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
      // Cryo-antifreeze beta-solenoid coil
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
  const ribbonMesh = new THREE.Mesh(ribbonGeom, ribbonMat);
  group.add(ribbonMesh);

  // 2. Disulfide bridges (yellow S-S sticks)
  const sMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3 });
  for (let b = 0; b < protein.disulfideBridges; b++) {
    const pA = curve.getPoint((0.12 + b * 0.15) % 0.95);
    const pB = curve.getPoint((0.55 + b * 0.13) % 0.95);
    if (pA.distanceTo(pB) < 3.4) {
      addBond(group, pA, pB, 0.055, sMat);
    }
  }

  // 3. Bound Cofactor nestled inside the active-site pocket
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
    // Fe4S4 Cubane Cluster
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
    // Planar Porphyrin / Chlorin Macrocycle + Coordinated Metal + O2 Ligand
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
    const metalSphere = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 14), metalMat);
    cofGroup.add(metalSphere);

    // Bound O2 / ligand spheres
    const lig1 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), ligandMat);
    lig1.position.set(0, 0.42, 0.12);
    const lig2 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), ligandMat);
    lig2.position.set(0.18, 0.68, 0.22);
    cofGroup.add(lig1, lig2);
  }

  group.add(cofGroup);
  return group;
}

export const MolecularViewer3D: React.FC<MolecularViewer3DProps> = ({
  mode,
  genetics,
  protein,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rotRef = useRef({ x: 0.15, y: 0, zoom: 1, dragging: false, lastX: 0, lastY: 0 });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0, 10.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dir1.position.set(6, 8, 9);
    const dir2 = new THREE.DirectionalLight(0x38bdf8, 0.55);
    dir2.position.set(-7, -5, -4);
    scene.add(ambient, dir1, dir2);

    const modelGroup =
      mode === 'dna' ? buildDnaHelixGroup(genetics) : buildProteinRibbonGroup(protein);
    scene.add(modelGroup);

    let rafId = 0;
    const animate = () => {
      const r = rotRef.current;
      if (!r.dragging) {
        r.y += 0.0055;
      }
      modelGroup.rotation.x = r.x;
      modelGroup.rotation.y = r.y;
      camera.position.z = clamp(10.5 / r.zoom, 5.2, 18);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const dom = renderer.domElement;
    const onDown = (e: PointerEvent) => {
      rotRef.current.dragging = true;
      rotRef.current.lastX = e.clientX;
      rotRef.current.lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!rotRef.current.dragging) return;
      const dx = e.clientX - rotRef.current.lastX;
      const dy = e.clientY - rotRef.current.lastY;
      rotRef.current.lastX = e.clientX;
      rotRef.current.lastY = e.clientY;
      rotRef.current.y += dx * 0.01;
      rotRef.current.x = clamp(rotRef.current.x + dy * 0.01, -1.4, 1.4);
    };
    const onUp = () => {
      rotRef.current.dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      rotRef.current.zoom = clamp(rotRef.current.zoom * (e.deltaY > 0 ? 0.92 : 1.08), 0.6, 2.1);
    };

    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.removeEventListener('wheel', onWheel);
      renderer.dispose();
      if (dom.parentElement === container) {
        container.removeChild(dom);
      }
    };
  }, [mode, genetics, protein]);

  const bbColor = BACKBONE_INFO[genetics.backbone].color;

  return (
    <div className="w-full h-full relative bg-gradient-to-br from-slate-950 via-[#070d1f] to-slate-950 overflow-hidden select-none">
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* CPK / Protein Legend Overlay */}
      <div className="pointer-events-none absolute top-4 left-4 bg-slate-950/80 backdrop-blur-md border border-slate-800 rounded-xl p-3 text-[11px] font-mono space-y-1.5">
        {mode === 'dna' ? (
          <>
            <div className="text-white font-bold uppercase tracking-wider text-[10px] mb-1">
              3D Ball-and-Stick Helix (CPK)
            </div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-slate-50 inline-block" /> Hydrogen (H)</div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> Oxygen (O)</div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" /> Nitrogen (N)</div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-slate-700 border border-slate-500 inline-block" /> Carbon (C)</div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: bbColor }} />
              Backbone ({BACKBONE_INFO[genetics.backbone].short})
            </div>
          </>
        ) : (
          <>
            <div className="text-white font-bold uppercase tracking-wider text-[10px] mb-1">
              {protein.name}
            </div>
            <div className="text-cyan-300 text-[10px]">
              Cofactor: {COFACTOR_INFO[protein.cofactor].label}
            </div>
            <div className="text-slate-400 text-[10px]">
              Disulfide Bridges: {protein.disulfideBridges} &bull; α-Helix: {Math.round(protein.helixRatio * 100)}%
            </div>
          </>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-slate-950/75 backdrop-blur-md border border-slate-800/80 text-[10px] font-mono text-slate-400">
        <span className="text-cyan-300">Drag</span> to rotate 3D molecule &bull; <span className="text-cyan-300">Scroll</span> to zoom
      </div>
    </div>
  );
};
