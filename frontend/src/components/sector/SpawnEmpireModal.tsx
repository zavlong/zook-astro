import React, { useEffect, useState } from 'react';
import { Crown, Dices } from 'lucide-react';
import {
  ALIEN_PHENOTYPES,
  AlienPhenotype,
  ColonyDesignation,
  EMPIRE_ETHICS,
  EMPIRE_GOVERNMENTS,
  EmpireEthic,
  EmpireGovernmentType,
  generateRandomEmpire,
  generateRandomEmpireName,
  generateRandomEthicsAndGov,
  makeMoonKey,
  makePlanetKey,
  PHENOTYPE_LIST,
  SectorEmpire,
} from '../../core/data/empireSession';
import { SectorHexSystem } from '../../core/data/sectorData';
import { Badge, Button, Dialog, TextField } from '../ui';
import {
  EmpireColorSection,
  EthicsSelectorSection,
  GovernmentSelectorSection,
  PhenotypeSelectorSection,
} from './EmpireCustomizerSections';

interface SpawnEmpireModalProps {
  isOpen: boolean;
  onClose: () => void;
  homeworldSystem: SectorHexSystem | null;
  existingEmpires: SectorEmpire[];
  onFoundEmpire: (empire: SectorEmpire) => void;
}

function resolveHomeworldPlanetKey(homeworldSystem: SectorHexSystem): string | undefined {
  const zones = homeworldSystem.sysResult?.zones;
  if (!zones) return undefined;

  const isPrimeWorld = (
    cls: string,
    tempK: number,
    hydro?: { solvent?: string; biosphere?: string | null; coveragePct?: number } | null
  ) =>
    cls.includes('Habitable') ||
    cls.includes('Ammonia') ||
    cls.includes('Cryo-Ammonia') ||
    hydro?.solvent === 'NH3-H2O' ||
    Boolean(hydro?.biosphere) ||
    (tempK >= 255 && tempK <= 335 && Boolean(hydro) && (hydro?.coveragePct || 0) > 5);

  for (let zIdx = 0; zIdx < zones.length; zIdx++) {
    const z = zones[zIdx];
    for (let bIdx = 0; bIdx < z.bodies.length; bIdx++) {
      const b = z.bodies[bIdx];
      if (b.kind === 'planet' && isPrimeWorld(b.planetClass, b.surfaceTempK, b.hydrosphere)) {
        return makePlanetKey(homeworldSystem.id, `z${zIdx}_p${bIdx + 1}`);
      }
    }
  }

  for (let zIdx = 0; zIdx < zones.length; zIdx++) {
    const z = zones[zIdx];
    for (let bIdx = 0; bIdx < z.bodies.length; bIdx++) {
      const b = z.bodies[bIdx];
      if (b.kind === 'planet' && Array.isArray(b.moons)) {
        for (let mIdx = 0; mIdx < b.moons.length; mIdx++) {
          const m = b.moons[mIdx];
          if (isPrimeWorld(m.moonClass, m.surfaceTempK, m.hydrosphere)) {
            return makeMoonKey(homeworldSystem.id, zIdx, bIdx, mIdx);
          }
        }
      }
    }
  }

  for (let zIdx = 0; zIdx < zones.length; zIdx++) {
    const z = zones[zIdx];
    for (let bIdx = 0; bIdx < z.bodies.length; bIdx++) {
      if (z.bodies[bIdx].kind === 'planet') {
        return makePlanetKey(homeworldSystem.id, `z${zIdx}_p${bIdx + 1}`);
      }
    }
  }

  return undefined;
}

export const SpawnEmpireModal: React.FC<SpawnEmpireModalProps> = ({
  isOpen,
  onClose,
  homeworldSystem,
  existingEmpires,
  onFoundEmpire,
}) => {
  const [empireName, setEmpireName] = useState<string>('');
  const [empireColor, setEmpireColor] = useState<string>('#10b981');
  const [phenotype, setPhenotype] = useState<AlienPhenotype>(ALIEN_PHENOTYPES.humanoid);
  const [government, setGovernment] = useState<EmpireGovernmentType>(EMPIRE_GOVERNMENTS.democracy);
  const [ethics, setEthics] = useState<EmpireEthic[]>([
    EMPIRE_ETHICS.materialist,
    EMPIRE_ETHICS.egalitarian,
  ]);

  useEffect(() => {
    if (isOpen && homeworldSystem) {
      const usedColors = existingEmpires.map((e) => e.color);
      const generated = generateRandomEmpire(homeworldSystem, usedColors);
      setEmpireName(generated.name);
      setEmpireColor(generated.color);
      setPhenotype(generated.phenotype);
      setGovernment(generated.government);
      setEthics(generated.ethics);
    }
  }, [isOpen, homeworldSystem, existingEmpires]);

  if (!isOpen || !homeworldSystem) return null;

  const handleRerollName = () => setEmpireName(generateRandomEmpireName(phenotype.id));

  const handleRerollPhenotype = () => {
    const randomP = PHENOTYPE_LIST[Math.floor(Math.random() * PHENOTYPE_LIST.length)];
    setPhenotype(randomP);
  };

  const handleRerollGovAndEthics = () => {
    const res = generateRandomEthicsAndGov(phenotype.id);
    setGovernment(res.government);
    setEthics(res.ethics);
  };

  const handleToggleEthic = (ethic: EmpireEthic) => {
    if (ethic.id === 'gestalt') {
      setEthics([EMPIRE_ETHICS.gestalt]);
      setGovernment(EMPIRE_GOVERNMENTS.hivemind);
      return;
    }

    const nonGestalt = ethics.filter((e) => e.id !== 'gestalt');
    if (nonGestalt.some((e) => e.id === ethic.id)) {
      if (nonGestalt.length > 1) {
        setEthics(nonGestalt.filter((e) => e.id !== ethic.id));
      }
      return;
    }

    let filtered = nonGestalt.filter((e) => e.oppositeId !== ethic.id && ethic.oppositeId !== e.id);
    if (filtered.length >= 3) {
      filtered = filtered.slice(1);
    }
    setEthics([...filtered, ethic]);
  };

  const handleConfirm = () => {
    const id = `emp-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const homeworldPlanetKey = resolveHomeworldPlanetKey(homeworldSystem);
    const claimedPlanetKeys = homeworldPlanetKey ? [homeworldPlanetKey] : [];
    const planetDesignations: Record<string, ColonyDesignation> = {};
    if (homeworldPlanetKey) {
      planetDesignations[homeworldPlanetKey] = 'Capital';
    }

    const newEmpire: SectorEmpire = {
      id,
      name: empireName.trim() || 'Alien Dominion',
      color: empireColor,
      phenotype,
      government,
      ethics,
      homeworldSystemId: homeworldSystem.id,
      homeworldName: homeworldSystem.name,
      homeworldCoord: homeworldSystem.coord,
      homeworldPlanetKey,
      claimedSystemIds: [homeworldSystem.id],
      claimedPlanetKeys,
      planetDesignations,
      createdAt: Date.now(),
    };
    onFoundEmpire(newEmpire);
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Spawn Alien Empire"
      description={`${phenotype.icon} ${phenotype.name} · ${government.icon} ${government.name} · Capital: ${homeworldSystem.name} (${homeworldSystem.coord})`}
      width={680}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-[11px] text-ink-dim">
            Tip: Hold <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[10px] text-ink-muted">Shift</kbd> + click stars in sector or claim worlds in StarGen.
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="accent"
              size="sm"
              onClick={handleConfirm}
              icon={<Crown className="h-3.5 w-3.5" />}
            >
              Found Empire
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="zk-label text-ink-muted">Empire Name</span>
            <Button variant="ghost" size="xs" onClick={handleRerollName} icon={<Dices className="h-3.5 w-3.5" />}>
              Reroll Name
            </Button>
          </div>
          <TextField
            label="Empire Name"
            value={empireName}
            onChange={(e) => setEmpireName(e.target.value)}
            placeholder="Enter empire name..."
          />
        </div>

        <EmpireColorSection empireColor={empireColor} onChangeColor={setEmpireColor} />
        <PhenotypeSelectorSection
          phenotype={phenotype}
          onSelect={setPhenotype}
          onReroll={handleRerollPhenotype}
        />
        <GovernmentSelectorSection
          government={government}
          onSelect={setGovernment}
          onReroll={handleRerollGovAndEthics}
        />
        <EthicsSelectorSection ethics={ethics} onToggle={handleToggleEthic} />

        {/* Summary Preview Banner */}
        <div
          className="flex items-center gap-3 rounded-lg border p-3 transition"
          style={{
            backgroundColor: `${empireColor}14`,
            borderColor: `${empireColor}55`,
          }}
        >
          <div
            className="flex h-10 w-10 items-center justify-center rounded-lg border text-xl shadow"
            style={{
              backgroundColor: `${empireColor}25`,
              borderColor: empireColor,
            }}
          >
            {phenotype.icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink">
              <span className="truncate">{empireName || 'Unnamed Empire'}</span>
              <Badge tone="accent" variant="soft">
                Capital: {homeworldSystem.name}
              </Badge>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
              <span className="font-semibold text-ink">
                {government.icon} {government.name}
              </span>
              <span className="text-ink-dim">·</span>
              {ethics.map((e) => (
                <Badge key={e.id} tone="neutral" variant="outline">
                  {e.icon} {e.name}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
};
