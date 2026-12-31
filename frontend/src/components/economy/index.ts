/**
 * Economy HUD scaffolds (Wave 1) — treasury bar and stardate turn control.
 * Presentational only: production/upkeep/net and turn advancement are server-authoritative.
 */
export { EmpireTreasuryBar, RESOURCE_META, RESOURCE_ORDER } from './EmpireTreasuryBar';
export type { EmpireTreasuryBarProps, HudPopoverPlacement } from './EmpireTreasuryBar';
export { StardateTurnControl } from './StardateTurnControl';
export type { StardateTurnControlProps } from './StardateTurnControl';
export type { ResourceKey, ResourceLedger, TreasurySnapshot, TurnTriggerKind, TurnHistoryPoint } from './types';
