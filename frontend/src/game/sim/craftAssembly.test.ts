import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAINT_LIVERY,
  MATERIAL_FINISH_OPTIONS,
  addOrReplaceAssemblyNode,
  buildLegacyShipAssembly,
  compileShipAssemblyToDesign,
  computeModeTelemetry,
  computePropellantMixDefaults,
  computeSystemReachTargets,
  createInitialShipAssembly,
  getAllAssemblySockets,
  getChassisSockets,
  reconcilePropellantTanks,
  removeAssemblyNode,
  setAssemblyHullConfig,
  setAssemblyPaint,
  updateAssemblyNode,
} from './craftAssembly';
import { createDefaultShipDesigns } from './designerCatalog';
import { SHIP_ROLE_TEMPLATES, buildShipTemplateAssembly } from './shipTemplates';
import type { TechId, WorldBody } from './types';

const MOCK_BODIES: WorldBody[] = [
  { id: 'earth', name: 'Earth', kind: 'planet', orbitAU: 1.0, gravityG: 1.0 } as WorldBody,
  { id: 'moon', name: 'Moon', kind: 'moon', parentId: 'earth', orbitAU: 1.0026, gravityG: 0.165 } as WorldBody,
  { id: 'mars', name: 'Mars', kind: 'planet', orbitAU: 1.524, gravityG: 0.38 } as WorldBody,
  { id: 'jupiter', name: 'Jupiter', kind: 'planet', orbitAU: 5.2, gravityG: 2.53 } as WorldBody,
];

describe('craftAssembly (Phase 1 Snap-Tree Engine)', () => {
  it('round-trips legacy default ship designs through buildLegacyShipAssembly', () => {
    for (const def of createDefaultShipDesigns()) {
      const tree = buildLegacyShipAssembly(def, DEFAULT_PAINT_LIVERY);
      const compiled = compileShipAssemblyToDesign({
        tree,
        name: def.name,
        id: def.id,
        fuelMassOverrideT: def.propulsion?.fuelMassT,
      });
      expect(compiled.hullId).toBe(def.hullId);
      expect(compiled.thrusters).toEqual(def.thrusters);
      expect(compiled.fuelManifest).toEqual(def.fuelManifest);
      expect(compiled.assembly?.nodes.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('exposes dynamic child sockets on truss_extender and cascades removal to children', () => {
    let tree = createInitialShipAssembly('freighter');
    tree = addOrReplaceAssemblyNode(tree, {
      id: 'truss-1',
      partId: 'truss_extender',
      socketId: 'radial_port',
      symmetry: 2,
      scale: 1.0,
    });
    const sockets = getAllAssemblySockets(tree);
    expect(sockets.some((s) => s.socketId === 'truss-1:tip')).toBe(true);
    expect(sockets.some((s) => s.socketId === 'truss-1:side')).toBe(true);

    tree = addOrReplaceAssemblyNode(tree, {
      id: 'tank-child',
      partId: 'prop_tank_module',
      parentId: 'truss-1',
      socketId: 'truss-1:tip',
      symmetry: 1,
      scale: 1.2,
      tankPropellant: 'gas',
      tankMassT: 40,
    });
    expect(tree.nodes.some((n) => n.id === 'tank-child')).toBe(true);

    tree = removeAssemblyNode(tree, 'truss-1');
    expect(tree.nodes.some((n) => n.id === 'truss-1')).toBe(false);
    expect(tree.nodes.some((n) => n.id === 'tank-child')).toBe(false);
  });

  it('scales thrust, heat rejection bonus & propellant capacity with radial symmetry', () => {
    let base = createInitialShipAssembly('shuttle');
    base = setAssemblyPaint(base, { primaryHex: '#94a3b8', accentHex: '#f59e0b' });
    const dBase = compileShipAssemblyToDesign({ tree: base, name: 'Base Shuttle' });

    let upgraded = addOrReplaceAssemblyNode(base, {
      id: 'rad-sym',
      partId: 'radiator_fin',
      socketId: 'radial_port',
      symmetry: 4,
      scale: 1.0,
    });
    upgraded = addOrReplaceAssemblyNode(upgraded, {
      id: 'tank-sym',
      partId: 'prop_tank_module',
      socketId: 'radial_aft',
      symmetry: 2,
      scale: 1.25,
      tankPropellant: 'oxygen',
      tankMassT: 30,
    });
    upgraded = updateAssemblyNode(upgraded, 'rad-sym', { scale: 1.1 });

    const dUp = compileShipAssemblyToDesign({ tree: upgraded, name: 'Symmetry Shuttle' });
    expect(dUp.heatRejectionBonus).toBeGreaterThan(0);
    expect(dUp.maxHull).toBeGreaterThan(dBase.maxHull);
    expect(dUp.paint?.primaryHex).toBe('#94a3b8');
    expect(dUp.propulsion!.fuelMassT).toBeGreaterThan(dBase.propulsion!.fuelMassT);
  });

  it('reconciles per-propellant tank mixes and flags starved required propellants', () => {
    const mix = computePropellantMixDefaults(['gas', 'oxygen', 'energy'], 200);
    expect((mix.gas ?? 0) + (mix.oxygen ?? 0)).toBe(200);
    expect(mix.oxygen).toBeGreaterThan(mix.gas!);

    const rec = reconcilePropellantTanks({ gas: 50, oxygen: 0 }, ['gas', 'oxygen', 'energy'], 200);
    expect(rec.starvedPropellants).toEqual(['oxygen']);

    const tree = createInitialShipAssembly('shuttle');
    const design = compileShipAssemblyToDesign({
      tree,
      name: 'Starved Test',
      propellantTanksT: { gas: 80, oxygen: 0 },
    });
    const tel = computeModeTelemetry(design, 'hydrox_bell', 1.0);
    expect(tel.starvedPropellants).toContain('oxygen');
  });

  it('builds distinct mode telemetry & system reach targets across hybrid thrusters', () => {
    let tree = createInitialShipAssembly('freighter');
    tree = addOrReplaceAssemblyNode(tree, {
      id: 'ion-main',
      partId: 'ion_hall',
      socketId: 'propulsion',
    });
    tree = addOrReplaceAssemblyNode(tree, {
      id: 'chem-boost',
      partId: 'hydrox_bell',
      socketId: 'radial_aft',
      symmetry: 2,
      scale: 1.0,
    });
    const design = compileShipAssemblyToDesign({ tree, name: 'Hybrid Freighter' });

    const autoTel = computeModeTelemetry(design, 'auto', 1.0);
    const ionTel = computeModeTelemetry(design, 'ion_hall', 1.0);
    expect(autoTel.deltaVKms).toBeGreaterThan(0);
    expect(ionTel.modeId).toBe('ion_hall');

    const targets = computeSystemReachTargets(design, MOCK_BODIES, 'earth', 'auto');
    expect(targets.length).toBe(3);
    const mars = targets.find((t) => t.name === 'Mars');
    const jupiter = targets.find((t) => t.name === 'Jupiter');
    expect(mars).toBeDefined();
    expect(jupiter).toBeDefined();
    expect(jupiter!.etaDays).toBeGreaterThan(mars!.etaDays);
  });

  it('generates valid designs for all 6 role templates at Year 2000 & full-tech unlocks', () => {
    const fullTechs: TechId[] = [
      'ion_propulsion',
      'nuclear_thermal_propulsion',
      'fusion_torch_drives',
      'antimatter_containment',
    ];
    for (const tpl of SHIP_ROLE_TEMPLATES) {
      const early = buildShipTemplateAssembly(tpl.id, []);
      const dEarly = compileShipAssemblyToDesign({
        tree: early.tree,
        name: early.name,
        propellantTanksT: early.propellantTanksT,
        roleTemplate: tpl.id,
      });
      expect(dEarly.hullId).toBe(tpl.hullId);
      expect(dEarly.maxHull).toBeGreaterThan(0);
      expect(dEarly.assembly?.nodes.length).toBeGreaterThanOrEqual(5);

      const late = buildShipTemplateAssembly(tpl.id, fullTechs);
      const dLate = compileShipAssemblyToDesign({
        tree: late.tree,
        name: late.name,
        propellantTanksT: late.propellantTanksT,
        roleTemplate: tpl.id,
      });
      expect(dLate.kinematics!.deltaVKms).toBeGreaterThanOrEqual(dEarly.kinematics!.deltaVKms);
    }
  });

  it('scales hardpoint sockets & hull HP/mass with parametric hull config and persists finish', () => {
    expect(MATERIAL_FINISH_OPTIONS.length).toBe(5);
    const base = createInitialShipAssembly('shuttle');
    const baseSocks = getChassisSockets('shuttle');
    const stretched = setAssemblyHullConfig(base, {
      lengthScale: 1.4,
      radiusScale: 1.25,
      noseStyle: 'heavy_prow',
      crossSection: 'hexagonal',
      finStyle: 'armor_strakes',
      armorCladding: 85,
    });
    const painted = setAssemblyPaint(stretched, { finish: 'thermal_ceramic' });
    const stretchedSocks = getChassisSockets('shuttle', painted.hullConfig);

    const baseRad = baseSocks.find((s) => s.socketId === 'radial_port')!;
    const stretchRad = stretchedSocks.find((s) => s.socketId === 'radial_port')!;
    expect(stretchRad.offsetLocal[0]).toBeGreaterThan(baseRad.offsetLocal[0]);

    const dBase = compileShipAssemblyToDesign({ tree: base, name: 'Base Shuttle' });
    const dMod = compileShipAssemblyToDesign({ tree: painted, name: 'Armored Shuttle' });
    expect(dMod.maxHull).toBeGreaterThan(dBase.maxHull);
    expect(dMod.paint?.finish).toBe('thermal_ceramic');
  });
});
