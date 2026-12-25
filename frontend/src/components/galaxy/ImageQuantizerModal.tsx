import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Upload,
  Layers,
  Check,
  RefreshCw,
  Eye,
} from 'lucide-react';
import {
  ImageQuantizeOptions,
  DEFAULT_QUANTIZE_OPTIONS,
  quantizeImageToGalaxy,
} from '../../core/rendering/imageQuantizerRenderer';
import { GalaxyGridData } from '../../core/data/galaxyData';
import { Button, Dialog, Slider } from '../ui';
import { generateSampleGalaxyImage } from './sampleGalaxyImage';

interface ImageQuantizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyQuantizedGalaxy: (data: GalaxyGridData, imageUrl: string) => void;
  currentRadiusKpc?: number;
}

export const ImageQuantizerModal: React.FC<ImageQuantizerModalProps> = ({
  isOpen,
  onClose,
  onApplyQuantizedGalaxy,
  currentRadiusKpc = 35,
}) => {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('Uploaded Galaxy');
  const [options, setOptions] = useState<ImageQuantizeOptions>(() => ({
    ...DEFAULT_QUANTIZE_OPTIONS,
    radiusKpc: currentRadiusKpc,
  }));
  const [showHexOverlay, setShowHexOverlay] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!imageSrc) {
      setImageSrc(generateSampleGalaxyImage());
      setImageName('Sample Grand Design Spiral (M51)');
    }
  }, [imageSrc]);

  const renderPreview = useCallback(() => {
    const canvas = canvasRef.current;
    const img = loadedImgRef.current;
    if (!canvas || !img) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#08090b';
    ctx.fillRect(0, 0, size, size);

    const aspect = img.naturalWidth / img.naturalHeight;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    let sx = 0;
    let sy = 0;

    if (aspect > 1) {
      sw = img.naturalHeight;
      sx = (img.naturalWidth - sw) / 2;
    } else {
      sh = img.naturalWidth;
      sy = (img.naturalHeight - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);

    if (showHexOverlay) {
      const columns = 50;
      const rows = 50;
      const pad = 12;
      const usableW = size - pad * 2;
      const usableH = size - pad * 2;
      const colSpacing = usableW / (columns + 0.5);
      const rowSpacing = usableH / rows;
      const hexRad = colSpacing * 0.52;

      ctx.strokeStyle = 'rgba(141, 183, 220, 0.35)';
      ctx.lineWidth = 0.8;

      for (let r = 1; r <= rows; r += 2) {
        for (let c = 1; c <= columns; c += 2) {
          const xOffset = r % 2 === 1 ? colSpacing * 0.5 : 0;
          const cx = pad + (c - 1) * colSpacing + xOffset + colSpacing * 0.5;
          const cy = pad + (r - 1) * rowSpacing + rowSpacing * 0.5;

          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 180) * (60 * i - 30);
            const hx = cx + hexRad * Math.cos(angle);
            const hy = cy + hexRad * Math.sin(angle);
            if (i === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    }
  }, [showHexOverlay]);

  useEffect(() => {
    if (!imageSrc) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImgRef.current = img;
      renderPreview();
    };
    img.src = imageSrc;
  }, [imageSrc, renderPreview]);

  useEffect(() => {
    renderPreview();
  }, [renderPreview, options]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageName(file.name.replace(/\.[^/.]+$/, ''));
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (dataUrl) setImageSrc(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setImageName(file.name.replace(/\.[^/.]+$/, ''));
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (dataUrl) setImageSrc(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleQuantize = () => {
    if (!loadedImgRef.current || !imageSrc) return;
    setIsProcessing(true);
    setTimeout(() => {
      try {
        const quantizedData = quantizeImageToGalaxy(loadedImgRef.current!, {
          ...options,
          name: imageName,
        });
        onApplyQuantizedGalaxy(quantizedData, imageSrc);
        onClose();
      } catch (err) {
        console.error('Quantization error:', err);
      } finally {
        setIsProcessing(false);
      }
    }, 50);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      width={760}
      title="Image to Galaxy Quantizer"
      description="Convert an astrophotograph into a 50×50 astrophysical sector grid."
      footer={
        <>
          <span className="text-[11px] font-mono text-ink-3 mr-auto hidden sm:inline">
            2,500 hexagons · 50×50 grid
          </span>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={<Check />}
            loading={isProcessing}
            onClick={handleQuantize}
          >
            {isProcessing ? 'Quantizing…' : 'Quantize into Sector Map'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col md:flex-row gap-5">
        {/* Left: Preview & Upload */}
        <div className="flex-1 flex flex-col items-center gap-3">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="w-full max-w-[320px] aspect-square rounded-md bg-surface-2 border border-line-strong relative overflow-hidden flex items-center justify-center"
          >
            <canvas ref={canvasRef} width={400} height={400} className="w-full h-full object-cover" />
            <Button
              variant="secondary"
              size="xs"
              icon={showHexOverlay ? <Eye /> : <Layers />}
              onClick={() => setShowHexOverlay((v) => !v)}
              className="absolute top-2 right-2"
              title="Toggle Hex Grid Overlay"
            >
              {showHexOverlay ? 'Grid ON' : 'Grid OFF'}
            </Button>
          </div>

          <div className="w-full max-w-[320px] flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<Upload />}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1"
            >
              Upload Image
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              icon={<RefreshCw />}
              aria-label="Generate sample spiral galaxy"
              title="Generate Sample Spiral Galaxy"
              onClick={() => {
                setImageSrc(generateSampleGalaxyImage());
                setImageName('Procedural Spiral Model');
              }}
            />
          </div>

          <div className="text-[11px] text-ink-3 font-mono text-center">
            Active: <span className="text-ink font-medium">{imageName}</span>
          </div>
        </div>

        {/* Right: Quantization Controls */}
        <div className="flex-1 flex flex-col gap-4">
          <section className="flex flex-col gap-3.5">
            <h3 className="zk-label">Pixel to Astrophysics Mapping</h3>

            <Slider
              label="Void Cutoff (Black Point)"
              min={0.01}
              max={0.35}
              step={0.01}
              unit="%"
              format={(v) => String(Math.round(v * 100))}
              hint="Pixels below threshold become sparse intergalactic void."
              value={options.blackPoint ?? 0.08}
              onChange={(v) => setOptions((prev) => ({ ...prev, blackPoint: v }))}
            />

            <Slider
              label="Density Scale Multiplier"
              min={0.5}
              max={2.5}
              step={0.05}
              unit="×"
              hint="Scales core and arm brightness into stellar density."
              value={options.densityScale ?? 1.15}
              onChange={(v) => setOptions((prev) => ({ ...prev, densityScale: v }))}
            />

            <Slider
              label="Contrast Curve"
              min={0.5}
              max={2.2}
              step={0.05}
              hint="Sharpens spiral arms and dark dust lane separation."
              value={options.contrast ?? 1.1}
              onChange={(v) => setOptions((prev) => ({ ...prev, contrast: v }))}
            />

            <Slider
              label="Physical Radius"
              min={15}
              max={50}
              step={1}
              unit="kpc"
              value={options.radiusKpc ?? 35}
              onChange={(v) => setOptions((prev) => ({ ...prev, radiusKpc: v }))}
            />

            <label className="flex items-center gap-2 pt-2 border-t border-line text-xs text-ink-2 cursor-pointer">
              <input
                type="checkbox"
                checked={options.invertBrightness ?? false}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, invertBrightness: e.target.checked }))
                }
                className="cursor-pointer"
              />
              <span>Invert brightness (negative plate)</span>
            </label>
          </section>

          <section className="pt-3 border-t border-line text-[11px] text-ink-2 space-y-1">
            <div className="zk-label">Spectral Synthesis</div>
            <div>· Blue regions map to young OB associations (0.5–2.5 Gyr).</div>
            <div>· Amber/red regions map to older Population II stars (6–12 Gyr).</div>
            <div>· Bright nuclei map to uniform-age galactic bulges.</div>
          </section>
        </div>
      </div>
    </Dialog>
  );
};
