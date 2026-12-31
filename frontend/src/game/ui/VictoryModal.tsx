import { Trophy } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { formatSimDate } from '../sim/tickEngine';
import type { GameState } from '../sim/types';

export interface VictoryModalProps {
  state: GameState;
  dismissed: boolean;
  onContinue: () => void;
  onNewCampaign: (seed?: number) => void;
}

const PATH_TITLE = {
  unification_ally: 'Planetary Unification — Alliance Path',
  unification_buy: 'Planetary Unification — Strategic Buyout',
  unification_conquer: 'Planetary Unification — Orbital Hegemony',
  ftl_vessel: 'First FTL Vessel Completed',
} as const;

export function VictoryModal({
  state,
  dismissed,
  onContinue,
  onNewCampaign,
}: VictoryModalProps) {
  const { victory } = state;
  const open = victory.achieved && !dismissed;
  const winner = state.factions.find((f) => f.id === victory.winnerFactionId);
  const player = state.factions.find((f) => f.isPlayer)!;
  const colonies = state.bodies.filter(
    (b) =>
      b.voronoiCells.some((c) => c.ownerFactionId === player.id) ||
      b.aerostatSlots.some((s) => s.ownerFactionId === player.id) ||
      b.orbitalZone.slots.some((s) => s.ownerFactionId === player.id)
  ).length;

  return (
    <Dialog
      open={open}
      onClose={onContinue}
      title={
        <span className="flex items-center gap-2 text-accent">
          <Trophy className="size-5" />
          <span>{victory.path ? PATH_TITLE[victory.path] : 'Victory'}</span>
        </span>
      }
      description={
        winner
          ? `${winner.name} achieved strategic victory in ${formatSimDate(state.startYear, victory.month ?? state.month)}.`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onContinue}>
            Continue Playing
          </Button>
          <Button variant="primary" onClick={() => onNewCampaign(Date.now() % 100000)}>
            New Campaign
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-sm border border-line bg-fill-1 p-2.5">
          <div className="zk-label">Elapsed Time</div>
          <div className="zk-num text-[16px] text-ink mt-0.5">
            {(state.month / 12).toFixed(1)} yrs
          </div>
        </div>
        <div className="rounded-sm border border-line bg-fill-1 p-2.5">
          <div className="zk-label">Bodies Occupied</div>
          <div className="zk-num text-[16px] text-signal mt-0.5">{colonies}</div>
        </div>
        <div className="rounded-sm border border-line bg-fill-1 p-2.5">
          <div className="zk-label">Techs Unlocked</div>
          <div className="zk-num text-[16px] text-ok mt-0.5">{player.unlockedTechs.length}</div>
        </div>
        <div className="rounded-sm border border-line bg-fill-1 p-2.5">
          <div className="zk-label">Active Ships</div>
          <div className="zk-num text-[16px] text-accent mt-0.5">
            {state.fleets.filter((f) => f.factionId === player.id).length}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
