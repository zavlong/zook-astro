import type { ArchitectSystem, CelestialBody } from '../../types/architect';

export function addSystemBody(prev: ArchitectSystem, type = 'pc_continental'): ArchitectSystem {
  const lastSMA = prev.bodies.length > 0 ? prev.bodies[prev.bodies.length - 1].sma : 0.4;
  const newBody: CelestialBody = {
    id: `b_${Date.now()}`,
    name:
      type === 'belt'
        ? 'Asteroid Belt Ring'
        : `${prev.star.name} ${String.fromCharCode(98 + prev.bodies.length)}`,
    sma: parseFloat((lastSMA * 1.5 + 0.3).toFixed(2)),
    type,
    size: type === 'belt' ? 4 : 18,
    speed: 1.0,
    moons: [],
  };
  return { ...prev, bodies: [...prev.bodies, newBody] };
}

export function moveSystemBody(prev: ArchitectSystem, index: number, delta: number): ArchitectSystem {
  const target = index + delta;
  if (target < 0 || target >= prev.bodies.length) return prev;
  const updated = [...prev.bodies];
  [updated[index], updated[target]] = [updated[target], updated[index]];
  return { ...prev, bodies: updated };
}

export function addBodyMoon(prev: ArchitectSystem, bodyIndex: number): ArchitectSystem {
  return {
    ...prev,
    bodies: prev.bodies.map((b, i) => {
      if (i !== bodyIndex) return b;
      const roman = ['I', 'II', 'III', 'IV', 'V', 'VI'][b.moons.length] || 'Moon';
      return {
        ...b,
        moons: [
          ...b.moons,
          {
            id: `m_${Date.now()}`,
            name: `${b.name} ${roman}`,
            size: 7,
            dist: 3.5,
            type: 'pc_barren_cold',
            moons: [],
          },
        ],
      };
    }),
  };
}

export function removeBodyMoon(prev: ArchitectSystem, bodyIndex: number, moonIndex: number): ArchitectSystem {
  return {
    ...prev,
    bodies: prev.bodies.map((b, i) =>
      i === bodyIndex ? { ...b, moons: b.moons.filter((_, mi) => mi !== moonIndex) } : b
    ),
  };
}

export function addMoonSubMoon(prev: ArchitectSystem, bodyIndex: number, moonIndex: number): ArchitectSystem {
  return {
    ...prev,
    bodies: prev.bodies.map((b, i) =>
      i === bodyIndex
        ? {
            ...b,
            moons: b.moons.map((m, mi) =>
              mi === moonIndex
                ? {
                    ...m,
                    moons: [
                      ...(m.moons || []),
                      {
                        id: `sm_${Date.now()}`,
                        name: `${m.name} Satellite`,
                        size: 4,
                        dist: 2.0,
                        type: 'pc_barren_cold',
                      },
                    ],
                  }
                : m
            ),
          }
        : b
    ),
  };
}

export function removeMoonSubMoon(
  prev: ArchitectSystem,
  bodyIndex: number,
  moonIndex: number,
  subMoonIndex: number
): ArchitectSystem {
  return {
    ...prev,
    bodies: prev.bodies.map((b, i) =>
      i === bodyIndex
        ? {
            ...b,
            moons: b.moons.map((m, mi) =>
              mi === moonIndex
                ? { ...m, moons: m.moons.filter((_, smi) => smi !== subMoonIndex) }
                : m
            ),
          }
        : b
    ),
  };
}
