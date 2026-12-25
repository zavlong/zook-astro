import React from 'react';
import { Globe, Orbit } from 'lucide-react';
import { RealisticPlanetBody } from '../../../core/data/starSystemData';
import { PLANET_CLASSES } from '../../../core/data/systemEditorData';

interface EditorPlanetOrbitalFieldsProps {
  planetBody: RealisticPlanetBody;
  getPlanetDraft: (field: keyof RealisticPlanetBody) => string;
  isPlanetBlank: (field: keyof RealisticPlanetBody) => boolean;
  onPlanetFieldChange: (field: keyof RealisticPlanetBody, text: string) => void;
  onUpdatePlanetField: <K extends keyof RealisticPlanetBody>(
    field: K,
    value: RealisticPlanetBody[K]
  ) => void;
}

export const EditorPlanetOrbitalFields: React.FC<EditorPlanetOrbitalFieldsProps> = ({
  planetBody,
  getPlanetDraft,
  isPlanetBlank,
  onPlanetFieldChange,
  onUpdatePlanetField,
}) => {
  const orbitalNumericFields: Array<{
    field: keyof RealisticPlanetBody;
    label: string;
    placeholder: string;
  }> = [
    { field: 'a', label: 'Semi-Major Axis (AU)', placeholder: '1.0' },
    { field: 'e', label: 'Eccentricity (e)', placeholder: '0.02' },
    { field: 'orbitalPeriodDays', label: 'Orbital Period (Days)', placeholder: '365.2' },
    { field: 'incDeg', label: 'Inclination (Deg)', placeholder: '1.2' },
    { field: 'rotationHours', label: 'Rotation (Hours)', placeholder: '24.0' },
    { field: 'axialTiltDeg', label: 'Axial Tilt (Deg)', placeholder: '23.4' },
  ];

  const physicalNumericFields: Array<{
    field: keyof RealisticPlanetBody;
    label: string;
    placeholder: string;
  }> = [
    { field: 'massEarth', label: 'Mass (M⊕)', placeholder: '1.0' },
    { field: 'radiusEarth', label: 'Radius (R⊕)', placeholder: '1.0' },
    { field: 'gravityG', label: 'Surface Gravity (g)', placeholder: '1.0' },
    { field: 'densityGcm3', label: 'Density (g/cm³)', placeholder: '5.51' },
    { field: 'rockFrac', label: 'Rock Fraction (0-1)', placeholder: '0.7' },
    { field: 'iceFrac', label: 'Ice Fraction (0-1)', placeholder: '0.3' },
    { field: 'gasFrac', label: 'Gas Fraction (0-1)', placeholder: '0.0' },
  ];

  return (
    <>
      <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
        <div className="zk-label flex items-center gap-2 text-accent">
          <Orbit className="h-4 w-4" />
          <span>Orbital Mechanics</span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {orbitalNumericFields.map(({ field, label, placeholder }) => {
            const blank = isPlanetBlank(field);
            return (
              <div key={String(field)}>
                <label className="zk-label text-ink-dim">{label}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={getPlanetDraft(field)}
                  onChange={(e) => onPlanetFieldChange(field, e.target.value)}
                  className={`zk-num mt-1 w-full rounded-md border bg-surface px-3 py-1.5 text-xs focus:border-accent focus:outline-none ${
                    blank
                      ? 'border-warn/60 text-warn placeholder:text-warn/70'
                      : 'border-line text-ink'
                  }`}
                  placeholder={blank ? 'Blank — click Auto-Fill' : placeholder}
                />
              </div>
            );
          })}
          <div>
            <label className="zk-label text-ink-dim">Spin State</label>
            <select
              value={planetBody.spinState || 'Prograde'}
              onChange={(e) => onUpdatePlanetField('spinState', e.target.value)}
              className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
            >
              <option value="Prograde">Normal Prograde</option>
              <option value="Retrograde">Retrograde</option>
              <option value="Tidally Locked">Tidally Locked</option>
              <option value="3:2 Spin-Orbit">3:2 Spin-Orbit Resonance</option>
            </select>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
        <div className="zk-label flex items-center gap-2 text-accent">
          <Globe className="h-4 w-4" />
          <span>Mass, Size &amp; Classification</span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2">
            <label className="zk-label text-ink-dim">Planetary Class</label>
            <select
              value={planetBody.planetClass}
              onChange={(e) => onUpdatePlanetField('planetClass', e.target.value)}
              className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
            >
              {PLANET_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>
          {physicalNumericFields.map(({ field, label, placeholder }) => {
            const blank = isPlanetBlank(field);
            return (
              <div key={String(field)}>
                <label className="zk-label text-ink-dim">{label}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={getPlanetDraft(field)}
                  onChange={(e) => onPlanetFieldChange(field, e.target.value)}
                  className={`zk-num mt-1 w-full rounded-md border bg-surface px-3 py-1.5 text-xs focus:border-accent focus:outline-none ${
                    blank
                      ? 'border-warn/60 text-warn placeholder:text-warn/70'
                      : 'border-line text-ink'
                  }`}
                  placeholder={blank ? 'Blank — click Auto-Fill' : placeholder}
                />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};
