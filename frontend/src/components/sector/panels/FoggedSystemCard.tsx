import { EyeOff, Handshake, Radar } from 'lucide-react';
import { Badge, Button } from '../../ui';

export interface FoggedSystemCardProps {
  coord: string;
  systemName?: string;
  /** Optional action to launch a survey probe scan for this hex. */
  onSendSurveyProbe?: () => void;
  isScanning?: boolean;
  /** Optional action to jump to diplomacy / Star Chart Trade. */
  onOpenDiplomacy?: () => void;
}

/**
 * Competitive fog-of-war card shown in SectorSystemInspector when a star system
 * is outside the caller's scouted space and sensor-sharing treaties.
 */
export function FoggedSystemCard({
  coord,
  systemName,
  onSendSurveyProbe,
  isScanning = false,
  onOpenDiplomacy,
}: FoggedSystemCardProps) {
  return (
    <section
      aria-label="Unscouted system"
      className="zk-corner-ticks rounded-md border border-rim bg-fill-1 p-3.5 flex flex-col gap-3"
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="size-9 shrink-0 grid place-items-center rounded-sm border border-line bg-fill-2 text-signal"
        >
          <EyeOff className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h4 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-ink truncate">
              Unscouted System
            </h4>
            <Badge tone="neutral" variant="outline">
              Fogged
            </Badge>
          </div>
          <p className="zk-num mt-0.5 text-[10.5px] text-ink-3">
            Hex {coord}
            {systemName ? ` · ${systemName}` : ''}
          </p>
        </div>
      </div>

      <p className="text-[12px] leading-relaxed text-ink-2">
        Unscouted System — Send a survey probe or negotiate Star Chart Trade to reveal star
        classification, habitable planets, and empire claims.
      </p>

      {(onSendSurveyProbe || onOpenDiplomacy) && (
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-line">
          {onSendSurveyProbe && (
            <Button
              variant="primary"
              size="xs"
              icon={<Radar />}
              loading={isScanning}
              onClick={onSendSurveyProbe}
            >
              Send Survey Probe
            </Button>
          )}
          {onOpenDiplomacy && (
            <Button
              variant="secondary"
              size="xs"
              icon={<Handshake />}
              onClick={onOpenDiplomacy}
            >
              Star Chart Trade
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
