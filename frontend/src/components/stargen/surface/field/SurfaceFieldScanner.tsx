import { Crown, Radar, Sparkles } from 'lucide-react';
import type { FirstDiscoveryCredit, ScanResponse } from '../../../../core/api/progressionApi';
import { Badge, Button } from '../../../ui';
import type { DetectedFeaturePreview } from './fieldHelpers';

export interface SurfaceFieldScannerProps {
  canPersist: boolean;
  isScanning: boolean;
  detectedFeature: DetectedFeaturePreview | null;
  lastScanResult: ScanResponse | null;
  planetFirstDiscovery: FirstDiscoveryCredit | null;
  currentUserId: string | null;
  onScan: () => void;
  onRequireCloud?: () => void;
}

/**
 * Compact .zk-overlay-panel HUD action/reticle allowing one-click Field Scan
 * of the current planetary site or detected geological/ecological feature.
 */
export function SurfaceFieldScanner({
  canPersist,
  isScanning,
  detectedFeature,
  lastScanResult,
  planetFirstDiscovery,
  currentUserId,
  onScan,
  onRequireCloud,
}: SurfaceFieldScannerProps) {
  const isFirstBySelf = Boolean(
    lastScanResult?.isFirstDiscoverer ||
      (planetFirstDiscovery && currentUserId && planetFirstDiscovery.userId === currentUserId)
  );

  return (
    <div className="zk-overlay-panel zk-corner-ticks p-2 flex flex-col gap-1.5 min-w-[216px] max-w-[272px] pointer-events-auto">
      <div className="flex items-center justify-between gap-2">
        <span className="zk-label flex items-center gap-1.5 text-signal">
          <Radar aria-hidden className="size-3" />
          Field Scanner
        </span>
        {isFirstBySelf && (
          <Badge tone="accent" variant="soft">
            <Crown aria-hidden className="size-2.5" />
            1st
          </Badge>
        )}
      </div>

      {detectedFeature ? (
        <div className="flex items-center justify-between gap-2 rounded-sm border border-signal/30 bg-fill-1 px-2 py-1 text-[11px]">
          <span className="truncate font-medium text-ink">{detectedFeature.label}</span>
          <span className="zk-num shrink-0 text-[10px] text-accent">
            +{detectedFeature.bonusPct}% {detectedFeature.bonusTarget}
          </span>
        </div>
      ) : (
        <p className="text-[10.5px] text-ink-3 truncate">
          No anomaly underfoot · scans world survey
        </p>
      )}

      {lastScanResult && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-2">
          <span className="inline-flex items-center gap-1 text-accent zk-num">
            <Sparkles aria-hidden className="size-3" />+{lastScanResult.xpAwarded} XP
          </span>
          <span className="truncate text-ink-3">
            {lastScanResult.profile.rankTitle}
          </span>
        </div>
      )}

      {canPersist ? (
        <Button
          variant="primary"
          size="xs"
          icon={<Radar />}
          loading={isScanning}
          onClick={onScan}
          className="w-full justify-center"
        >
          {detectedFeature ? `Prospect ${detectedFeature.featureType.replace('_', ' ')}` : 'Field Scan Site'}
        </Button>
      ) : (
        <Button
          variant="secondary"
          size="xs"
          icon={<Radar />}
          onClick={onRequireCloud}
          className="w-full justify-center"
        >
          Save to Cloud to Scan
        </Button>
      )}
    </div>
  );
}
