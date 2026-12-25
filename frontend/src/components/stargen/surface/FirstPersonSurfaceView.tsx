import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  Cloud,
  Navigation,
  RotateCcw,
  Eye,
  Footprints,
  Plane,
  Hexagon,
  Layers,
  Sprout,
  Maximize2,
} from 'lucide-react';
import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../types/astrophysics';
import type { PlanetarySurfaceModel } from './surfaceGenMath';
import type { GoldbergPlanetaryTile, PlanetaryGoldbergGrid } from './goldbergTileGrid';
import { onBiomeTexturesLoaded } from '../../../core/textures/biomeTextureAtlas';
import {
  compassLabelFromAzimuth,
  foldMirror,
  type CameraHeightMode,
  type FirstPersonCameraState,
} from './generation/firstPersonTerrainTypes';
import { buildFirstPersonTerrainData } from './generation/firstPersonTextureGen';
import { renderFirstPersonTerrainPass } from './rendering/firstPersonRaycaster';
import { renderFirstPersonSkyAndBeacons, type HorizonBeaconRect } from './rendering/firstPersonSkyObjects';
import { Badge, Button, Slider } from '../../ui';

interface FirstPersonSurfaceViewProps {
  surfaceModel: PlanetarySurfaceModel;
  goldbergGrid: PlanetaryGoldbergGrid;
  activeTile: GoldbergPlanetaryTile;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  timeOfDayDeg: number;
  onChangeTimeOfDay: (deg: number) => void;
  onSelectTile: (tile: GoldbergPlanetaryTile) => void;
  onSwitchToBlockView: () => void;
  onToggleFlora?: () => void;
  isFloraOpen?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const FirstPersonSurfaceView: React.FC<FirstPersonSurfaceViewProps> = ({
  surfaceModel,
  goldbergGrid,
  activeTile,
  planet,
  moon,
  timeOfDayDeg,
  onChangeTimeOfDay,
  onSelectTile,
  onSwitchToBlockView,
  onToggleFlora,
  isFloraOpen,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageDataRef = useRef<ImageData | null>(null);
  const colorBufferRef = useRef<Uint32Array | null>(null);

  const [heightMode, setHeightMode] = useState<CameraHeightMode>('walk');
  const [showClouds, setShowClouds] = useState<boolean>(true);
  const [showGeologyPanel, setShowGeologyPanel] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [hudHeadingDeg, setHudHeadingDeg] = useState<number>(0);
  const [textureVersion, setTextureVersion] = useState<number>(0);

  useEffect(() => onBiomeTexturesLoaded(() => setTextureVersion((v) => v + 1)), []);

  const camRef = useRef<FirstPersonCameraState>({
    x: 0.0,
    z: -0.25,
    y: 0.1,
    yaw: 0.25,
    pitch: -0.06,
    velForward: 0,
    velStrafe: 0,
  });

  const keysRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
    moved: boolean;
  } | null>(null);
  const beaconRectsRef = useRef<HorizonBeaconRect[]>([]);

  const activeBody = moon || planet;
  const pBarAtmo = surfaceModel.isNoSurface ? 100 : (activeBody.pressureBar ?? 0);
  const hasAtmosphere = surfaceModel.isNoSurface || pBarAtmo >= 0.002;

  const neighborTiles = useMemo(
    () =>
      activeTile.neighbors.map((nId, idx) => ({
        tile: goldbergGrid.tiles[nId],
        azimuthDeg: activeTile.neighborAzimuthDeg[idx] ?? idx * 60,
        compass: compassLabelFromAzimuth(activeTile.neighborAzimuthDeg[idx] ?? idx * 60),
      })),
    [activeTile, goldbergGrid]
  );

  const terrainData = useMemo(
    () => buildFirstPersonTerrainData({ surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere, textureVersion]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        keysRef.current.add(e.code);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const { TEX_RES, heightMap } = terrainData;
    const texMax = TEX_RES - 1;

    const sampleBilinearHeight = (wx: number, wz: number): number => {
      const fx = (foldMirror(wx) * 0.5 + 0.5) * texMax;
      const fz = (foldMirror(wz) * 0.5 + 0.5) * texMax;
      const ix = fx | 0, iz = fz | 0, ux = fx - ix, uz = fz - iz;
      const sux = ux * ux * (3 - 2 * ux), suz = uz * uz * (3 - 2 * uz);
      const i00 = iz * TEX_RES + ix, i10 = ix < texMax ? i00 + 1 : i00, i01 = iz < texMax ? i00 + TEX_RES : i00, i11 = ix < texMax && iz < texMax ? i01 + 1 : i01;
      return heightMap[i00] * (1 - sux) * (1 - suz) + heightMap[i10] * sux * (1 - suz) + heightMap[i01] * (1 - sux) * suz + heightMap[i11] * sux * suz;
    };

    let zDepthBuffer = new Float32Array(0);
    let crestCovBuffer = new Float32Array(0);
    let aaTempBuffer = new Uint32Array(0);

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;
      const timeSec = now * 0.001;

      const canvas = canvasRef.current;
      if (!canvas) { rafId = requestAnimationFrame(renderFrame); return; }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = isFullscreen ? Math.min(1920, window.innerWidth || 1200) : 900;
      const H = isFullscreen ? Math.min(1080, window.innerHeight || 800) : 525;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }

      if (!offscreenCanvasRef.current) offscreenCanvasRef.current = document.createElement('canvas');
      const offCanvas = offscreenCanvasRef.current;
      if (offCanvas.width !== W || offCanvas.height !== H) {
        offCanvas.width = W; offCanvas.height = H;
        imageDataRef.current = new ImageData(W, H);
        colorBufferRef.current = new Uint32Array(imageDataRef.current.data.buffer);
      }

      if (zDepthBuffer.length !== W * H) {
        zDepthBuffer = new Float32Array(W * H);
        crestCovBuffer = new Float32Array(W * H);
        aaTempBuffer = new Uint32Array(W * H);
      }

      const cam = camRef.current;
      const keys = keysRef.current;
      const moveSpeed = heightMode === 'flight' ? 0.24 : heightMode === 'skim' ? 0.14 : 0.075;
      let forwardInput = 0, strafeInput = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) forwardInput = 1.0;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forwardInput = -1.0;
      if (keys.has('KeyA')) strafeInput = -1.0;
      if (keys.has('KeyD')) strafeInput = 1.0;
      if (keys.has('ArrowLeft')) cam.yaw -= 1.15 * dt;
      if (keys.has('ArrowRight')) cam.yaw += 1.15 * dt;

      const accel = Math.min(1, dt * 10.0);
      cam.velForward += (forwardInput - cam.velForward) * accel;
      cam.velStrafe += (strafeInput - cam.velStrafe) * accel;
      if (Math.abs(cam.velForward) < 0.001) cam.velForward = 0;
      if (Math.abs(cam.velStrafe) < 0.001) cam.velStrafe = 0;

      const sinYaw = Math.sin(cam.yaw), cosYaw = Math.cos(cam.yaw);
      cam.x += (sinYaw * cam.velForward + cosYaw * cam.velStrafe) * moveSpeed * dt;
      cam.z += (cosYaw * cam.velForward - sinYaw * cam.velStrafe) * moveSpeed * dt;

      const eyeClearance = heightMode === 'flight' ? 0.26 : heightMode === 'skim' ? 0.095 : 0.026;
      const groundH = sampleBilinearHeight(cam.x, cam.z);
      cam.y = Math.max(groundH + eyeClearance * 0.85, cam.y + (groundH + eyeClearance - cam.y) * Math.min(1, dt * 8.5));

      const degHeading = Math.round((((cam.yaw * 180) / Math.PI) % 360 + 360) % 360);
      setHudHeadingDeg((prev) => (prev !== degHeading ? degHeading : prev));

      const skyMeta = renderFirstPersonTerrainPass({
        W, H, timeSec, cam, terrainData, surfaceModel, activeTile, showClouds,
        timeOfDayDeg, hasAtmosphere, pBarAtmo,
        colorBuffer: colorBufferRef.current!, zDepthBuffer, crestCovBuffer, aaTempBuffer,
      });

      const offCtx = offCanvas.getContext('2d');
      if (offCtx) {
        offCtx.putImageData(imageDataRef.current!, 0, 0);
        ctx.drawImage(offCanvas, 0, 0);
      }

      beaconRectsRef.current = renderFirstPersonSkyAndBeacons({
        ctx, W, H, camYaw: cam.yaw, ...skyMeta, hasAtmosphere, pBarAtmo, surfaceModel, neighborTiles,
      });

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [terrainData, heightMode, showClouds, timeOfDayDeg, surfaceModel, activeTile, neighborTiles, hasAtmosphere, pBarAtmo, isFullscreen]);

  return (
    <div className={isFullscreen ? 'w-full h-full p-0 m-0' : 'w-full flex flex-col gap-2.5'}>
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-1 px-3 py-2 rounded-md border border-line">
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="inline-flex items-center -space-x-1">
              <span className="size-3 rounded-full border border-line-strong" style={{ backgroundColor: activeTile.biomeColor }} />
              {activeTile.secondaryBiomeColor && (
                <span className="size-3 rounded-full border border-line-strong" style={{ backgroundColor: activeTile.secondaryBiomeColor }} />
              )}
            </span>
            <span className="text-ink font-semibold">Horizon • {activeTile.biomeName}</span>
            <Badge tone="signal" variant="soft">
              {activeTile.centerLat >= 0 ? `${activeTile.centerLat}°N` : `${Math.abs(activeTile.centerLat)}°S`},{' '}
              {activeTile.centerLon >= 0 ? `${activeTile.centerLon}°E` : `${Math.abs(activeTile.centerLon)}°W`}
            </Badge>
            <span className="text-ink-2 text-[11px] font-mono zk-num">
              HDG {String(hudHeadingDeg).padStart(3, '0')}° ({compassLabelFromAzimuth(hudHeadingDeg)})
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center bg-surface-2 rounded-sm p-0.5 border border-line">
              <Button variant="ghost" size="xs" aria-pressed={heightMode === 'walk'} icon={<Footprints />} onClick={() => setHeightMode('walk')}>
                Walk
              </Button>
              <Button variant="ghost" size="xs" aria-pressed={heightMode === 'skim'} icon={<Navigation />} onClick={() => setHeightMode('skim')}>
                Skim
              </Button>
              <Button variant="ghost" size="xs" aria-pressed={heightMode === 'flight'} icon={<Plane />} onClick={() => setHeightMode('flight')}>
                Flight
              </Button>
            </div>

            {hasAtmosphere && (
              <Button variant="ghost" size="xs" aria-pressed={showClouds} icon={<Cloud />} onClick={() => setShowClouds((v) => !v)}>
                Clouds
              </Button>
            )}
            <Button variant="ghost" size="xs" aria-pressed={showGeologyPanel} icon={<Layers />} onClick={() => setShowGeologyPanel((v) => !v)}>
              Geology
            </Button>
            {onToggleFlora && (
              <Button variant="ghost" size="xs" aria-pressed={isFloraOpen} icon={<Sprout />} onClick={onToggleFlora}>
                Flora
              </Button>
            )}
            <div className="w-24">
              <Slider label="Sun" min={-60} max={180} step={5} value={timeOfDayDeg} unit="°" onChange={onChangeTimeOfDay} />
            </div>
            <Button variant="secondary" size="xs" icon={<Hexagon />} onClick={onSwitchToBlockView}>
              Tile View
            </Button>
            <Button variant="ghost" size="xs" icon={<RotateCcw />} onClick={() => { camRef.current.x = 0; camRef.current.z = -0.25; camRef.current.yaw = 0.25; camRef.current.pitch = -0.06; }}>
              Reset
            </Button>
            {onToggleFullscreen && (
              <Button variant="ghost" size="xs" icon={<Maximize2 />} onClick={onToggleFullscreen}>
                Fullscreen
              </Button>
            )}
          </div>
        </div>
      )}

      {showGeologyPanel && !isFullscreen && (
        <div className="bg-surface-1 border border-line rounded-md p-3 text-xs text-ink-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <div className="zk-label mb-0.5">Crust &amp; Bedrock</div>
            <div className="text-ink font-medium">{surfaceModel.compositionPalette.compositionLabel}</div>
            <div className="text-[11px] text-ink-3 mt-0.5">{activeTile.featureName}</div>
          </div>
          <div>
            <div className="zk-label mb-0.5">Elevation &amp; Relief</div>
            <div className="text-ink font-mono zk-num">
              {activeTile.elevationKm >= 0 ? `+${activeTile.elevationKm.toFixed(1)} km` : `${activeTile.elevationKm.toFixed(1)} km`}
            </div>
            <div className="text-[11px] text-ink-3 font-mono zk-num">
              Range: {surfaceModel.minElevationKm.toFixed(1)} to +{surfaceModel.maxElevationKm.toFixed(1)} km
            </div>
          </div>
          <div>
            <div className="zk-label mb-0.5">Tectonic &amp; Impact Drivers</div>
            <div>Crater Preservation: <span className="font-mono text-ink zk-num">{Math.round(activeTile.craterIntensity * 100)}%</span></div>
            <div>Volcanic / Tectonic: <span className="font-mono text-ink zk-num">{Math.round(Math.max(activeTile.volcanoIntensity, activeTile.fractureIntensity) * 100)}%</span></div>
          </div>
          <div>
            <div className="zk-label mb-0.5">Solvent &amp; Biosphere</div>
            <div>Liquid: <span className="text-ink font-medium">{surfaceModel.hasLiquid ? surfaceModel.seaPalette.displayName : 'None'}</span></div>
            {surfaceModel.floraPalette.hasAnyLife && (
              <div className="text-[11px] text-ok">Pigment: {surfaceModel.floraPalette.pigmentName}</div>
            )}
          </div>
        </div>
      )}

      <div
        className={`${
          isFullscreen
            ? 'w-full h-full relative overflow-hidden bg-canvas flex items-center justify-center p-0 m-0 border-0 rounded-none'
            : 'relative rounded-md overflow-hidden border border-line bg-canvas'
        } select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onMouseDown={(e) => {
          setIsDragging(true);
          dragRef.current = { startX: e.clientX, startY: e.clientY, startYaw: camRef.current.yaw, startPitch: camRef.current.pitch, moved: false };
        }}
        onMouseMove={(e) => {
          if (!isDragging || !dragRef.current) return;
          const dx = e.clientX - dragRef.current.startX, dy = e.clientY - dragRef.current.startY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
          camRef.current.yaw = dragRef.current.startYaw + dx * 0.0055;
          camRef.current.pitch = Math.max(-0.55, Math.min(0.45, dragRef.current.startPitch - dy * 0.0045));
        }}
        onMouseUp={(e) => {
          if (dragRef.current && !dragRef.current.moved && canvasRef.current) {
            const rect = canvasRef.current.getBoundingClientRect();
            const cx = ((e.clientX - rect.left) / rect.width) * canvasRef.current.width;
            const cy = ((e.clientY - rect.top) / rect.height) * canvasRef.current.height;
            for (const b of beaconRectsRef.current) {
              if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) { onSelectTile(b.tile); break; }
            }
          }
          setIsDragging(false);
          dragRef.current = null;
        }}
        onMouseLeave={() => { setIsDragging(false); dragRef.current = null; }}
      >
        <canvas
          ref={canvasRef}
          className={isFullscreen ? 'w-full h-full max-w-full max-h-full block object-cover' : 'w-full h-[380px] sm:h-[420px] block object-cover'}
        />

        {!isFullscreen && (
          <div className="absolute bottom-2.5 left-2.5 zk-overlay-panel px-3 py-2 text-[11px] text-ink-2 pointer-events-none flex flex-col gap-0.5 z-40">
            <div className="text-accent font-medium flex items-center gap-1.5">
              <Eye className="size-3.5" />
              First-Person Horizon • {activeTile.biomeName}
            </div>
            <div className="text-ink-3 text-[10px]">
              Drag to look 360° • <span className="text-ink font-medium">WASD / Arrows</span> to move • Click horizon beacons to travel
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
