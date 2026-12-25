import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  createWebGPURenderer,
  useGpuBackend,
  type ManagedWebGPURenderer,
} from '../../core/rendering/webgpu';
import {
  classifyWheelGesture,
  createWheelGestureClassifier,
  normalizeWheelDeltaY,
} from '../../core/rendering/TrackpadOrbitControls';
import { DEFAULT_CLICK_TOLERANCE_PX } from '../../core/rendering/useSpatialPicking';
import { clamp } from '../../core/math/mathUtils';
import {
  ArchitectSystem,
  ArchitectViewMode,
  GalaxySystemNode,
  Hyperlane,
} from '../../types/architect';
import { Badge } from '../ui';
import { createArchitectBackground } from './architectStarfield';
import {
  clearThreeGroup,
  rebuildArchitectGalaxyGroup,
  type GalaxyHitTarget,
} from './architectGalaxyBuilder';
import {
  rebuildArchitectOrreryGroup,
  type OrreryHitTarget,
} from './architectOrreryBuilder';

interface Props {
  currentSystem: ArchitectSystem;
  galaxySystems: GalaxySystemNode[];
  hyperlanes: Hyperlane[];
  viewMode: ArchitectViewMode;
  simSpeed: number;
  isPaused: boolean;
  onSelectSystemFromGalaxy: (sysId: string) => void;
  onAddGalaxySystem?: (x: number, y: number, z: number) => void;
  galaxyTool?: 'select' | 'add' | 'hyperlane' | 'delete';
  onDeleteGalaxySystem?: (sysId: string) => void;
  onConnectHyperlane?: (sysA: string, sysB: string) => void;
  showUI?: boolean;
  leftDrawerOpen?: boolean;
}

export const AstroArchitectCanvas3D: React.FC<Props> = ({
  currentSystem,
  galaxySystems,
  hyperlanes,
  viewMode,
  simSpeed,
  isPaused,
  onSelectSystemFromGalaxy,
  onAddGalaxySystem,
  galaxyTool = 'select',
  onDeleteGalaxySystem,
  onConnectHyperlane,
  showUI = true,
  leftDrawerOpen = false,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hoveredSystem, setHoveredSystem] = useState<GalaxySystemNode | null>(null);
  const [hoveredBody, setHoveredBody] = useState<string | null>(null);
  const [focusedBodyIndex, setFocusedBodyIndex] = useState<number | null>(null);
  const { backend } = useGpuBackend();

  const galaxyGroupRef = useRef<THREE.Group>(new THREE.Group());
  const orreryGroupRef = useRef<THREE.Group>(new THREE.Group());
  const hyperlanesGroupRef = useRef<THREE.Group>(new THREE.Group());
  const galaxyHitTargets = useRef<GalaxyHitTarget[]>([]);
  const orreryHitTargets = useRef<OrreryHitTarget[]>([]);
  const targetCamLook = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));

  const latestRef = useRef({ viewMode, simSpeed, isPaused, galaxyTool, onSelectSystemFromGalaxy, onAddGalaxySystem, onDeleteGalaxySystem, onConnectHyperlane });
  latestRef.current = { viewMode, simSpeed, isPaused, galaxyTool, onSelectSystemFromGalaxy, onAddGalaxySystem, onDeleteGalaxySystem, onConnectHyperlane };
  const hyperlaneStartRef = useRef<string | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 640;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04060d);
    scene.fog = new THREE.FogExp2(0x04060d, 0.0006);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 3000);
    camera.position.set(0, 220, 320);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
    const dirLight = new THREE.DirectionalLight(0xa5c4ff, 0.8);
    dirLight.position.set(50, 150, 80);
    scene.add(ambientLight, dirLight);
    scene.add(galaxyGroupRef.current, orreryGroupRef.current, hyperlanesGroupRef.current);

    const bgBundle = createArchitectBackground(scene);

    let isUserDragging = false;
    let dragMode: 'rotate' | 'pan' = 'rotate';
    let downMouse = { x: 0, y: 0, button: 0 };
    let prevMouse = { x: 0, y: 0 };
    const spherical = { radius: 360, theta: 0.8, phi: 1.1 };
    const targetCamPos = new THREE.Vector3(0, 180, 280);
    const currentCamLook = new THREE.Vector3(0, 0, 0);
    const wheelState = createWheelGestureClassifier();
    const panRight = new THREE.Vector3();
    const panUp = new THREE.Vector3();
    let lastHoveredSystemId: string | null = null;
    let lastHoveredBodyName: string | null = null;
    let simTime = 0;

    const prevContainerOverscroll = container.style.overscrollBehavior;
    const prevContainerTouchAction = container.style.touchAction;
    container.style.overscrollBehavior = 'none';
    container.style.touchAction = 'none';

    const panViewPlane = (dxPx: number, dyPx: number) => {
      camera.updateMatrix();
      panRight.setFromMatrixColumn(camera.matrix, 0);
      panUp.setFromMatrixColumn(camera.matrix, 1);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const worldPerPx = (2 * spherical.radius * Math.tan(fovRad * 0.5)) / Math.max(1, container.clientHeight || 640);
      targetCamLook.current.addScaledVector(panRight, dxPx * worldPerPx);
      targetCamLook.current.addScaledVector(panUp, dyPx * worldPerPx);
    };

    const getPointerRaycaster = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      const mouse = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      return raycaster;
    };

    const onMouseDown = (e: MouseEvent) => {
      isUserDragging = true;
      dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'rotate';
      downMouse = { x: e.clientX, y: e.clientY, button: e.button };
      prevMouse = { x: e.clientX, y: e.clientY };
    };

    const onMouseMove = (e: MouseEvent) => {
      if (isUserDragging) {
        const dx = e.clientX - prevMouse.x;
        const dy = e.clientY - prevMouse.y;
        prevMouse = { x: e.clientX, y: e.clientY };
        if (dragMode === 'rotate') {
          spherical.theta -= dx * 0.006;
          spherical.phi = clamp(spherical.phi + dy * 0.006, 0.1, Math.PI / 2 - 0.05);
        } else {
          panViewPlane(-dx, dy);
        }
      }

      const raycaster = getPointerRaycaster(e);
      if (latestRef.current.viewMode === 'galaxy') {
        const hits = raycaster.intersectObjects(galaxyHitTargets.current.map((t) => t.mesh));
        const hit = hits.length > 0 ? galaxyHitTargets.current.find((t) => t.mesh === hits[0].object) : null;
        const nextId = hit ? hit.node.id : null;
        if (nextId !== lastHoveredSystemId) {
          lastHoveredSystemId = nextId;
          setHoveredSystem(hit ? hit.node : null);
        }
      } else {
        const hits = raycaster.intersectObjects(orreryHitTargets.current.map((t) => t.mesh));
        const hit = hits.length > 0 ? orreryHitTargets.current.find((t) => t.mesh === hits[0].object) : null;
        const nextName = hit ? hit.name : null;
        if (nextName !== lastHoveredBodyName) {
          lastHoveredBodyName = nextName;
          setHoveredBody(nextName);
        }
      }
    };

    const onMouseUp = () => { isUserDragging = false; };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const kind = classifyWheelGesture(e, wheelState);
      if (kind === 'pinch-zoom') {
        spherical.radius = clamp(spherical.radius * Math.exp(clamp(normalizeWheelDeltaY(e), -120, 120) * 0.0085), 15, 800);
      } else if (kind === 'wheel-zoom') {
        spherical.radius = clamp(spherical.radius * Math.exp(clamp(normalizeWheelDeltaY(e), -300, 300) * 0.0014), 15, 800);
      } else if (kind === 'trackpad-orbit') {
        spherical.theta -= clamp(e.deltaX, -180, 180) * 0.0045;
        spherical.phi = clamp(spherical.phi - clamp(e.deltaY, -180, 180) * 0.0045, 0.1, Math.PI / 2 - 0.05);
      } else {
        panViewPlane(clamp(e.deltaX, -180, 180), -clamp(e.deltaY, -180, 180));
      }
    };

    const preventSafariGesture = (e: Event) => e.preventDefault();

    const onClick = (e: MouseEvent) => {
      if (downMouse.button !== 0) return;
      if (Math.hypot(e.clientX - downMouse.x, e.clientY - downMouse.y) > DEFAULT_CLICK_TOLERANCE_PX) return;
      const raycaster = getPointerRaycaster(e);

      const cur = latestRef.current;
      if (cur.viewMode === 'galaxy') {
        const hits = raycaster.intersectObjects(galaxyHitTargets.current.map((t) => t.mesh));
        const hit = hits.length > 0 ? galaxyHitTargets.current.find((t) => t.mesh === hits[0].object) : null;
        if (hit) {
          if (cur.galaxyTool === 'delete' && cur.onDeleteGalaxySystem) {
            cur.onDeleteGalaxySystem(hit.node.id);
          } else if (cur.galaxyTool === 'hyperlane' && cur.onConnectHyperlane) {
            if (!hyperlaneStartRef.current) {
              hyperlaneStartRef.current = hit.node.id;
            } else {
              if (hyperlaneStartRef.current !== hit.node.id) {
                cur.onConnectHyperlane(hyperlaneStartRef.current, hit.node.id);
              }
              hyperlaneStartRef.current = null;
            }
          } else {
            cur.onSelectSystemFromGalaxy(hit.node.id);
          }
        } else if (cur.galaxyTool === 'add' && cur.onAddGalaxySystem) {
          const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
          const intersectPoint = new THREE.Vector3();
          raycaster.ray.intersectPlane(plane, intersectPoint);
          if (intersectPoint) {
            cur.onAddGalaxySystem(Math.round(intersectPoint.x), Math.round(intersectPoint.z), 0);
          }
        }
      } else {
        const hits = raycaster.intersectObjects(orreryHitTargets.current.map((t) => t.mesh));
        const hit = hits.length > 0 ? orreryHitTargets.current.find((t) => t.mesh === hits[0].object) : null;
        setFocusedBodyIndex(hit ? hit.bodyIndex : null);
      }
    };

    const onContextMenu = (e: Event) => e.preventDefault();
    container.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    container.addEventListener('wheel', onWheel, { passive: false, capture: true });
    container.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    container.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    container.addEventListener('click', onClick);
    container.addEventListener('contextmenu', onContextMenu);

    let disposed = false;
    let managed: ManagedWebGPURenderer | null = null;
    let animId = 0;

    const handleResize = () => {
      if (disposed || !managed) return;
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      bgBundle.starfield.uniforms.pixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
      managed.resize(w, h, camera);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    void createWebGPURenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      toneMapping: THREE.ACESFilmicToneMapping,
      toneMappingExposure: 1.15,
      width,
      height,
    })
      .then((res) => {
        if (disposed) {
          res.dispose();
          return;
        }
        managed = res;
        res.renderer.domElement.style.width = '100%';
        res.renderer.domElement.style.height = '100%';
        res.renderer.domElement.style.display = 'block';
        res.renderer.domElement.style.overscrollBehavior = 'none';
        res.renderer.domElement.style.touchAction = 'none';
        container.appendChild(res.renderer.domElement);
        handleResize();

        const animate = () => {
          if (disposed || !managed) return;
          animId = requestAnimationFrame(animate);
          const cur = latestRef.current;
          if (!cur.isPaused) {
            simTime += 0.015 * cur.simSpeed;
          }

          bgBundle.starfield.sprite.rotation.y = simTime * 0.015;
          bgBundle.nebulaClouds.forEach((cloud) => {
            cloud.orbitAngle += cloud.orbitSpeed * 0.015;
            cloud.mesh.position.x = Math.cos(cloud.orbitAngle) * cloud.orbitRadius;
            cloud.mesh.position.z = Math.sin(cloud.orbitAngle) * cloud.orbitRadius;
            cloud.mesh.rotation.z += cloud.baseRotSpeed;
          });

          const cx =
            targetCamLook.current.x +
            spherical.radius * Math.sin(spherical.phi) * Math.sin(spherical.theta);
          const cy = targetCamLook.current.y + spherical.radius * Math.cos(spherical.phi);
          const cz =
            targetCamLook.current.z +
            spherical.radius * Math.sin(spherical.phi) * Math.cos(spherical.theta);
          targetCamPos.set(cx, cy, cz);

          camera.position.lerp(targetCamPos, 0.08);
          currentCamLook.lerp(targetCamLook.current, 0.08);
          camera.lookAt(currentCamLook);
          managed.renderer.render(scene, camera);
        };
        animate();
      })
      .catch(() => {});

    return () => {
      disposed = true;
      cancelAnimationFrame(animId);
      container.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      container.removeEventListener('wheel', onWheel, { capture: true });
      container.removeEventListener('gesturestart', preventSafariGesture);
      container.removeEventListener('gesturechange', preventSafariGesture);
      container.removeEventListener('click', onClick);
      container.removeEventListener('contextmenu', onContextMenu);
      container.style.overscrollBehavior = prevContainerOverscroll;
      container.style.touchAction = prevContainerTouchAction;
      resizeObserver.disconnect();
      // Dispose scene resources BEFORE tearing down the WebGPU renderer
      // so geometry `onDispose` listeners run against a live backend.
      bgBundle.dispose();
      clearThreeGroup(galaxyGroupRef.current);
      clearThreeGroup(hyperlanesGroupRef.current);
      clearThreeGroup(orreryGroupRef.current);
      if (managed) {
        const dom = managed.renderer.domElement;
        if (dom && container.contains(dom)) container.removeChild(dom);
        managed.dispose();
        managed = null;
      }
    };
  }, []);

  useEffect(() => {
    targetCamLook.current.set(0, 0, 0);
    galaxyGroupRef.current.visible = viewMode === 'galaxy';
    hyperlanesGroupRef.current.visible = viewMode === 'galaxy';
    orreryGroupRef.current.visible = viewMode !== 'galaxy';
  }, [viewMode]);

  useEffect(() => {
    if (focusedBodyIndex !== null && currentSystem?.bodies[focusedBodyIndex]) {
      const body = currentSystem.bodies[focusedBodyIndex];
      const { scale, exponent, offset } = currentSystem.scaling;
      const exactDist =
        viewMode === 'linear'
          ? offset + (focusedBodyIndex + 1) * 22
          : scale * Math.pow(Math.max(0.001, body.sma), exponent) + offset;
      targetCamLook.current.set(exactDist, 0, 0);
    } else {
      targetCamLook.current.set(0, 0, 0);
    }
  }, [focusedBodyIndex, currentSystem, viewMode]);

  useEffect(() => {
    galaxyHitTargets.current = rebuildArchitectGalaxyGroup(
      galaxyGroupRef.current,
      hyperlanesGroupRef.current,
      galaxySystems,
      hyperlanes,
      currentSystem._galaxyId
    );
  }, [galaxySystems, hyperlanes, currentSystem._galaxyId]);

  useEffect(() => {
    orreryHitTargets.current = rebuildArchitectOrreryGroup(
      orreryGroupRef.current,
      currentSystem,
      viewMode
    );
  }, [currentSystem, viewMode]);

  return (
    <div
      className="w-full h-full relative overflow-hidden select-none bg-canvas"
      ref={mountRef}
      data-tour="architect-canvas"
    >
      {showUI && (
        <>
          <div
            className="pointer-events-none absolute bottom-3 z-10 flex flex-col gap-1.5 transition-all"
            style={{ left: leftDrawerOpen ? 'calc(360px + 24px)' : 'var(--zk-hud-inset)' }}
          >
            {viewMode === 'galaxy' && hoveredSystem && (
              <div className="zk-overlay-panel p-3 flex flex-col gap-1 min-w-[200px]">
                <div className="flex items-center justify-between text-xs font-mono text-ink">
                  <span className="font-semibold">{hoveredSystem.name}</span>
                  <span className="text-[10px] text-ink-3">
                    {hoveredSystem.stars.length} star{hoveredSystem.stars.length > 1 ? 's' : ''}
                  </span>
                </div>
                <div className="text-[11px] text-ink-2">{hoveredSystem.desc}</div>
                <div className="text-[10px] font-mono text-accent">Click to open system orrery</div>
              </div>
            )}

            {viewMode !== 'galaxy' && hoveredBody && (
              <div className="zk-overlay-panel px-3 py-1.5 text-xs font-mono text-ink">
                <span className="text-ink-3">Body </span>
                <span className="text-accent font-medium">{hoveredBody}</span>
              </div>
            )}

            <div className="zk-overlay-panel px-2.5 py-1 text-[10px] font-mono text-ink-2 flex items-center gap-2">
              <span className="text-ink font-medium">{currentSystem?.star?.name || 'System'}</span>
              <span className="text-ink-3">·</span>
              <span>Two-finger pan · Pinch zoom · Drag rotate</span>
            </div>
          </div>

          <div className="pointer-events-none absolute bottom-3 right-3 z-10">
            <Badge tone={backend === 'webgpu' ? 'ok' : 'warn'} dot>
              {backend === 'webgpu' ? 'WebGPU' : backend === 'webgl2' ? 'WebGL2' : 'GPU Init'}
            </Badge>
          </div>
        </>
      )}
    </div>
  );
};
