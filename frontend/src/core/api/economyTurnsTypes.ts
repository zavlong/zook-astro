/**
 * Phase 1C server-authoritative empire economy, stardate turn ticker,
 * and bilateral diplomacy intel treaty types matching backend-go:
 * - internal/modules/empires/economy_types.go
 * - internal/modules/empires/economy_routes.go
 * - internal/modules/empires/routes_social.go
 */

export type EconomyTurnTriggerKind = 'manual' | 'all_ready' | 'scheduled';

export interface ResourceBundle {
  energy: number;
  minerals: number;
  food: number;
  alloys: number;
  consumerGoods: number;
  research: number;
}

export interface ProspectingBonusSummary {
  featureCount: number;
  energyPct: number;
  mineralsPct: number;
  foodPct: number;
  alloysPct: number;
  consumerGoodsPct: number;
  researchPct: number;
  totalPct: number;
  sources?: string[];
}

export interface ApiColonyEconomyBreakdown {
  effectivePop: number;
  techMult: number;
  prodMult: number;
  habPenalty: number;
  efficiencyPct: number;
  efficiencyRating: 'Optimal' | 'High' | 'Moderate' | 'Low' | 'Critical' | string;
  efficiencyFactors: {
    habitabilityPct: number;
    resourcesPct: number;
    resourceLabel: string;
    populationPct: number;
    technologyPct: number;
  };
  production: ResourceBundle;
  upkeep: ResourceBundle;
  net: ResourceBundle;
  grossValue: number;
  upkeepValue: number;
  netValue: number;
}

export interface ApiSpawnedColony {
  id: string;
  role: string;
  habitability: number;
  populationBillions: number;
  population: number;
  populationFormatted: string;
  techLevel: number;
  biology: string;
  economy: ApiColonyEconomyBreakdown;
  prospectingBonus?: ProspectingBonusSummary;
}

export interface EmpireTreasury {
  empireId: string;
  galaxyId: string;
  energy: number;
  minerals: number;
  food: number;
  alloys: number;
  consumerGoods: number;
  research: number;
  techLevel: number;
  scoreTotal: number;
  lastTickStardate: number;
  updatedAt: string;
}

export interface EmpireEconomyResponse {
  empireId: string;
  galaxyId: string;
  stardate: number;
  treasury: EmpireTreasury;
  colonies: ApiSpawnedColony[];
  totalNet: ResourceBundle;
  totalProduction: ResourceBundle;
  totalUpkeep: ResourceBundle;
  totalGrossValue: number;
  totalUpkeepValue: number;
  totalNetValue: number;
  balanceLabel: 'Surplus' | 'Balanced' | 'Deficit' | string;
}

export interface EmpireScoreSnapshot {
  empireId: string;
  empireName: string;
  ownerUserId?: string;
  systemCount: number;
  colonyCount: number;
  populationBillions: number;
  netValue: number;
  techLevel: number;
  scoreTotal: number;
}

export interface TurnHistoryEntry {
  id: string;
  galaxyId: string;
  stardate: number;
  advancedByUserId?: string;
  triggerKind: EconomyTurnTriggerKind;
  scores: EmpireScoreSnapshot[];
  createdAt: string;
}

export interface TurnReadyResponse {
  galaxyId: string;
  ready: boolean;
  readyCount: number;
  totalPlayers: number;
  autoAdvanced: boolean;
  stardate: number;
  turnHistory?: TurnHistoryEntry;
}

export interface TurnAdvanceResponse {
  galaxyId: string;
  stardate: number;
  triggerKind: EconomyTurnTriggerKind;
  treasuries: EmpireTreasury[];
  scores: EmpireScoreSnapshot[];
  historyEntry: TurnHistoryEntry;
}

export interface TurnHistoryResponse {
  galaxyId: string;
  currentStardate: number;
  history: TurnHistoryEntry[];
}

export interface UpdateDiplomacyIntelInput {
  fromEmpireId: string;
  toEmpireId: string;
  shareStarCharts?: boolean;
  shareSensors?: boolean;
}
