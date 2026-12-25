/**
 * WebGPU TSL & basic material hook for OrbitalStation3D & OrbitalStationShowcaseModel.
 */

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createTSLStationMaterialSet } from '../../../core/rendering/webgpu';
import type { StationVisualProfile } from './stationArchitectureProfile';

export function useStationMaterials(
  empireColor: string,
  isCapital: boolean,
  profile: StationVisualProfile
) {
  const mats = useMemo(() => {
    const tslSet = createTSLStationMaterialSet({
      empireColorHex: empireColor,
      hullBaseHex: profile.hullBaseHex,
      ringBaseHex: profile.ringBaseHex,
      windowDensity: profile.windowDensity,
      conduitGlow: profile.conduitGlow,
      fresnelBoost: profile.fresnelBoost,
    });

    const accentGlowMat = new THREE.MeshBasicMaterial({
      color: empireColor,
      transparent: true,
      opacity: 0.9,
    });
    const amberGlowMat = new THREE.MeshBasicMaterial({
      color: '#f97316',
      transparent: true,
      opacity: 0.92,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.9,
    });
    const radiatorGlowMat = new THREE.MeshBasicMaterial({
      color: profile.techTier >= 4 ? '#38bdf8' : '#fb923c',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const fieldRingMat = new THREE.MeshBasicMaterial({
      color: profile.techTier >= 5 ? '#e0f2fe' : '#38bdf8',
      transparent: true,
      opacity: profile.techTier >= 5 ? 0.88 : 0.72,
    });
    const strobeMat = new THREE.MeshBasicMaterial({
      color: isCapital || profile.techTier >= 5 ? '#fbbf24' : '#38bdf8',
      transparent: true,
      opacity: 0.95,
    });
    const orbitLineMat = new THREE.LineBasicMaterial({
      color: empireColor,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    return {
      ...tslSet,
      accentGlowMat,
      amberGlowMat,
      cyanGlowMat,
      radiatorGlowMat,
      fieldRingMat,
      strobeMat,
      orbitLineMat,
      disposeAll: () => {
        tslSet.dispose();
        accentGlowMat.dispose();
        amberGlowMat.dispose();
        cyanGlowMat.dispose();
        radiatorGlowMat.dispose();
        fieldRingMat.dispose();
        strobeMat.dispose();
        orbitLineMat.dispose();
      },
    };
  }, [
    empireColor,
    isCapital,
    profile.hullBaseHex,
    profile.ringBaseHex,
    profile.windowDensity,
    profile.conduitGlow,
    profile.fresnelBoost,
    profile.techTier,
  ]);

  useEffect(() => {
    return () => {
      mats.disposeAll();
    };
  }, [mats]);

  return mats;
}

export type StationMaterials = ReturnType<typeof useStationMaterials>;
