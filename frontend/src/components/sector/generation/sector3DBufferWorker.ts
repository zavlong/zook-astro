/**
 * Zook Astro — Sector 3D Buffer Generation Web Worker
 *
 * Offloads `generateSector3DSceneData` and `generateAdjacentSectors3D` off the
 * main UI thread and returns all typed-array buffers zero-copy via Transferables.
 */

import type { SectorHexGridData } from '../../../core/data/sectorData';
import {
  type AdjacentSectorDescriptor,
  generateAdjacentSectors3D,
} from './adjacentSectorsGen';
import { generateSector3DSceneData } from './sector3DPointCloudGen';

export interface Sector3DNodeMeta {
  systemIndex: number;
  x: number;
  y: number;
  z: number;
  pickRadius: number;
  isSMBH: boolean;
  isBH: boolean;
}

export type Sector3DWorkerInMessage =
  | { type: 'buildSector'; requestId: number; gridData: SectorHexGridData }
  | {
      type: 'buildAdjacent';
      requestId: number;
      neighbors: AdjacentSectorDescriptor[];
      centerHexRadius3D: number;
      sectorScale: number;
      sectorHexCenterX: number;
      sectorHexCenterY: number;
    };

export type Sector3DWorkerOutMessage =
  | {
      type: 'sectorResult';
      requestId: number;
      sceneData: Omit<ReturnType<typeof generateSector3DSceneData>, 'systems3D'> & {
        nodesMeta: Sector3DNodeMeta[];
      };
    }
  | {
      type: 'adjacentResult';
      requestId: number;
      buffers: ReturnType<typeof generateAdjacentSectors3D>;
    }
  | { type: 'error'; requestId: number; message: string };

function collectTransferables(obj: Record<string, unknown>): Transferable[] {
  const seen = new Set<ArrayBufferLike>();
  const out: Transferable[] = [];
  for (const val of Object.values(obj)) {
    if (ArrayBuffer.isView(val) && !seen.has(val.buffer)) {
      seen.add(val.buffer);
      out.push(val.buffer);
    }
  }
  return out;
}

const workerScope = self as unknown as {
  postMessage: (msg: Sector3DWorkerOutMessage, transfer?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<Sector3DWorkerInMessage>) => void) | null;
};

workerScope.onmessage = (ev: MessageEvent<Sector3DWorkerInMessage>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'buildSector') {
      const full = generateSector3DSceneData(msg.gridData);
      const { systems3D, ...typedBuffers } = full;
      const nodesMeta: Sector3DNodeMeta[] = systems3D.map((n, idx) => ({
        systemIndex: idx,
        x: n.x,
        y: n.y,
        z: n.z,
        pickRadius: n.pickRadius,
        isSMBH: n.isSMBH,
        isBH: n.isBH,
      }));
      const transfer = collectTransferables(typedBuffers as unknown as Record<string, unknown>);
      workerScope.postMessage(
        {
          type: 'sectorResult',
          requestId: msg.requestId,
          sceneData: { ...typedBuffers, nodesMeta },
        },
        transfer
      );
    } else if (msg.type === 'buildAdjacent') {
      const buffers = generateAdjacentSectors3D(
        msg.neighbors,
        msg.centerHexRadius3D,
        msg.sectorScale,
        msg.sectorHexCenterX,
        msg.sectorHexCenterY
      );
      const transfer = collectTransferables(buffers as unknown as Record<string, unknown>);
      workerScope.postMessage(
        { type: 'adjacentResult', requestId: msg.requestId, buffers },
        transfer
      );
    }
  } catch (err) {
    workerScope.postMessage({
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
