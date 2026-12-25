import { clamp } from '../math/mathUtils';
import { CustomMolecule } from './customMolecule';
import { ProteinConfig } from './proteins';

export type ResidueProperty = 'start' | 'helix' | 'disulfide' | 'hydrophobic' | 'cryo' | 'stop';

export interface CodonEntry {
  codon: string;
  label: string;
  property: ResidueProperty;
  customAminoAcidId?: string;
}

export const DEFAULT_CODON_TABLE: CodonEntry[] = [
  { codon: 'ATG', label: 'Met (Start)', property: 'start' },
  { codon: 'GCG', label: 'Ala (α-Helix)', property: 'helix' },
  { codon: 'TGC', label: 'Cys (S–S Bridge)', property: 'disulfide' },
  { codon: 'TTC', label: 'Phe (Hydrophobic)', property: 'hydrophobic' },
  { codon: 'GGC', label: 'Gly (Cryo-Flex)', property: 'cryo' },
  { codon: 'CAG', label: 'Gln (Helix)', property: 'helix' },
  { codon: 'TAA', label: 'STOP', property: 'stop' },
];

export const DEFAULT_GENE_BASES: string[] = [
  'A', 'T', 'G',
  'G', 'C', 'G',
  'T', 'G', 'C',
  'T', 'T', 'C',
  'G', 'G', 'C',
  'T', 'A', 'A',
];

export interface TranslationResult {
  codons: { codon: string; label: string; property: ResidueProperty; customName?: string }[];
  helixRatio: number;
  disulfideBridges: number;
  hydrophobicCore: number;
  catalyticYield: number;
}

export function translateGeneToProtein(
  bases: string[],
  codonTable: CodonEntry[],
  library: CustomMolecule[]
): TranslationResult {
  const tableMap = new Map<string, CodonEntry>();
  for (const entry of codonTable) {
    tableMap.set(entry.codon.toUpperCase(), entry);
  }
  const libMap = new Map(library.map((m) => [m.id, m]));

  const codons: TranslationResult['codons'] = [];
  let helixCount = 0;
  let disulfideCount = 0;
  let hydroCount = 0;
  let cryoCount = 0;
  let customCount = 0;

  for (let i = 0; i + 2 < bases.length; i += 3) {
    const triplet = `${bases[i]}${bases[i + 1]}${bases[i + 2]}`.toUpperCase();
    const match = tableMap.get(triplet);
    if (!match) {
      codons.push({ codon: triplet, label: 'Xaa (Unmapped)', property: 'cryo' });
      cryoCount++;
      continue;
    }

    const customMol = match.customAminoAcidId ? libMap.get(match.customAminoAcidId) : undefined;
    codons.push({
      codon: triplet,
      label: customMol ? customMol.name : match.label,
      property: match.property,
      customName: customMol?.name,
    });

    if (match.property === 'stop') break;
    if (customMol) customCount++;
    if (match.property === 'helix' || match.property === 'start') helixCount++;
    if (match.property === 'disulfide') disulfideCount++;
    if (match.property === 'hydrophobic') hydroCount++;
    if (match.property === 'cryo') cryoCount++;
  }

  const activeLen = Math.max(1, codons.filter((c) => c.property !== 'stop').length);
  const helixRatio = clamp(Number((0.25 + (helixCount / activeLen) * 0.65).toFixed(2)), 0.15, 0.9);
  const disulfideBridges = clamp(disulfideCount, 0, 6);
  const hydrophobicCore = clamp(Number((0.3 + (hydroCount / activeLen) * 0.6).toFixed(2)), 0.2, 0.9);
  const catalyticYield = Math.round(activeLen * 3 + customCount * 5 - cryoCount * 0.5);

  return {
    codons,
    helixRatio,
    disulfideBridges,
    hydrophobicCore,
    catalyticYield: Math.max(0, catalyticYield),
  };
}

export function applyTranslationToProtein(
  protein: ProteinConfig,
  translation: TranslationResult
): ProteinConfig {
  return {
    ...protein,
    helixRatio: translation.helixRatio,
    disulfideBridges: translation.disulfideBridges,
    hydrophobicCore: translation.hydrophobicCore,
  };
}
