/**
 * Zook Astro — Detailed Star-Lit 3D Orbiting Space Station Models (6 Distinct Types)
 *
 * Pure rendering layer: renders designation-specific sci-fi orbital station models
 * built from shared module-level Three.js primitive geometries with custom view-space
 * GLSL shaders for brushed titanium hull plating, empire livery stripes, illuminated
 * habitat viewport windows, sapphire photovoltaic solar arrays, gunmetal trusses,
 * and glowing geodesic biodomes.
 *
 * Station archetypes by ColonyDesignation:
 *  - Capital:          Imperial Citadel Starbase (dual counter-rotating rings + shipyard pylons)
 *  - Colony:           Stanford Torus Ring Station (single illuminated centrifuge + solar wings)
 *  - Mining Outpost:   Orbital Ore Refinery & Mass-Driver Rig (6 ore silos + furnace vent)
 *  - Research Station: Deep-Space Observatory & Xenology Array (3 dishes + cyan lab pods)
 *  - Industrial Hub:   Orbital Drydock Shipyard & Heavy Foundry (parallel gantry frame + foundry bays)
 *  - Agri-World:       Orbital Hydroponic Bio-Dome Hub (3 geodesic emerald greenhouse domes)
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ColonyDesignation, SectorEmpire } from '../../../core/generation/empireGen';

export interface PlanetClaimInfo {
  empire: SectorEmpire;
  key: string;
  designation: ColonyDesignation;
}

export interface OrbitalStation3DProps {
  planetRadius: number;
  hasRings: boolean;
  ringOuterRadius: number;
  firstMoonOrbitRadius?: number;
  claimInfo: PlanetClaimInfo;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  seed: number;
  hostStarPosRef?: React.MutableRefObject<THREE.Vector3>;
  onHover?: () => void;
  onHoverEnd?: () => void;
  onClick?: () => void;
  onDoubleClick?: () => void;
  registerStationRef?: (group: THREE.Group | null) => void;
}

// ============================================================================
// VIEW-SPACE STAR-LIT PROCEDURAL SHADERS (Zero Float32 Jitter on Tiny Scales)
// ============================================================================

const STATION_VERT = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HULL_FRAG = `
  uniform vec3 uBaseColor;
  uniform vec3 uTrimColor;
  uniform vec3 uLightDir;
  uniform vec2 uPanelScale;
  uniform float uStripeMask;
  uniform float uHasWindows;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);

    vec2 g = vUv * uPanelScale;
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float seamX = smoothstep(0.0, 0.055, f.x) * smoothstep(0.0, 0.055, 1.0 - f.x);
    float seamY = smoothstep(0.0, 0.065, f.y) * smoothstep(0.0, 0.065, 1.0 - f.y);
    float seam = mix(0.68, 1.0, seamX * seamY);
    float tileTone = 0.90 + 0.16 * hash21(cell);

    vec3 albedo = uBaseColor * tileTone * seam;

    if (uStripeMask > 0.5) {
      float stripe = smoothstep(0.42, 0.45, f.y) * (1.0 - smoothstep(0.55, 0.58, f.y));
      float centerBand = smoothstep(0.40, 0.44, vUv.y) * (1.0 - smoothstep(0.56, 0.60, vUv.y));
      albedo = mix(albedo, mix(uBaseColor, uTrimColor, 0.82) * seam, max(stripe * 0.45, centerBand * 0.85));
    }

    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(0.0, dot(N, H)), 42.0) * (0.48 + 0.25 * seam);
    float rim = pow(1.0 - max(0.0, dot(N, V)), 3.2);
    vec3 ambient = vec3(0.07, 0.095, 0.14);
    vec3 lit = albedo * (ambient + ndl * 1.18) + vec3(0.86, 0.93, 1.0) * spec + vec3(0.32, 0.48, 0.68) * rim * 0.24;

    if (uHasWindows > 0.5) {
      vec2 wg = vUv * vec2(uPanelScale.x * 3.0, 6.0);
      vec2 wCell = floor(wg);
      vec2 wf = fract(wg);
      float rowMask = smoothstep(0.36, 0.42, vUv.y) * (1.0 - smoothstep(0.58, 0.64, vUv.y));
      float winBox = step(0.28, wf.x) * step(wf.x, 0.72) * step(0.34, wf.y) * step(wf.y, 0.68);
      float winOn = step(0.42, hash21(wCell + vec2(17.1, 3.7)));
      float win = winBox * winOn * rowMask;
      vec3 winCol = mix(vec3(1.0, 0.88, 0.62), vec3(0.55, 0.90, 1.0), hash21(wCell + vec2(4.2, 9.8)));
      float nightBoost = mix(1.25, 0.45, ndl);
      lit += winCol * win * nightBoost * 0.95;
    }

    gl_FragColor = vec4(lit, 1.0);
  }
`;

const SOLAR_FRAG = `
  uniform vec3 uLightDir;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    vec3 L = normalize(uLightDir);
    if (dot(N, V) < 0.0) N = -N;
    vec3 H = normalize(L + V);

    vec2 g = vUv * vec2(12.0, 4.0);
    vec2 f = fract(g);
    float borderX = smoothstep(0.0, 0.05, f.x) * smoothstep(0.0, 0.05, 1.0 - f.x);
    float borderY = smoothstep(0.0, 0.07, f.y) * smoothstep(0.0, 0.07, 1.0 - f.y);
    float cellMask = borderX * borderY;

    float subX = step(0.08, fract(f.x * 4.0));
    float frame = step(0.03, vUv.x) * step(vUv.x, 0.97) * step(0.06, vUv.y) * step(vUv.y, 0.94);

    vec3 deepCell = vec3(0.035, 0.095, 0.24);
    vec3 brightCell = vec3(0.09, 0.22, 0.48);
    vec3 gridCol = vec3(0.62, 0.72, 0.85);
    vec3 base = mix(gridCol, mix(deepCell, brightCell, subX * 0.45 + 0.35), cellMask);
    base = mix(vec3(0.20, 0.26, 0.36), base, frame);

    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(0.0, dot(N, H)), 64.0) * 1.15;
    vec3 rim = vec3(0.25, 0.58, 0.95) * pow(1.0 - max(0.0, dot(N, V)), 2.8) * 0.25;
    vec3 col = base * (vec3(0.08, 0.11, 0.17) + ndl * 1.15) + vec3(0.72, 0.90, 1.0) * spec + rim;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const TRUSS_FRAG = `
  uniform vec3 uLightDir;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);

    float ribs = 0.84 + 0.16 * sin(vUv.y * 42.0);
    vec3 base = vec3(0.20, 0.25, 0.33) * ribs;
    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(0.0, dot(N, H)), 28.0) * 0.42;
    float rim = pow(1.0 - max(0.0, dot(N, V)), 3.0) * 0.18;
    vec3 col = base * (vec3(0.09, 0.11, 0.15) + ndl * 1.05) + vec3(0.75, 0.84, 0.95) * spec + vec3(0.35, 0.46, 0.62) * rim;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const BIODOME_FRAG = `
  uniform vec3 uLightDir;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);

    // Geodesic glass structural ribs
    vec2 g = vUv * vec2(12.0, 6.0);
    vec2 f = fract(g);
    float ribU = smoothstep(0.0, 0.08, f.x) * smoothstep(0.0, 0.08, 1.0 - f.x);
    float ribV = smoothstep(0.0, 0.10, f.y) * smoothstep(0.0, 0.10, 1.0 - f.y);
    float glassPane = ribU * ribV;

    // Lush illuminated hydroponic interior visible through curved glazing
    float ndl = max(0.0, dot(N, L));
    float ndv = max(0.0, dot(N, V));
    vec3 foliage = mix(vec3(0.08, 0.38, 0.18), vec3(0.28, 0.78, 0.42), 0.35 + 0.65 * vUv.y);
    vec3 growGlow = vec3(0.55, 0.95, 0.62) * mix(0.65, 0.25, ndl);
    vec3 glass = foliage * (0.35 + ndl * 0.95) + growGlow * 0.55;
    vec3 frame = vec3(0.68, 0.74, 0.82) * (0.18 + ndl * 1.05);

    vec3 col = mix(frame, glass, glassPane);
    float spec = pow(max(0.0, dot(N, H)), 56.0) * 1.05 * glassPane;
    float fresnel = pow(1.0 - ndv, 2.8) * 0.48;
    col += vec3(0.80, 0.96, 1.0) * (spec + fresnel * 0.45);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// ============================================================================
// MODULE-LEVEL SHARED PRIMITIVE GEOMETRIES (Zero Per-Instance Allocations)
// ============================================================================

// Shared structural core & accents
const CORE_SPINE_GEO = new THREE.CylinderGeometry(0.11, 0.13, 0.72, 8);
const COMMAND_TOWER_GEO = new THREE.CylinderGeometry(0.065, 0.11, 0.24, 8);
const DOCKING_COLLAR_GEO = new THREE.CylinderGeometry(0.18, 0.18, 0.14, 8);
const REACTOR_HULL_GEO = new THREE.CylinderGeometry(0.12, 0.085, 0.34, 8);
const REACTOR_RING_GEO = new THREE.TorusGeometry(0.09, 0.018, 8, 20);
const COMMS_MAST_GEO = new THREE.CylinderGeometry(0.014, 0.022, 0.34, 8);
const DISH_GEO = new THREE.CylinderGeometry(0.14, 0.02, 0.055, 16, 1, true);
const ANTENNA_GEO = new THREE.CylinderGeometry(0.005, 0.008, 0.22, 6);
const DOCK_BAY_GEO = new THREE.CylinderGeometry(0.048, 0.054, 0.16, 8);
const DOCK_ACCENT_GEO = new THREE.TorusGeometry(0.046, 0.009, 6, 16);
const RADIATOR_FIN_GEO = new THREE.BoxGeometry(0.28, 0.22, 0.012);
const SOLAR_BOOM_GEO = new THREE.BoxGeometry(2.38, 0.032, 0.032);
const SOLAR_PANEL_GEO = new THREE.BoxGeometry(0.46, 0.012, 0.26);
const STROBE_GEO = new THREE.SphereGeometry(0.022, 8, 8);

// Capital / Colony centrifuge rings
const HAB_RING_GEO = new THREE.TorusGeometry(0.82, 0.062, 12, 40);
const CAPITAL_RING_GEO = new THREE.TorusGeometry(0.54, 0.048, 10, 32);
const SPOKE_GEO = new THREE.CylinderGeometry(0.022, 0.026, 1.62, 8);
const SPOKE_CAP_GEO = new THREE.CylinderGeometry(0.036, 0.036, 0.08, 8);
const GANTRY_PYLON_GEO = new THREE.BoxGeometry(0.035, 0.62, 0.035);

// Mining Outpost refinery silos & smelter booms
const ORE_SILO_GEO = new THREE.CylinderGeometry(0.14, 0.14, 0.48, 10);
const SILO_CAP_GEO = new THREE.SphereGeometry(0.14, 10, 8);
const MINING_BOOM_GEO = new THREE.BoxGeometry(0.95, 0.06, 0.06);
const SMELTER_CORE_GEO = new THREE.CylinderGeometry(0.19, 0.16, 0.22, 8);
const SMELTER_VENT_GEO = new THREE.TorusGeometry(0.18, 0.024, 8, 20);

// Research Station observatory dishes & lab spheres
const SCIENCE_SPINE_GEO = new THREE.CylinderGeometry(0.045, 0.055, 1.65, 8);
const LAB_POD_GEO = new THREE.SphereGeometry(0.17, 16, 12);
const OBS_DISH_LARGE_GEO = new THREE.CylinderGeometry(0.32, 0.04, 0.11, 20, 1, true);
const OBS_DISH_SIDE_GEO = new THREE.CylinderGeometry(0.21, 0.03, 0.075, 16, 1, true);
const SCIENCE_BOOM_GEO = new THREE.CylinderGeometry(0.015, 0.018, 0.72, 6);

// Industrial Hub parallel drydock shipyard gantry & foundry hulls
const DRYDOCK_RAIL_GEO = new THREE.BoxGeometry(1.75, 0.09, 0.10);
const DRYDOCK_RIB_GEO = new THREE.BoxGeometry(0.06, 0.72, 0.08);
const DRYDOCK_CROSS_GEO = new THREE.BoxGeometry(0.06, 0.07, 0.78);
const FOUNDRY_BLOCK_GEO = new THREE.BoxGeometry(0.34, 0.28, 0.28);
const BAY_LIGHT_STRIP_GEO = new THREE.BoxGeometry(1.45, 0.024, 0.024);

// Agri-World geodesic biodomes & collector ring
const BIODOME_GEO = new THREE.SphereGeometry(0.30, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
const DOME_BASE_GEO = new THREE.CylinderGeometry(0.31, 0.28, 0.12, 12);
const AGRI_ARM_GEO = new THREE.BoxGeometry(0.76, 0.048, 0.085);
const AGRI_RING_GEO = new THREE.TorusGeometry(0.95, 0.022, 8, 36);
const STATION_PICK_GEO = new THREE.SphereGeometry(1.45, 10, 8);

const ORBIT_SEGMENTS = 64;
const ORBIT_TILT_RAD = 0.32;
const ORBIT_RATE_RAD_PER_YR = 16.0;

const DOCK_ANGLES = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
const TRI_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
const WING_OFFSETS = [-0.94, -0.44, 0.44, 0.94];

function getDesignationScaleMult(designation: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 0.21;
    case 'Industrial Hub':
      return 0.17;
    case 'Research Station':
    case 'Agri-World':
      return 0.16;
    case 'Mining Outpost':
    case 'Colony':
    default:
      return 0.15;
  }
}

export const OrbitalStation3D: React.FC<OrbitalStation3DProps> = React.memo(
  ({
    planetRadius,
    hasRings,
    ringOuterRadius,
    firstMoonOrbitRadius,
    claimInfo,
    simTimeRef,
    isPlaying,
    seed,
    hostStarPosRef,
    onHover,
    onHoverEnd,
    onClick,
    onDoubleClick,
    registerStationRef,
  }) => {
    const stationGroupRef = useRef<THREE.Group | null>(null);

    useEffect(() => {
      registerStationRef?.(stationGroupRef.current);
      return () => {
        registerStationRef?.(null);
      };
    }, [registerStationRef]);
    const mainRingRef = useRef<THREE.Group | null>(null);
    const upperRingRef = useRef<THREE.Group | null>(null);
    const tmpStationWorld = useRef(new THREE.Vector3());
    const tmpLightWorld = useRef(new THREE.Vector3());
    const tmpLightView = useRef(new THREE.Vector3());
    const tmpViewRot = useRef(new THREE.Matrix3());
    const strobeTimeRef = useRef<number>(seed * 0.7);

    const designation = claimInfo.designation;
    const isCapital = designation === 'Capital';
    const empireColor = claimInfo.empire.color || '#22d3ee';

    const stationOrbitR = useMemo(() => {
      let r = hasRings
        ? Math.max(planetRadius * 1.75, ringOuterRadius * 1.15)
        : planetRadius * 1.68;
      if (firstMoonOrbitRadius && firstMoonOrbitRadius > planetRadius * 2.15) {
        r = Math.min(r, firstMoonOrbitRadius * 0.68);
      }
      return Math.max(planetRadius * 1.28, r);
    }, [planetRadius, hasRings, ringOuterRadius, firstMoonOrbitRadius]);

    const stationScale = planetRadius * getDesignationScaleMult(designation);
    const initialPhase = ((seed * 1.6180339) % 1) * Math.PI * 2;
    const nodeYaw = ((seed * 2.71828) % 1) * Math.PI * 2;

    const orbitGeo = useMemo(() => {
      const positions = new Float32Array(ORBIT_SEGMENTS * 2 * 3);
      for (let i = 0; i < ORBIT_SEGMENTS; i++) {
        const a0 = (i / ORBIT_SEGMENTS) * Math.PI * 2;
        const a1 = ((i + 1) / ORBIT_SEGMENTS) * Math.PI * 2;
        const o = i * 6;
        positions[o] = Math.cos(a0) * stationOrbitR;
        positions[o + 1] = 0;
        positions[o + 2] = Math.sin(a0) * stationOrbitR;
        positions[o + 3] = Math.cos(a1) * stationOrbitR;
        positions[o + 4] = 0;
        positions[o + 5] = Math.sin(a1) * stationOrbitR;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      return g;
    }, [stationOrbitR]);

    const mats = useMemo(() => {
      const initLight = new THREE.Vector3(0.65, 0.35, 0.65).normalize();
      const makeHull = (
        baseHex: string,
        panelX: number,
        panelY: number,
        stripe: boolean,
        windows: boolean
      ) =>
        new THREE.ShaderMaterial({
          vertexShader: STATION_VERT,
          fragmentShader: HULL_FRAG,
          uniforms: {
            uBaseColor: { value: new THREE.Color(baseHex) },
            uTrimColor: { value: new THREE.Color(empireColor) },
            uLightDir: { value: initLight.clone() },
            uPanelScale: { value: new THREE.Vector2(panelX, panelY) },
            uStripeMask: { value: stripe ? 1.0 : 0.0 },
            uHasWindows: { value: windows ? 1.0 : 0.0 },
          },
          side: THREE.DoubleSide,
        });

      const hullMat = makeHull('#aeb8c6', 8, 6, true, false);
      const ringHullMat = makeHull('#bdc6d2', 22, 4, true, true);
      const solarMat = new THREE.ShaderMaterial({
        vertexShader: STATION_VERT,
        fragmentShader: SOLAR_FRAG,
        uniforms: { uLightDir: { value: initLight.clone() } },
        side: THREE.DoubleSide,
      });
      const trussMat = new THREE.ShaderMaterial({
        vertexShader: STATION_VERT,
        fragmentShader: TRUSS_FRAG,
        uniforms: { uLightDir: { value: initLight.clone() } },
        side: THREE.DoubleSide,
      });
      const biodomeMat = new THREE.ShaderMaterial({
        vertexShader: STATION_VERT,
        fragmentShader: BIODOME_FRAG,
        uniforms: { uLightDir: { value: initLight.clone() } },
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
      const strobeMat = new THREE.MeshBasicMaterial({
        color: isCapital ? '#fbbf24' : '#38bdf8',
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
        hullMat,
        ringHullMat,
        solarMat,
        trussMat,
        biodomeMat,
        accentGlowMat,
        amberGlowMat,
        cyanGlowMat,
        strobeMat,
        orbitLineMat,
      };
    }, [empireColor, isCapital]);

    useEffect(() => {
      return () => {
        orbitGeo.dispose();
        mats.hullMat.dispose();
        mats.ringHullMat.dispose();
        mats.solarMat.dispose();
        mats.trussMat.dispose();
        mats.biodomeMat.dispose();
        mats.accentGlowMat.dispose();
        mats.amberGlowMat.dispose();
        mats.cyanGlowMat.dispose();
        mats.strobeMat.dispose();
        mats.orbitLineMat.dispose();
      };
    }, [orbitGeo, mats]);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const sg = stationGroupRef.current;
      if (sg) {
        const angle = initialPhase + simTimeRef.current * ORBIT_RATE_RAD_PER_YR;
        sg.position.set(
          Math.cos(angle) * stationOrbitR,
          0,
          Math.sin(angle) * stationOrbitR
        );
        sg.rotation.y = -angle;

        if (hostStarPosRef) {
          sg.getWorldPosition(tmpStationWorld.current);
          tmpLightWorld.current.subVectors(hostStarPosRef.current, tmpStationWorld.current);
          if (tmpLightWorld.current.lengthSq() > 1e-8) {
            tmpLightWorld.current.normalize();
            tmpViewRot.current.setFromMatrix4(state.camera.matrixWorldInverse);
            tmpLightView.current.copy(tmpLightWorld.current).applyMatrix3(tmpViewRot.current).normalize();
            mats.hullMat.uniforms.uLightDir.value.copy(tmpLightView.current);
            mats.ringHullMat.uniforms.uLightDir.value.copy(tmpLightView.current);
            mats.solarMat.uniforms.uLightDir.value.copy(tmpLightView.current);
            mats.trussMat.uniforms.uLightDir.value.copy(tmpLightView.current);
            mats.biodomeMat.uniforms.uLightDir.value.copy(tmpLightView.current);
          }
        }
      }

      if (isPlaying) {
        if (mainRingRef.current) mainRingRef.current.rotation.y += dt * 0.85;
        if (upperRingRef.current) upperRingRef.current.rotation.y -= dt * 1.3;
      }

      strobeTimeRef.current += dt;
      mats.strobeMat.opacity =
        0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(strobeTimeRef.current * 4.2), 4.0);
    });

    const renderStationBody = () => {
      if (designation === 'Mining Outpost') {
        // Rugged Orbital Ore Refinery & Mass-Driver Rig (NO centrifuge ring)
        return (
          <>
            <mesh geometry={SMELTER_CORE_GEO} material={mats.trussMat} raycast={() => null} />
            <mesh
              geometry={SMELTER_VENT_GEO}
              material={mats.amberGlowMat}
              position={[0, 0, 0]}
              rotation={[Math.PI * 0.5, 0, 0]}
              raycast={() => null}
            />
            <mesh
              geometry={CORE_SPINE_GEO}
              material={mats.hullMat}
              position={[0, 0.25, 0]}
              scale={[0.85, 0.9, 0.85]}
              raycast={() => null}
            />
            <mesh
              geometry={REACTOR_HULL_GEO}
              material={mats.trussMat}
              position={[0, -0.42, 0]}
              raycast={() => null}
            />

            {/* 6 Clustered Cylindrical Ore & Propellant Silos (2 tiers of 3) */}
            {TRI_ANGLES.map((a, idx) => (
              <React.Fragment key={`silo-${idx}`}>
                <group position={[Math.cos(a) * 0.34, 0.28, Math.sin(a) * 0.34]}>
                  <mesh geometry={ORE_SILO_GEO} material={mats.hullMat} raycast={() => null} />
                  <mesh
                    geometry={SILO_CAP_GEO}
                    material={mats.trussMat}
                    position={[0, 0.24, 0]}
                    scale={[1, 0.55, 1]}
                    raycast={() => null}
                  />
                </group>
                <group position={[Math.cos(a + 0.52) * 0.34, -0.26, Math.sin(a + 0.52) * 0.34]}>
                  <mesh geometry={ORE_SILO_GEO} material={mats.hullMat} raycast={() => null} />
                  <mesh
                    geometry={SILO_CAP_GEO}
                    material={mats.trussMat}
                    position={[0, -0.24, 0]}
                    scale={[1, 0.55, 1]}
                    raycast={() => null}
                  />
                </group>
              </React.Fragment>
            ))}

            {/* Twin Asymmetric Ore-Crusher / Mass-Driver Cargo Booms */}
            <mesh
              geometry={MINING_BOOM_GEO}
              material={mats.trussMat}
              position={[0.62, 0.08, 0]}
              raycast={() => null}
            />
            <mesh
              geometry={MINING_BOOM_GEO}
              material={mats.trussMat}
              position={[-0.48, -0.14, 0.22]}
              rotation={[0, 0.35, 0]}
              scale={[0.78, 1, 1]}
              raycast={() => null}
            />

            {/* Armored Ventral Radiator Fins & Nav Strobes */}
            {DOCK_ANGLES.map((a, idx) => (
              <mesh
                key={`mrad-${idx}`}
                geometry={RADIATOR_FIN_GEO}
                material={mats.trussMat}
                position={[Math.cos(a) * 0.28, -0.58, Math.sin(a) * 0.28]}
                rotation={[0, -a, 0]}
                raycast={() => null}
              />
            ))}
            <mesh
              geometry={STROBE_GEO}
              material={mats.amberGlowMat}
              position={[1.08, 0.08, 0]}
              raycast={() => null}
            />
            <mesh
              geometry={STROBE_GEO}
              material={mats.strobeMat}
              position={[0, 0.62, 0]}
              raycast={() => null}
            />
          </>
        );
      }

      if (designation === 'Research Station') {
        // Deep-Space Observatory & Xenology Array (NO centrifuge ring)
        return (
          <>
            <mesh geometry={SCIENCE_SPINE_GEO} material={mats.trussMat} raycast={() => null} />
            <mesh
              geometry={DOCKING_COLLAR_GEO}
              material={mats.hullMat}
              scale={[0.85, 1.2, 0.85]}
              raycast={() => null}
            />

            {/* Twin Glowing Cyan Spherical Containment Lab Pods */}
            <mesh
              geometry={LAB_POD_GEO}
              material={mats.cyanGlowMat}
              position={[0, 0.42, 0]}
              raycast={() => null}
            />
            <mesh
              geometry={REACTOR_RING_GEO}
              material={mats.hullMat}
              position={[0, 0.42, 0]}
              rotation={[Math.PI * 0.5, 0, 0]}
              scale={[2.05, 2.05, 1.2]}
              raycast={() => null}
            />
            <mesh
              geometry={LAB_POD_GEO}
              material={mats.cyanGlowMat}
              position={[0, -0.44, 0]}
              scale={0.85}
              raycast={() => null}
            />

            {/* 3 Large Angled Parabolic Observatory & Deep-Space Radio Dishes */}
            <mesh
              geometry={OBS_DISH_LARGE_GEO}
              material={mats.hullMat}
              position={[0, 0.84, 0.08]}
              rotation={[0.45, 0, 0]}
              raycast={() => null}
            />
            <mesh
              geometry={SCIENCE_BOOM_GEO}
              material={mats.trussMat}
              position={[0.38, 0.06, 0]}
              rotation={[0, 0, Math.PI * 0.5]}
              raycast={() => null}
            />
            <mesh
              geometry={OBS_DISH_SIDE_GEO}
              material={mats.hullMat}
              position={[0.74, 0.06, 0.05]}
              rotation={[0.65, 0.25, -0.4]}
              raycast={() => null}
            />
            <mesh
              geometry={SCIENCE_BOOM_GEO}
              material={mats.trussMat}
              position={[-0.38, 0.06, 0]}
              rotation={[0, 0, Math.PI * 0.5]}
              raycast={() => null}
            />
            <mesh
              geometry={OBS_DISH_SIDE_GEO}
              material={mats.hullMat}
              position={[-0.74, 0.06, -0.05]}
              rotation={[-0.65, -0.25, 0.4]}
              raycast={() => null}
            />

            {/* Cross-Shaped Gossamer Solar Arrays */}
            <group position={[0, -0.08, 0]} rotation={[0.15, Math.PI * 0.5, 0]}>
              <mesh geometry={SOLAR_BOOM_GEO} material={mats.trussMat} scale={[0.92, 0.85, 0.85]} raycast={() => null} />
              {WING_OFFSETS.map((ox, idx) => (
                <mesh
                  key={`rwing-${idx}`}
                  geometry={SOLAR_PANEL_GEO}
                  material={mats.solarMat}
                  position={[ox * 0.9, 0, 0]}
                  scale={[0.88, 1, 0.72]}
                  raycast={() => null}
                />
              ))}
            </group>
            <mesh
              geometry={STROBE_GEO}
              material={mats.strobeMat}
              position={[0, 0.95, 0]}
              raycast={() => null}
            />
          </>
        );
      }

      if (designation === 'Industrial Hub') {
        // Wide Parallel Double-Rail Rectangular Drydock Shipyard & Heavy Foundry
        return (
          <>
            {/* Parallel Horizontal Gantry Rails Framing Open Shipbuilding Bay */}
            <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, 0.34, 0.36]} raycast={() => null} />
            <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, 0.34, -0.36]} raycast={() => null} />
            <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, -0.34, 0.36]} raycast={() => null} />
            <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, -0.34, -0.36]} raycast={() => null} />

            {/* Illuminated Amber Bay Worklight Strips */}
            <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, 0.28, 0.31]} raycast={() => null} />
            <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, 0.28, -0.31]} raycast={() => null} />
            <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, -0.28, 0.31]} raycast={() => null} />
            <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, -0.28, -0.31]} raycast={() => null} />

            {/* Vertical & Cross-Bay Structural Frame Ribs */}
            {[-0.68, -0.22, 0.22, 0.68].map((rx, idx) => (
              <React.Fragment key={`rib-${idx}`}>
                <mesh geometry={DRYDOCK_RIB_GEO} material={mats.trussMat} position={[rx, 0, 0.36]} raycast={() => null} />
                <mesh geometry={DRYDOCK_RIB_GEO} material={mats.trussMat} position={[rx, 0, -0.36]} raycast={() => null} />
                <mesh geometry={DRYDOCK_CROSS_GEO} material={mats.trussMat} position={[rx, 0.34, 0]} raycast={() => null} />
                <mesh geometry={DRYDOCK_CROSS_GEO} material={mats.trussMat} position={[rx, -0.34, 0]} raycast={() => null} />
              </React.Fragment>
            ))}

            {/* 4 Flanking Modular Foundry Hull Blocks */}
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[-0.62, 0, 0.56]} raycast={() => null} />
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[0.62, 0, 0.56]} raycast={() => null} />
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[-0.62, 0, -0.56]} raycast={() => null} />
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[0.62, 0, -0.56]} raycast={() => null} />

            {/* Central Keel Spine & Comms Mast */}
            <mesh geometry={DOCKING_COLLAR_GEO} material={mats.hullMat} position={[0, 0.44, 0]} scale={[1.1, 0.85, 1.1]} raycast={() => null} />
            <mesh geometry={COMMS_MAST_GEO} material={mats.trussMat} position={[0, 0.66, 0]} raycast={() => null} />
            <mesh geometry={STROBE_GEO} material={mats.amberGlowMat} position={[0.88, 0.38, 0.36]} raycast={() => null} />
            <mesh geometry={STROBE_GEO} material={mats.amberGlowMat} position={[-0.88, 0.38, -0.36]} raycast={() => null} />
          </>
        );
      }

      if (designation === 'Agri-World') {
        // Orbital Hydroponic Bio-Dome Hub (3 geodesic emerald greenhouse domes + sun ring)
        return (
          <>
            <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} scale={[1.05, 0.85, 1.05]} raycast={() => null} />
            <mesh geometry={COMMAND_TOWER_GEO} material={mats.hullMat} position={[0, 0.42, 0]} raycast={() => null} />
            <mesh geometry={COMMS_MAST_GEO} material={mats.trussMat} position={[0, 0.66, 0]} raycast={() => null} />
            <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.84, 0]} raycast={() => null} />

            {/* 3 Radial Spokes Carrying Illuminated Emerald Geodesic Bio-Domes */}
            {TRI_ANGLES.map((a, idx) => (
              <group key={`dome-${idx}`} rotation={[0, a, 0]}>
                <mesh
                  geometry={AGRI_ARM_GEO}
                  material={mats.trussMat}
                  position={[0.38, -0.06, 0]}
                  raycast={() => null}
                />
                <group position={[0.76, -0.02, 0]}>
                  <mesh geometry={DOME_BASE_GEO} material={mats.hullMat} position={[0, -0.06, 0]} raycast={() => null} />
                  <mesh geometry={BIODOME_GEO} material={mats.biodomeMat} raycast={() => null} />
                </group>
              </group>
            ))}

            {/* Slender Rotating Solar Collector Ring */}
            <group ref={mainRingRef} position={[0, -0.18, 0]}>
              <mesh
                geometry={AGRI_RING_GEO}
                material={mats.accentGlowMat}
                rotation={[Math.PI * 0.5, 0, 0]}
                raycast={() => null}
              />
            </group>

            {/* Twin Sun-Collector Solar Paddles */}
            <group position={[0, -0.34, 0]} rotation={[0.22, 0.3, 0]}>
              <mesh geometry={SOLAR_BOOM_GEO} material={mats.trussMat} scale={[0.88, 0.9, 0.9]} raycast={() => null} />
              {WING_OFFSETS.map((ox, idx) => (
                <mesh
                  key={`awing-${idx}`}
                  geometry={SOLAR_PANEL_GEO}
                  material={mats.solarMat}
                  position={[ox * 0.86, 0, 0]}
                  raycast={() => null}
                />
              ))}
            </group>
          </>
        );
      }

      // Default: 'Colony' (Stanford Torus) & 'Capital' (Imperial Citadel Dual-Ring Starbase)
      return (
        <>
          <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} raycast={() => null} />
          <mesh geometry={COMMAND_TOWER_GEO} material={mats.hullMat} position={[0, 0.47, 0]} raycast={() => null} />
          <mesh geometry={DOCKING_COLLAR_GEO} material={mats.trussMat} raycast={() => null} />
          <mesh geometry={REACTOR_HULL_GEO} material={mats.trussMat} position={[0, -0.52, 0]} raycast={() => null} />
          <mesh
            geometry={REACTOR_RING_GEO}
            material={mats.accentGlowMat}
            position={[0, -0.56, 0]}
            rotation={[Math.PI * 0.5, 0, 0]}
            raycast={() => null}
          />

          <mesh geometry={COMMS_MAST_GEO} material={mats.trussMat} position={[0, 0.74, 0]} raycast={() => null} />
          <mesh
            geometry={DISH_GEO}
            material={mats.hullMat}
            position={[0.07, 0.74, 0.05]}
            rotation={[0.55, 0.35, -0.45]}
            raycast={() => null}
          />
          <mesh geometry={ANTENNA_GEO} material={mats.trussMat} position={[-0.04, 0.88, -0.02]} raycast={() => null} />
          <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.92, 0]} raycast={() => null} />

          {DOCK_ANGLES.map((a, idx) => (
            <group key={`dock-${idx}`} rotation={[0, a, 0]}>
              <mesh
                geometry={DOCK_BAY_GEO}
                material={mats.hullMat}
                position={[0.20, 0, 0]}
                rotation={[0, 0, Math.PI * 0.5]}
                raycast={() => null}
              />
              <mesh
                geometry={DOCK_ACCENT_GEO}
                material={mats.accentGlowMat}
                position={[0.28, 0, 0]}
                rotation={[0, Math.PI * 0.5, 0]}
                raycast={() => null}
              />
            </group>
          ))}

          {DOCK_ANGLES.map((a, idx) => (
            <mesh
              key={`rad-${idx}`}
              geometry={RADIATOR_FIN_GEO}
              material={mats.trussMat}
              position={[Math.cos(a + Math.PI * 0.25) * 0.22, -0.52, Math.sin(a + Math.PI * 0.25) * 0.22]}
              rotation={[0, -(a + Math.PI * 0.25), 0]}
              raycast={() => null}
            />
          ))}

          {/* Primary Rotating Centrifuge Habitat Ring & Structural Spokes */}
          <group ref={mainRingRef}>
            <mesh geometry={HAB_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            <mesh geometry={SPOKE_GEO} material={mats.trussMat} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
            <mesh geometry={SPOKE_GEO} material={mats.trussMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            {DOCK_ANGLES.map((a, idx) => (
              <mesh
                key={`cap-${idx}`}
                geometry={SPOKE_CAP_GEO}
                material={mats.hullMat}
                position={[Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78]}
                rotation={[0, -a, Math.PI * 0.5]}
                raycast={() => null}
              />
            ))}
          </group>

          {/* Capital: Counter-Rotating Secondary Upper Ring & 4 Outer Shipyard Gantry Pylons */}
          {isCapital && (
            <>
              <group ref={upperRingRef} position={[0, 0.34, 0]}>
                <mesh geometry={CAPITAL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
                <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[0.66, 0.66, 0.66]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
                <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[0.66, 0.66, 0.66]} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
              </group>
              {DOCK_ANGLES.map((a, idx) => (
                <mesh
                  key={`gantry-${idx}`}
                  geometry={GANTRY_PYLON_GEO}
                  material={mats.trussMat}
                  position={[Math.cos(a) * 0.34, -0.32, Math.sin(a) * 0.34]}
                  raycast={() => null}
                />
              ))}
            </>
          )}

          {/* Articulated Segmented Photovoltaic Solar Wing Arrays */}
          <group position={[0, -0.24, 0]} rotation={[0.18, 0, 0]}>
            <mesh geometry={SOLAR_BOOM_GEO} material={mats.trussMat} raycast={() => null} />
            {WING_OFFSETS.map((ox, idx) => (
              <mesh
                key={`wing-${idx}`}
                geometry={SOLAR_PANEL_GEO}
                material={mats.solarMat}
                position={[ox, 0, 0]}
                raycast={() => null}
              />
            ))}
            <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[-1.2, 0, 0]} scale={0.75} raycast={() => null} />
            <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[1.2, 0, 0]} scale={0.75} raycast={() => null} />
          </group>
        </>
      );
    };

    return (
      <group rotation={[0, nodeYaw, ORBIT_TILT_RAD]}>
        <lineSegments
          geometry={orbitGeo}
          material={mats.orbitLineMat}
          raycast={() => null}
        />
        <group
          ref={stationGroupRef}
          position={[
            Math.cos(initialPhase) * stationOrbitR,
            0,
            Math.sin(initialPhase) * stationOrbitR,
          ]}
          scale={stationScale}
        >
          {renderStationBody()}
          {(onHover || onClick || onDoubleClick) && (
            <mesh
              geometry={STATION_PICK_GEO}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHover?.();
              }}
              onPointerOut={() => {
                onHoverEnd?.();
              }}
              onClick={(e) => {
                if (e.delta > 4) return;
                e.stopPropagation();
                onClick?.();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClick?.();
              }}
            >
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
        </group>
      </group>
    );
  }
);
