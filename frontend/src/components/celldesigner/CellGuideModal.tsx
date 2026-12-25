import React, { useEffect, useRef } from 'react';
import { X, HelpCircle } from 'lucide-react';

interface CellGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const CellGuideModal: React.FC<CellGuideModalProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback for browsers lacking closedby="any"
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="cell-guide-title"
      className="m-auto max-w-xl w-[92vw] rounded-2xl bg-slate-950/95 border border-slate-700/80 text-slate-200 p-6 shadow-2xl backdrop:bg-slate-950/75 backdrop:backdrop-blur-sm"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-cyan-400" />
          <h1 id="cell-guide-title" className="font-mono text-sm font-bold uppercase tracking-wider text-white">
            Cell Designer — Field Manual
          </h1>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
          aria-label="Close manual"
          autoFocus
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-3 text-xs leading-relaxed text-slate-300">
        <p>
          <strong className="text-cyan-300 font-mono">Controls (Semi-3D):</strong> Move horizontally with{' '}
          <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">WASD</kbd> /{' '}
          <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">Arrows</kbd> or{' '}
          <strong>click &amp; hold</strong>. Ascend &amp; dive in depth with{' '}
          <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">R</kbd>/<kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">F</kbd>,{' '}
          <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">Space</kbd>/<kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">Shift</kbd>, or{' '}
          <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">PgUp</kbd>/<kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">PgDn</kbd>. Press{' '}
          <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">E</kbd> for a
          flagellar burst dash. Scroll to zoom.
        </p>

        <p>
          <strong className="text-purple-300 font-mono">Water vs. Ammonia Biochemistry:</strong>{' '}
          Switch between a temperate <strong>Water (H₂O)</strong> ocean and a cryogenic{' '}
          <strong>Ammonia (NH₃–H₂O)</strong> ocean. Match your <em>Membrane Chemistry</em> and{' '}
          <em>Cytoskeletal Polymer</em> to the ambient temperature and salinity to keep{' '}
          <strong>Membrane Fluidity</strong> and <strong>Osmotic Stability</strong> high.
        </p>

        <p>
          <strong className="text-emerald-300 font-mono">Forage, Engulf &amp; Evolve:</strong>{' '}
          Absorb drifting organic particles, minerals, and vent plumes for <strong>ATP</strong> and{' '}
          <strong>Biomass</strong>. Engulf smaller or weakened microbes to earn{' '}
          <strong>Evolution Points (EP)</strong>, then spend EP in the right panel to evolve new
          internal organelles—each rendered live inside your cell!
        </p>

        <p>
          <strong className="text-amber-300 font-mono">Mitosis:</strong> Once your Biomass bar fills,
          click <strong>Divide &amp; Evolve (Mitosis)</strong> to advance a generation, grow larger,
          and claim bonus EP.
        </p>
      </div>
    </dialog>
  );
};
