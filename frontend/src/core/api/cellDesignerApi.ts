import { apiClient } from './client';
import type {
  CustomAtom,
  CustomBond,
  CustomMolecule,
  CustomMoleculeRole,
} from '../celldesigner/customMolecule';
import type {
  BiochemistryConfig,
  OrganelleInstance,
  SolventType,
} from '../celldesigner/types';

export interface MoleculeRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  role: CustomMoleculeRole;
  formula: string;
  nextId: number;
  atoms: CustomAtom[];
  bonds: CustomBond[];
  isPublic: boolean;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface MoleculeInput {
  name: string;
  role: CustomMoleculeRole;
  nextId?: number;
  atoms: CustomAtom[];
  bonds: CustomBond[];
  isPublic?: boolean;
  orgId?: string;
  metadata?: Record<string, unknown>;
}

export interface LoadoutRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  solvent: SolventType;
  config: BiochemistryConfig | Record<string, unknown>;
  organelles: OrganelleInstance[];
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LoadoutInput {
  name: string;
  solvent: SolventType;
  config: BiochemistryConfig | Record<string, unknown>;
  organelles: OrganelleInstance[];
  isPublic?: boolean;
  orgId?: string;
}

export interface MoleculeExportBundle {
  version: number;
  exportedAt: string;
  molecules: Array<CustomMolecule & { formula?: string; isPublic?: boolean }>;
}

export function toCustomMolecule(rec: MoleculeRecord): CustomMolecule {
  return {
    id: rec.id,
    role: rec.role,
    name: rec.name,
    nextId: rec.nextId,
    atoms: rec.atoms,
    bonds: rec.bonds,
  };
}

export function toMoleculeInput(mol: CustomMolecule, isPublic = false): MoleculeInput {
  return {
    name: mol.name,
    role: mol.role,
    nextId: mol.nextId,
    atoms: mol.atoms,
    bonds: mol.bonds,
    isPublic,
  };
}

export const cellDesignerApi = {
  listMolecules: async (filter?: {
    scope?: 'mine' | 'public' | 'all';
    role?: CustomMoleculeRole;
    q?: string;
  }): Promise<MoleculeRecord[]> => {
    const res = await apiClient.get<{ molecules: MoleculeRecord[] }>('/celldesigner/molecules', {
      query: filter,
    });
    return res.molecules ?? [];
  },

  createMolecule: async (input: MoleculeInput): Promise<MoleculeRecord> => {
    const res = await apiClient.post<{ molecule: MoleculeRecord }>(
      '/celldesigner/molecules',
      input
    );
    return res.molecule;
  },

  getMolecule: async (id: string): Promise<MoleculeRecord> => {
    const res = await apiClient.get<{ molecule: MoleculeRecord }>(
      `/celldesigner/molecules/${encodeURIComponent(id)}`
    );
    return res.molecule;
  },

  updateMolecule: async (id: string, input: MoleculeInput): Promise<MoleculeRecord> => {
    const res = await apiClient.put<{ molecule: MoleculeRecord }>(
      `/celldesigner/molecules/${encodeURIComponent(id)}`,
      input
    );
    return res.molecule;
  },

  deleteMolecule: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/celldesigner/molecules/${encodeURIComponent(id)}`),

  importMolecules: (
    molecules: MoleculeInput[]
  ): Promise<{ molecules: MoleculeRecord[]; imported: number }> =>
    apiClient.post<{ molecules: MoleculeRecord[]; imported: number }>(
      '/celldesigner/molecules/import',
      { molecules }
    ),

  exportMolecules: (filter?: {
    scope?: 'mine' | 'public' | 'all';
    role?: CustomMoleculeRole;
  }): Promise<MoleculeExportBundle> =>
    apiClient.get<MoleculeExportBundle>('/celldesigner/molecules/export', { query: filter }),

  listLoadouts: async (filter?: {
    scope?: 'mine' | 'public' | 'all';
    solvent?: SolventType;
    q?: string;
  }): Promise<LoadoutRecord[]> => {
    const res = await apiClient.get<{ loadouts: LoadoutRecord[] }>('/celldesigner/loadouts', {
      query: filter,
    });
    return res.loadouts ?? [];
  },

  createLoadout: async (input: LoadoutInput): Promise<LoadoutRecord> => {
    const res = await apiClient.post<{ loadout: LoadoutRecord }>(
      '/celldesigner/loadouts',
      input
    );
    return res.loadout;
  },

  getLoadout: async (id: string): Promise<LoadoutRecord> => {
    const res = await apiClient.get<{ loadout: LoadoutRecord }>(
      `/celldesigner/loadouts/${encodeURIComponent(id)}`
    );
    return res.loadout;
  },

  updateLoadout: async (id: string, input: LoadoutInput): Promise<LoadoutRecord> => {
    const res = await apiClient.put<{ loadout: LoadoutRecord }>(
      `/celldesigner/loadouts/${encodeURIComponent(id)}`,
      input
    );
    return res.loadout;
  },

  deleteLoadout: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/celldesigner/loadouts/${encodeURIComponent(id)}`),
};
