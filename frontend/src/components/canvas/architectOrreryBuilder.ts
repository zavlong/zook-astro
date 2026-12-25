import * as THREE from 'three';
import { createTSLStarCoronaMaterial } from '../../core/rendering/webgpu';
import {
  ARCHITECT_CLASS_COLORS,
  ArchitectSystem,
  ArchitectViewMode,
  isStarClass,
} from '../../types/architect';
import { clearThreeGroup } from './architectGalaxyBuilder';

export interface OrreryHitTarget {
  mesh: THREE.Mesh;
  bodyIndex: number;
  name: string;
}

/** Rebuilds the 3D orrery or linear track scene graph for the active ArchitectSystem. */
export function rebuildArchitectOrreryGroup(
  orreryGroup: THREE.Group,
  currentSystem: ArchitectSystem | null | undefined,
  viewMode: ArchitectViewMode
): OrreryHitTarget[] {
  clearThreeGroup(orreryGroup);
  const hitTargets: OrreryHitTarget[] = [];
  if (!currentSystem) return hitTargets;

  const starColHex = ARCHITECT_CLASS_COLORS[currentSystem.star.class] || '#fff2a1';
  const starColor = new THREE.Color(starColHex);

  const primaryStarGroup = new THREE.Group();
  const starRadius = Math.max(3, currentSystem.star.size * 0.25);
  const starMesh = new THREE.Mesh(
    new THREE.SphereGeometry(starRadius, 32, 32),
    new THREE.MeshBasicMaterial({ color: starColor })
  );
  primaryStarGroup.add(starMesh);

  const coronaHandle = createTSLStarCoronaMaterial(starColHex, 0.55);
  const coronaMesh = new THREE.Mesh(
    new THREE.SphereGeometry(starRadius * 1.8, 32, 32),
    coronaHandle.material
  );
  primaryStarGroup.add(coronaMesh);
  primaryStarGroup.add(new THREE.PointLight(starColor, 2.5, 800, 0.4));
  orreryGroup.add(primaryStarGroup);

  if (currentSystem.hierarchy === 'circumbinary' && currentSystem.star2) {
    const s2Dist = currentSystem.star2.dist || 14;
    const s2Col = new THREE.Color(ARCHITECT_CLASS_COLORS[currentSystem.star2.class] || '#ffb56b');
    const s2Radius = Math.max(2, currentSystem.star2.size * 0.22);

    const s2OrbitRing = new THREE.Mesh(
      new THREE.RingGeometry(s2Dist - 0.2, s2Dist + 0.2, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffaa00,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.2,
      })
    );
    s2OrbitRing.rotation.x = Math.PI / 2;
    orreryGroup.add(s2OrbitRing);

    const s2Mesh = new THREE.Mesh(
      new THREE.SphereGeometry(s2Radius, 24, 24),
      new THREE.MeshBasicMaterial({ color: s2Col })
    );
    s2Mesh.position.set(s2Dist, 0, 0);
    orreryGroup.add(s2Mesh);
  }

  const { scale, exponent, offset } = currentSystem.scaling;

  currentSystem.bodies.forEach((body, idx) => {
    const exactDist =
      viewMode === 'linear'
        ? offset + (idx + 1) * 22
        : scale * Math.pow(Math.max(0.001, body.sma), exponent) + offset;

    const bodyGroup = new THREE.Group();

    if (body.type === 'belt') {
      const beltCount = 220;
      const instancedBelt = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(0.7, 0),
        new THREE.MeshStandardMaterial({ color: 0x8892a0, roughness: 0.9, metalness: 0.1 }),
        beltCount
      );
      const dummy = new THREE.Object3D();
      for (let i = 0; i < beltCount; i++) {
        const theta = (i / beltCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
        const r = exactDist + (Math.random() - 0.5) * 6;
        const y = (Math.random() - 0.5) * 2.5;
        dummy.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
        dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
        const s = 0.5 + Math.random() * 0.9;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        instancedBelt.setMatrixAt(i, dummy.matrix);
      }
      instancedBelt.instanceMatrix.needsUpdate = true;
      orreryGroup.add(instancedBelt);

      const orbitRing = new THREE.Mesh(
        new THREE.RingGeometry(exactDist - 0.15, exactDist + 0.15, 96),
        new THREE.MeshBasicMaterial({
          color: 0x64748b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.15,
        })
      );
      orbitRing.rotation.x = Math.PI / 2;
      orreryGroup.add(orbitRing);
      return;
    }

    const orbitRing = new THREE.Mesh(
      new THREE.RingGeometry(exactDist - 0.2, exactDist + 0.2, 96),
      new THREE.MeshBasicMaterial({
        color: 0x475569,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.35,
      })
    );
    orbitRing.rotation.x = Math.PI / 2;
    orreryGroup.add(orbitRing);

    const bodyRadius = Math.max(1.4, (body.size || 15) * 0.14);
    const bodyColor = new THREE.Color(ARCHITECT_CLASS_COLORS[body.type] || '#94a3b8');
    const planetMat = isStarClass(body.type)
      ? new THREE.MeshBasicMaterial({ color: bodyColor })
      : new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.7, metalness: 0.15 });

    const planetMesh = new THREE.Mesh(new THREE.SphereGeometry(bodyRadius, 32, 32), planetMat);
    planetMesh.position.set(exactDist, 0, 0);
    bodyGroup.add(planetMesh);

    if (body.ring) {
      const saturnRing = new THREE.Mesh(
        new THREE.RingGeometry(bodyRadius * 1.4, bodyRadius * 2.4, 64),
        new THREE.MeshStandardMaterial({
          color: 0xd4c29d,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
        })
      );
      saturnRing.rotation.x = Math.PI / 2.3;
      saturnRing.rotation.y = 0.2;
      planetMesh.add(saturnRing);
    }

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(bodyRadius * 1.5, 16, 16),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.position.copy(planetMesh.position);
    bodyGroup.add(hitMesh);
    hitTargets.push({ mesh: hitMesh, bodyIndex: idx, name: body.name });

    if (body.moons && body.moons.length > 0) {
      let runningMoonDist = bodyRadius + 2.5;
      body.moons.forEach((moon, mi) => {
        runningMoonDist += (moon.dist || 3.0) * 0.8;
        const moonRadius = Math.max(0.6, (moon.size || 7) * 0.08);
        const moonColHex = ARCHITECT_CLASS_COLORS[moon.type] || '#cbd5e1';

        const moonOrbitMesh = new THREE.Mesh(
          new THREE.RingGeometry(runningMoonDist - 0.08, runningMoonDist + 0.08, 32),
          new THREE.MeshBasicMaterial({
            color: 0x334155,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.35,
          })
        );
        moonOrbitMesh.rotation.x = Math.PI / 2;
        planetMesh.add(moonOrbitMesh);

        const moonMesh = new THREE.Mesh(
          new THREE.SphereGeometry(moonRadius, 16, 16),
          new THREE.MeshStandardMaterial({ color: new THREE.Color(moonColHex) })
        );
        const moonAngle = mi * 1.8;
        moonMesh.position.set(
          Math.cos(moonAngle) * runningMoonDist,
          0,
          Math.sin(moonAngle) * runningMoonDist
        );
        planetMesh.add(moonMesh);

        if (moon.moons && moon.moons.length > 0) {
          let runningSubDist = moonRadius + 1.2;
          moon.moons.forEach((subMoon, smi) => {
            runningSubDist += (subMoon.dist || 2.0) * 0.6;
            const subRadius = Math.max(0.35, (subMoon.size || 5) * 0.06);
            const subColHex = ARCHITECT_CLASS_COLORS[subMoon.type] || '#94a3b8';
            const subMesh = new THREE.Mesh(
              new THREE.SphereGeometry(subRadius, 12, 12),
              new THREE.MeshStandardMaterial({ color: new THREE.Color(subColHex) })
            );
            const subAngle = smi * 2.4;
            subMesh.position.set(
              Math.cos(subAngle) * runningSubDist,
              0,
              Math.sin(subAngle) * runningSubDist
            );
            moonMesh.add(subMesh);
          });
        }
      });
    }

    orreryGroup.add(bodyGroup);
  });

  return hitTargets;
}
