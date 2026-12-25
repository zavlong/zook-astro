import React from 'react';
import { Eye, RotateCcw, Sun, Crosshair } from 'lucide-react';
import { StarSystem } from '../../../types/astrophysics';
import { Button, Badge } from '../../ui';

interface CircumstellarCameraPresetsProps {
  onSetCameraPreset: (preset: 'top' | 'inclined' | 'edge') => void;
  onFocusSun: () => void;
  onToggleActivePlanetFocus: () => void;
  focusedPlanet: number | null;
  selectedStar: StarSystem | null;
  isExpanded?: boolean;
}

export const CircumstellarCameraPresets: React.FC<CircumstellarCameraPresetsProps> = ({
  onSetCameraPreset,
  onFocusSun,
  onToggleActivePlanetFocus,
  focusedPlanet,
  selectedStar,
  isExpanded = false,
}) => {
  const activePlanet =
    focusedPlanet !== null && focusedPlanet >= 0 ? selectedStar?.planets[focusedPlanet] : null;

  if (!isExpanded) {
    // Compact single-row bottom-left bar in mini SEC-07 viewport so it never collides with playback controls
    return (
      <div className="absolute bottom-1.5 left-1.5 z-20 flex items-center gap-0.5 zk-overlay-panel p-0.5 pointer-events-auto max-w-[calc(100%-12px)] overflow-x-auto">
        <Button variant="ghost" size="xs" onClick={() => onSetCameraPreset('top')} title="Top-Down Polar View">
          Top
        </Button>
        <Button variant="ghost" size="xs" onClick={() => onSetCameraPreset('inclined')} title="Inclined 45° View">
          45°
        </Button>
        <Button variant="ghost" size="xs" onClick={() => onSetCameraPreset('edge')} title="Ecliptic Edge-On">
          Edge
        </Button>
        <Button
          variant="ghost"
          size="xs"
          icon={<Sun />}
          aria-pressed={focusedPlanet === null || focusedPlanet < 0}
          onClick={onFocusSun}
          title="Center on Host Star"
        />
        <Button
          variant="ghost"
          size="xs"
          icon={<Crosshair />}
          aria-pressed={Boolean(activePlanet)}
          onClick={onToggleActivePlanetFocus}
          title={activePlanet ? 'Return to Overview' : 'Track Active Planet'}
        />
      </div>
    );
  }

  return (
    <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5 pointer-events-auto max-w-[calc(100%-240px)]">
      <Badge tone="ok" variant="soft" className="zk-overlay-panel shrink-0 hidden md:inline-flex">
        <Eye className="size-3" aria-hidden />
        Raytraced Solar Shadows
      </Badge>

      <div className="zk-overlay-panel p-1 flex items-center gap-1 flex-nowrap">
        <Button variant="ghost" size="xs" onClick={() => onSetCameraPreset('top')} title="Top-Down Polar View">
          Top
        </Button>
        <Button variant="ghost" size="xs" onClick={() => onSetCameraPreset('inclined')} title="Inclined Perspective (45°)">
          45°
        </Button>
        <Button variant="ghost" size="xs" onClick={() => onSetCameraPreset('edge')} title="Ecliptic Edge-On View">
          Edge
        </Button>
        <Button
          variant="ghost"
          size="xs"
          icon={<Sun />}
          aria-pressed={focusedPlanet === null || focusedPlanet < 0}
          onClick={onFocusSun}
          title="Center camera on Host Star"
        >
          Star
        </Button>
        <Button
          variant="ghost"
          size="xs"
          icon={<Crosshair />}
          aria-pressed={Boolean(activePlanet)}
          onClick={onToggleActivePlanetFocus}
          title={activePlanet ? 'Unlock Camera / Return to Overview' : 'Focus & Track Active Planet'}
        >
          {activePlanet ? 'Tracking' : 'Target'}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          iconOnly
          icon={<RotateCcw />}
          onClick={() => {
            onFocusSun();
            onSetCameraPreset('inclined');
          }}
          aria-label="Reset to System Overview"
          title="Reset to System Overview"
        />
      </div>

      {activePlanet && (
        <div className="zk-overlay-panel px-2 h-7 flex items-center gap-1.5 text-[11px] font-mono text-ink shrink-0">
          <span
            className="size-2 rounded-full shrink-0"
            style={{ backgroundColor: activePlanet.color }}
          />
          <span className="font-semibold truncate max-w-[110px]">{activePlanet.name}</span>
          <Button variant="ghost" size="xs" onClick={onFocusSun}>
            Exit
          </Button>
        </div>
      )}
    </div>
  );
};
