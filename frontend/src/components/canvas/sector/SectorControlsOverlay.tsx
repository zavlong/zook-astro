import React from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { Button, Badge } from '../../ui';

interface SectorControlsOverlayProps {
  radiusLy: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCamera: () => void;
}

export const SectorControlsOverlay: React.FC<SectorControlsOverlayProps> = ({
  radiusLy,
  onZoomIn,
  onZoomOut,
  onResetCamera,
}) => {
  return (
    <div className="absolute bottom-10 left-[var(--zk-hud-inset)] z-20 flex items-center gap-1.5 pointer-events-auto">
      <Badge tone="ok" dot className="zk-overlay-panel zk-num">
        Radius {radiusLy} ly
      </Badge>
      <div className="zk-overlay-panel p-0.5 flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="xs"
          iconOnly
          icon={<ZoomIn />}
          onClick={onZoomIn}
          aria-label="Zoom In"
          title="Zoom In"
        />
        <Button
          variant="ghost"
          size="xs"
          iconOnly
          icon={<ZoomOut />}
          onClick={onZoomOut}
          aria-label="Zoom Out"
          title="Zoom Out"
        />
        <Button
          variant="ghost"
          size="xs"
          icon={<RotateCcw />}
          onClick={onResetCamera}
          title="Reset 3D Camera"
        >
          Reset
        </Button>
      </div>
    </div>
  );
};
