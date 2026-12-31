/**
 * Presentational view-models for the empire economy HUD. Every number here is
 * computed authoritatively by backend-go (`internal/engines/economy`, Phase 1C);
 * the UI never derives production/upkeep/net itself.
 */

export type ResourceKey = 'energy' | 'minerals' | 'food' | 'alloys' | 'consumerGoods' | 'research';

export interface ResourceLedger {
  stockpile: number;
  /** Gross production per stardate year. */
  production: number;
  /** Upkeep per stardate year (positive number). */
  upkeep: number;
  /** Server-computed net per year (production − upkeep + modifiers). */
  net: number;
}

export type TreasurySnapshot = Record<ResourceKey, ResourceLedger>;

export type TurnTriggerKind = 'manual' | 'all_ready' | 'scheduled';

export interface TurnHistoryPoint {
  stardate: number;
  score: number;
  triggerKind?: TurnTriggerKind;
  /** Optional leaderboard placement at that tick. */
  rank?: number;
}
