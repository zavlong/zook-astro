import type { PlatformRole } from '../../core/api/authApi';

export type CapabilityStatus = 'GA' | 'BETA' | 'DISABLED';
export type AccountStatus = 'active' | 'suspended';

export interface OverviewKPIs {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  compedUsers: number;
  totalLobbies: number;
  activeMultiplayerLobbies: number;
  subscriptionsByTier: Record<string, number>;
  totalTickets: number;
  openTickets: number;
  urgentTickets: number;
  ticketsByStatus: Record<string, number>;
  activePromos: number;
  totalPromoRedemptions: number;
  totalAiCalls: number;
  totalAiTokens: number;
  totalAiSpendUsd: number;
  capabilitiesByStatus: Record<string, number>;
  generatedAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole | string;
  accountStatus: AccountStatus;
  planTier: string;
  planOverride?: string;
  isComp: boolean;
  compNote?: string;
  isQa?: boolean;
  emailVerified: boolean;
  mfaEnabled: boolean;
  lobbyCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserPatch {
  accountStatus?: AccountStatus;
  isComp?: boolean;
  compNote?: string;
  planOverride?: string;
}

export interface CompUserInput {
  email: string;
  displayName: string;
  planOverride: string;
  compNote: string;
  password?: string;
}

export interface LobbySummary {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  ownerEmail: string;
  planTier: string;
  memberCount: number;
  maxPlayers: number;
  isMultiplayer: boolean;
  budgetCapUsd: number;
  spentUsd: number;
  quotaUnits: number;
  createdAt: string;
  updatedAt: string;
}

export interface LobbyBudgetBoostInput {
  addUnits: number;
  addBudgetUsd: number;
  reason: string;
}

export interface PromoCode {
  code: string;
  label: string;
  planTier: string;
  discountPercent: number;
  bonusCredits: number;
  maxUses: number;
  usesCount: number;
  active: boolean;
  expiresAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PromoInput {
  code: string;
  label: string;
  planTier: string;
  discountPercent: number;
  bonusCredits: number;
  maxUses: number;
  active?: boolean;
}

export interface PromoPatch {
  label?: string;
  planTier?: string;
  discountPercent?: number;
  bonusCredits?: number;
  maxUses?: number;
  active?: boolean;
}

export interface CannedMacro {
  id: string;
  title: string;
  category: string;
  body: string;
}

export interface TicketRecord {
  id: string;
  ticketNumber: string;
  orgId?: string;
  userId: string;
  userEmail: string;
  userName: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  context?: Record<string, unknown>;
  assignedTo: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export interface TicketMessageRecord {
  id: string;
  ticketId: string;
  authorId: string;
  authorEmail: string;
  authorName: string;
  authorRole: string;
  isInternalNote: boolean;
  body: string;
  createdAt: string;
}

export interface TicketKanbanCounts {
  open: number;
  inProgress: number;
  waitingOnUser: number;
  resolved: number;
  closed: number;
  total: number;
}

export interface TicketListResponse {
  tickets: TicketRecord[];
  counts: TicketKanbanCounts;
  macros: CannedMacro[];
}

export interface TicketPatch {
  status?: string;
  priority?: string;
  assignedTo?: string;
}

export interface AISpendByModel {
  model: string;
  provider?: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  sharePct: number;
}

export interface AISpendByOperation {
  operation: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface AISpendDailyPoint {
  date: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface AISpendSubjectRow {
  subjectId: string;
  calls: number;
  totalTokens: number;
  spentUsd: number;
  budgetCapUsd: number;
  usedPct: number;
  budgetState: string;
}

export interface AISpendReport {
  days: number;
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  byModel: AISpendByModel[];
  byOperation: AISpendByOperation[];
  dailySeries: AISpendDailyPoint[];
  topSubjects: AISpendSubjectRow[];
  generatedAt: string;
}

export interface CatalogPlan {
  id: string;
  name: string;
  tagline: string;
  badge?: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  stripePriceId?: string;
  annualStripeId?: string;
  monthlyCredits: number;
  monthlyBudgetUsd: number;
  maxGalaxies: number;
  maxLobbyPlayers: number;
  recurring: boolean;
  metered: boolean;
  features: string[];
  sortOrder: number;
  isSystem: boolean;
  active: boolean;
  archived: boolean;
  updatedBy?: string;
  updatedAt: string;
}

export interface RouteStat {
  method: string;
  route: string;
  count: number;
  errors: number;
  errorRatePct: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface GoRuntimeStats {
  goVersion: string;
  numCpu: number;
  goroutines: number;
  uptimeSec: number;
  heapAllocMb: number;
  heapInuseMb: number;
  heapSysMb: number;
  stackInUseMb: number;
  liveObjectsMb: number;
  numGc: number;
  lastGcPauseMs: number;
}

export interface PGTableDiagnostic {
  tableName: string;
  totalSizeMb: number;
  liveRows: number;
  deadRows: number;
  seqScan: number;
  idxScan: number;
}

export interface PGSlowQuery {
  pid: number;
  state: string;
  durationMs: number;
  queryPreview: string;
}

export interface SystemHealthReport {
  window: string;
  environment: string;
  http: {
    window: string;
    appEnv: string;
    totalRequests: number;
    totalErrors: number;
    errors4xx: number;
    errors5xx: number;
    errorRatePct: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    maxLatencyMs: number;
    topRoutes: RouteStat[];
  };
  runtime: GoRuntimeStats;
  database: {
    connected: boolean;
    engine: string;
    serverVersion?: string;
    databaseName?: string;
    databaseSizeMb?: number;
    uptimeSec?: number;
    maxConnections?: number;
    activeConns?: number;
    idleConns?: number;
    waitingConns?: number;
    cacheHitRatioPct?: number;
    commits?: number;
    rollbacks?: number;
    deadlocks?: number;
    pool?: {
      acquiredConns: number;
      idleConns: number;
      totalConns: number;
      maxConns: number;
      emptyAcquireCount: number;
      acquireWaitMs: number;
    };
    topTables: PGTableDiagnostic[];
    slowQueries: PGSlowQuery[];
    error?: string;
  };
  generatedAt: string;
}

export interface SecretView {
  key: string;
  provider: string;
  label: string;
  description: string;
  isSecret: boolean;
  configured: boolean;
  source: 'database' | 'env' | 'none';
  maskedHint: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface SecretProbeResult {
  provider: string;
  key: string;
  configured: boolean;
  ok: boolean;
  mode: 'live' | 'sandbox' | 'unconfigured' | 'error';
  latencyMs: number;
  message: string;
  checkedAt: string;
}

export interface CapabilityFlag {
  id: string;
  name: string;
  category: string;
  description: string;
  status: CapabilityStatus;
  requiredTier: string;
  sortOrder: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface TeamAdmin {
  id: string;
  userId?: string;
  email: string;
  displayName: string;
  role: PlatformRole | string;
  status: AccountStatus;
  isFounder: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamAdminInput {
  userId?: string;
  email: string;
  displayName: string;
  role: string;
  notes?: string;
}

export interface TeamAdminPatch {
  displayName?: string;
  role?: string;
  status?: AccountStatus;
  notes?: string;
}

export interface RBACRoleSummary {
  role: string;
  label: string;
  permissions: string[];
}

export interface AuditEntry {
  id?: string;
  actorId: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface ThemeDefaults {
  appearance: 'deep_space' | 'cosmic_slate' | 'obsidian_void' | 'solar_alabaster' | 'high_contrast_ink';
  visionMode: 'default' | 'okabe_ito' | 'deuteranopia' | 'tritanopia' | 'high_contrast';
  uiScale: number;
  reducedMotion: boolean;
  highContrastLabels: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface QACleanupResult {
  ok: boolean;
  deletedUsers: number;
  deletedLobbies: number;
  deletedTickets: number;
  message: string;
  cleanedAt: string;
}
