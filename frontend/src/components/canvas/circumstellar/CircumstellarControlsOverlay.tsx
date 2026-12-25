import React from 'react';
import { Play, Pause, Maximize2 } from 'lucide-react';
import { Button } from '../../ui';

interface CircumstellarControlsOverlayProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: number;
  onSpeedChange: (val: number) => void;
  isExpanded: boolean;
  onToggleExpand?: () => void;
}

export const CircumstellarControlsOverlay: React.FC<CircumstellarControlsOverlayProps> = ({
  isPlaying,
  onTogglePlay,
  speed,
  onSpeedChange,
  isExpanded,
  onToggleExpand,
}) => {
  if (!isExpanded) {
    // Compact non-overlapping top-right bar for mini SEC-07 viewport
    return (
      <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1 zk-overlay-panel p-0.5 pointer-events-auto">
        <Button
          variant="ghost"
          size="xs"
          iconOnly
          icon={isPlaying ? <Pause /> : <Play />}
          aria-pressed={!isPlaying}
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause 3D Orbits (Space)' : 'Resume 3D Orbits (Space)'}
          title={isPlaying ? 'Pause (Space)' : 'Resume (Space)'}
        />
        <span className="zk-num text-[10px] text-ink-2 px-1">{speed.toFixed(1)}×</span>
        {onToggleExpand && (
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            icon={<Maximize2 />}
            onClick={onToggleExpand}
            aria-label="Expand 3D Solar System"
            title="Expand 3D Solar System"
          />
        )}
      </div>
    );
  }

  return (
    <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 pointer-events-auto zk-overlay-panel p-1">
      <Button
        variant={isPlaying ? 'ghost' : 'accent'}
        size="xs"
        icon={isPlaying ? <Pause /> : <Play />}
        onClick={onTogglePlay}
        title={isPlaying ? 'Pause 3D Orbits (Space)' : 'Resume 3D Orbits (Space)'}
      >
        {isPlaying ? 'Pause' : 'Resume'}
      </Button>

      <div className="flex items-center gap-1.5 border-l border-line pl-2">
        <span className="zk-label">Speed</span>
        <input
          type="range"
          min="0.05"
          max="3.0"
          step="0.05"
          value={speed}
          onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
          className="w-16 sm:w-20 cursor-pointer"
          title={`Orbit speed multiplier: ${speed.toFixed(2)}×`}
        />
        <span className="zk-num text-[11px] text-accent w-9 text-right">
          {speed.toFixed(2)}×
        </span>

        <div className="flex items-center gap-0.5 ml-0.5">
          {[0.2, 1.0, 2.5].map((preset) => (
            <Button
              key={preset}
              variant="ghost"
              size="xs"
              aria-pressed={Math.abs(speed - preset) < 0.05}
              onClick={() => onSpeedChange(preset)}
              title={`Set speed to ${preset}×`}
            >
              {preset === 0.2 ? '0.2×' : preset === 1 ? '1×' : `${preset}×`}
            </Button>
          ))}
        </div>
      </div>

      {!isExpanded && onToggleExpand && (
        <Button
          variant="secondary"
          size="xs"
          icon={<Maximize2 />}
          onClick={onToggleExpand}
          title="Expand 3D Solar System"
        >
          Expand
        </Button>
      )}
    </div>
  );
};
