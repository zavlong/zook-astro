/**
 * React hook running `generateSector3DSceneData` and `generateAdjacentSectors3D`
 * in a singleton ES Web Worker (with synchronous fallback when `Worker` is unavailable).
 *
 * CRITICAL: Preserves `sector3DData` buffer identity across Stage 2 enrichment when
 * the sector's structural star/hyperlane layout has not changed, preventing WebGPU
 * geometry/material disposal and shader recompilation hitches.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SectorHexGridData } from '../../../core/data/sectorData';
import {
  type AdjacentSectorDescriptor,
  type AdjacentSectors3DBuffers,
  generateAdjacentSectors3D,
} from './adjacentSectorsGen';
import {
  type Sector3DSceneData,
  generateSector3DSceneData,
} from './sector3DPointCloudGen';
import type {
  Sector3DWorkerInMessage,
  Sector3DWorkerOutMessage,
} from './sector3DBufferWorker';

type PendingCallback = (msg: Sector3DWorkerOutMessage) => void;

let sharedWorker: Worker | null = null;
let nextRequestId = 1;
const pendingCallbacks = new Map<number, PendingCallback>();

function getSectorWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('./sector3DBufferWorker.ts', import.meta.url), {
      type: 'module',
    });
    sharedWorker.onmessage = (ev: MessageEvent<Sector3DWorkerOutMessage>) => {
      const cb = pendingCallbacks.get(ev.data.requestId);
      if (cb) {
        pendingCallbacks.delete(ev.data.requestId);
        cb(ev.data);
      }
    };
    sharedWorker.onerror = () => {
      for (const [id, cb] of pendingCallbacks.entries()) {
        cb({ type: 'error', requestId: id, message: 'worker_error' });
      }
      pendingCallbacks.clear();
      sharedWorker?.terminate();
      sharedWorker = null;
    };
  }
  return sharedWorker;
}

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;

function postWorkerRequest(
  payload: DistributiveOmit<Sector3DWorkerInMessage, 'requestId'>
): Promise<Sector3DWorkerOutMessage> {
  const worker = getSectorWorker();
  if (!worker) return Promise.reject(new Error('worker_unavailable'));
  const requestId = nextRequestId++;
  return new Promise((resolve) => {
    pendingCallbacks.set(requestId, resolve);
    worker.postMessage({ ...payload, requestId } as Sector3DWorkerInMessage);
  });
}

function computeStructuralKey(gridData: SectorHexGridData): string {
  const len = gridData.systems.length;
  if (len === 0) return 'empty';
  const first = gridData.systems[0]?.id ?? '';
  const last = gridData.systems[len - 1]?.id ?? '';
  return `${gridData.config.seed}:${gridData.config.columns}x${gridData.config.rows}:${len}:${gridData.hyperlanes.length}:${gridData.hasNebula ? 1 : 0}:${first}:${last}`;
}

export function useSector3DBuffersWorker(params: {
  gridData: SectorHexGridData;
  viewMode: '2d' | '3d';
  adjacentSectors: AdjacentSectorDescriptor[];
}): {
  sector3DData: Sector3DSceneData | null;
  adjacent3DBuffers: AdjacentSectors3DBuffers | null;
} {
  const { gridData, viewMode, adjacentSectors } = params;
  const structuralKey = useMemo(() => computeStructuralKey(gridData), [gridData]);

  const [sectorState, setSectorState] = useState<{
    key: string;
    data: Sector3DSceneData | null;
  }>({ key: '', data: null });

  const [adjacentBuffers, setAdjacentBuffers] = useState<AdjacentSectors3DBuffers | null>(null);
  const lastSectorKeyRef = useRef<string>('');
  const latestSystemsRef = useRef(gridData.systems);
  latestSystemsRef.current = gridData.systems;

  useEffect(() => {
    if (viewMode !== '3d' || gridData.systems.length === 0) {
      if (gridData.systems.length === 0) {
        lastSectorKeyRef.current = '';
        setSectorState({ key: '', data: null });
      }
      return;
    }

    // Same structural star/hyperlane layout (e.g. Stage 2 enrichment): keep GPU buffers
    // intact and update `node.system` references in-place so zero shaders recompile.
    if (lastSectorKeyRef.current === structuralKey) {
      setSectorState((prev) => {
        if (!prev.data || prev.key !== structuralKey) return prev;
        if (prev.data.systems3D.length === gridData.systems.length) {
          for (let i = 0; i < prev.data.systems3D.length; i++) {
            prev.data.systems3D[i].system = gridData.systems[i];
          }
        }
        return prev;
      });
      return;
    }

    let cancelled = false;
    const worker = getSectorWorker();
    if (!worker) {
      const syncData = generateSector3DSceneData(gridData);
      lastSectorKeyRef.current = structuralKey;
      setSectorState({ key: structuralKey, data: syncData });
      return;
    }

    postWorkerRequest({ type: 'buildSector', gridData })
      .then((msg) => {
        if (cancelled) return;
        if (msg.type === 'sectorResult') {
          const { nodesMeta, ...typedBuffers } = msg.sceneData;
          const systems = latestSystemsRef.current;
          const systems3D = nodesMeta.map((m) => ({
            system: systems[m.systemIndex] ?? gridData.systems[m.systemIndex],
            x: m.x,
            y: m.y,
            z: m.z,
            pickRadius: m.pickRadius,
            isSMBH: m.isSMBH,
            isBH: m.isBH,
          }));
          lastSectorKeyRef.current = structuralKey;
          setSectorState({
            key: structuralKey,
            data: { ...typedBuffers, systems3D },
          });
        } else {
          const syncData = generateSector3DSceneData(gridData);
          lastSectorKeyRef.current = structuralKey;
          setSectorState({ key: structuralKey, data: syncData });
        }
      })
      .catch(() => {
        if (cancelled) return;
        const syncData = generateSector3DSceneData(gridData);
        lastSectorKeyRef.current = structuralKey;
        setSectorState({ key: structuralKey, data: syncData });
      });

    return () => {
      cancelled = true;
    };
  }, [viewMode, structuralKey, gridData]);

  const sector3DData = viewMode === '3d' ? sectorState.data : null;

  const adjacentKey = useMemo(() => {
    if (viewMode !== '3d' || !sector3DData || adjacentSectors.length === 0) return '';
    return `${structuralKey}|${adjacentSectors.map((n) => `${n.coord}:${n.cachedSystems?.length ?? 0}`).join(',')}`;
  }, [viewMode, sector3DData, adjacentSectors, structuralKey]);

  useEffect(() => {
    if (!adjacentKey || !sector3DData || adjacentSectors.length === 0) {
      setAdjacentBuffers(null);
      return;
    }

    let cancelled = false;
    const centerHexRadius3D = gridData.hexRadius * sector3DData.scale;
    const worker = getSectorWorker();
    if (!worker) {
      setAdjacentBuffers(
        generateAdjacentSectors3D(
          adjacentSectors,
          centerHexRadius3D,
          sector3DData.scale,
          gridData.hexCenterX,
          gridData.hexCenterY
        )
      );
      return;
    }

    postWorkerRequest({
      type: 'buildAdjacent',
      neighbors: adjacentSectors,
      centerHexRadius3D,
      sectorScale: sector3DData.scale,
      sectorHexCenterX: gridData.hexCenterX,
      sectorHexCenterY: gridData.hexCenterY,
    })
      .then((msg) => {
        if (cancelled) return;
        if (msg.type === 'adjacentResult') {
          setAdjacentBuffers(msg.buffers);
        } else {
          setAdjacentBuffers(
            generateAdjacentSectors3D(
              adjacentSectors,
              centerHexRadius3D,
              sector3DData.scale,
              gridData.hexCenterX,
              gridData.hexCenterY
            )
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAdjacentBuffers(
          generateAdjacentSectors3D(
            adjacentSectors,
            centerHexRadius3D,
            sector3DData.scale,
            gridData.hexCenterX,
            gridData.hexCenterY
          )
        );
      });

    return () => {
      cancelled = true;
    };
  }, [adjacentKey]);

  return { sector3DData, adjacent3DBuffers: viewMode === '3d' ? adjacentBuffers : null };
}
