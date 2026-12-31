/**
 * Presentational view-models for campaign saves, lobbies and checkpoints.
 * Mirrors Phase 1A of docs/GAMIFICATION_AND_PERSISTENCE_PLAN.md. Persistence,
 * promotion and import logic live in backend-go; these types only feed UI.
 */
import type { CodexRarity, PlanetEnvSummary } from '../progression/types';

export type CampaignStage = 'observatory' | 'space' | 'cell';

export type TurnMode = 'manual' | 'all_ready' | 'scheduled';

export type ScheduledTickHours = 1 | 6 | 24;

export type PromoteMode = 'keep_empire' | 'fresh_start';

export type CampaignMemberRole = 'owner' | 'officer' | 'player' | 'spectator';

export interface CampaignSaveSummary {
  id: string;
  name: string;
  campaignStage: CampaignStage;
  stardate: number;
  isMultiplayer: boolean;
  /** ISO timestamp. */
  lastPlayedAt: string;
  memberCount?: number;
  maxPlayers?: number;
  inviteCode?: string;
  role?: CampaignMemberRole;
  turnMode?: TurnMode;
}

export interface CampaignCheckpointSummary {
  id: string;
  label: string;
  stardate: number;
  /** ISO timestamp. */
  createdAt: string;
  createdByName?: string;
}

export interface PromoteLobbyInput {
  mode: PromoteMode;
  maxPlayers: number;
  fogOfWar: boolean;
  turnMode: TurnMode;
  /** Only meaningful when `turnMode === 'scheduled'`. */
  scheduledTickHours?: ScheduledTickHours;
}

/** A Codex planet eligible to seed a Cell Stage save. */
export interface DiscoveredPlanetSummary {
  id: string;
  name: string;
  systemName?: string;
  rarity: CodexRarity;
  isFirstDiscoverer?: boolean;
  env: PlanetEnvSummary;
}

export interface NewGameLaunchRequest {
  mode: CampaignStage;
  name: string;
  /** Space Stage only. */
  multiplayer: boolean;
  /** Cell Stage seeded from a discovered Codex planet. */
  planetId?: string;
}
