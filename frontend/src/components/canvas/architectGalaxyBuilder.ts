import * as THREE from 'three';
import { createTSLGlowSpriteMaterial } from '../../core/rendering/webgpu';
import {
  ARCHITECT_CLASS_COLORS,
  GalaxySystemNode,
  Hyperlane,
} from '../../types/architect';

export interface GalaxyHitTarget {
  mesh: THREE.Mesh;
  node: GalaxySystemNode;
}

/** Disposes geometries and materials inside a Three.js group before rebuilding. */
export function clearThreeGroup(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  while (group.children.length > 0) {
    const obj = group.children[0];
    group.remove(obj);
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        if (child.geometry) geometries.add(child.geometry);
        const mat = child.material;
        if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
        else if (mat) materials.add(mat);
      } else if (child instanceof THREE.Sprite) {
        // Never dispose `child.geometry`: THREE.Sprite shares a module-level geometry.
        if (child.material) materials.add(child.material);
      }
    });
  }

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

/** Rebuilds 3D galaxy system nodes, TSL corona sprites, and hyperlane links. */
export function rebuildArchitectGalaxyGroup(
  galaxyGroup: THREE.Group,
  hyperlanesGroup: THREE.Group,
  galaxySystems: GalaxySystemNode[],
  hyperlanes: Hyperlane[],
  selectedGalaxyId?: string
): GalaxyHitTarget[] {
  clearThreeGroup(galaxyGroup);
  clearThreeGroup(hyperlanesGroup);

  const hitTargets: GalaxyHitTarget[] = [];

  const lineMaterial = new THREE.LineDashedMaterial({
    color: 0x4fa3ff,
    linewidth: 1,
    scale: 1,
    dashSize: 4,
    gapSize: 3,
    transparent: true,
    opacity: 0.45,
  });

  hyperlanes.forEach(([idA, idB]) => {
    const nodeA = galaxySystems.find((s) => s.id === idA);
    const nodeB = galaxySystems.find((s) => s.id === idB);
    if (nodeA && nodeB) {
      const points = [
        new THREE.Vector3(nodeA.x, nodeA.z || 0, nodeA.y),
        new THREE.Vector3(nodeB.x, nodeB.z || 0, nodeB.y),
      ];
      const geom = new THREE.BufferGeometry().setFromPoints(points);
      const line = new THREE.Line(geom, lineMaterial);
      line.computeLineDistances();
      hyperlanesGroup.add(line);
    }
  });

  const hitGeo = new THREE.SphereGeometry(7, 16, 16);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  galaxySystems.forEach((node) => {
    const sysGroup = new THREE.Group();
    sysGroup.position.set(node.x, node.z || 0, node.y);

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    sysGroup.add(hitMesh);
    hitTargets.push({ mesh: hitMesh, node });

    const isSelected = selectedGalaxyId === node.id;
    const ringGeo = new THREE.RingGeometry(
      isSelected ? 6.5 : 5.5,
      isSelected ? 7.5 : 6.2,
      32
    );
    const ringMat = new THREE.MeshBasicMaterial({
      color: isSelected ? 0xe3a849 : 0x3b82f6,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isSelected ? 0.92 : 0.35,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    sysGroup.add(ringMesh);

    node.stars.forEach((st) => {
      const colHex = ARCHITECT_CLASS_COLORS[st.class] || '#ffffff';
      const starCol = new THREE.Color(colHex);
      const starGeo = new THREE.SphereGeometry(st.size * 0.7, 16, 16);
      const starMat = new THREE.MeshBasicMaterial({ color: starCol });
      const starMesh = new THREE.Mesh(starGeo, starMat);
      starMesh.position.set(st.dx, st.dz || 0, st.dy);
      sysGroup.add(starMesh);

      const glowHandle = createTSLGlowSpriteMaterial({ colorHex: colHex, opacity: 0.45 });
      const haloSprite = new THREE.Sprite(glowHandle.material);
      haloSprite.position.copy(starMesh.position);
      haloSprite.scale.set(st.size * 3.0, st.size * 3.0, 1);
      sysGroup.add(haloSprite);
    });

    if (node.stars.length > 1) {
      const webPoints = node.stars.map((st) => new THREE.Vector3(st.dx, st.dz || 0, st.dy));
      if (webPoints.length > 0) webPoints.push(webPoints[0]);
      const webGeo = new THREE.BufferGeometry().setFromPoints(webPoints);
      const webMat = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.25,
      });
      sysGroup.add(new THREE.Line(webGeo, webMat));
    }

    galaxyGroup.add(sysGroup);
  });

  return hitTargets;
}
