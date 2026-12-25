import React from 'react';
import { Button, Dialog } from '../ui';

interface CellGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const CellGuideModal: React.FC<CellGuideModalProps> = ({ open, onClose }) => {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Cell Designer — Field Manual"
      description="Controls, solvent chemistry, organelle placement, and mitosis rules."
      width={520}
      footer={
        <Button variant="primary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-3 text-[13px] leading-relaxed text-ink-2">
        <p>
          <strong className="text-ink font-medium">Controls (Semi-3D):</strong> Move horizontally with{' '}
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">WASD</kbd> /{' '}
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">Arrows</kbd> or{' '}
          click &amp; hold. Ascend or dive with{' '}
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">R</kbd>/
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">F</kbd> or{' '}
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">Space</kbd>/
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">Shift</kbd>. Press{' '}
          <kbd className="px-1.5 py-0.5 bg-surface-3 rounded-xs border border-line text-[11px] font-mono">E</kbd> for a
          flagellar dash. Scroll to zoom.
        </p>
        <p>
          <strong className="text-ink font-medium">Water vs. Ammonia Biochemistry:</strong> Switch between a temperate{' '}
          <em>Water (H₂O)</em> ocean and a cryogenic <em>Ammonia (NH₃–H₂O)</em> ocean. Match membrane chemistry and
          cytoskeletal polymers to local temperature and salinity to preserve fluidity and osmotic stability.
        </p>
        <p>
          <strong className="text-ink font-medium">Forage, Engulf &amp; Evolve:</strong> Absorb nutrients and vent plumes
          for ATP and Biomass. Engulf smaller or weakened microbes for Evolution Points (EP), then place or upgrade
          organelles in the Structure drawer.
        </p>
        <p>
          <strong className="text-ink font-medium">Mitosis:</strong> Once biomass reaches threshold, divide to apply
          staged mutations, advance a generation, and spawn an autonomous clone.
        </p>
      </div>
    </Dialog>
  );
};
