import { apiClient } from './client';
import type {
  AISpendReport,
  AdminUser,
  AuditEntry,
  CapabilityFlag,
  CapabilityStatus,
  CatalogPlan,
  CompUserInput,
  LobbyBudgetBoostInput,
  LobbySummary,
  OverviewKPIs,
  PromoCode,
  PromoInput,
  PromoPatch,
  QACleanupResult,
  RBACRoleSummary,
  SecretProbeResult,
  SecretView,
  SystemHealthReport,
  TeamAdmin,
  TeamAdminInput,
  TeamAdminPatch,
  ThemeDefaults,
  TicketListResponse,
  TicketMessageRecord,
  TicketPatch,
  TicketRecord,
  UserPatch,
} from '../../components/admin/adminTypes';

export type * from '../../components/admin/adminTypes';

export const adminApi = {
  getOverview: async (): Promise<OverviewKPIs> =>
    (await apiClient.get<{ overview: OverviewKPIs }>('/admin/overview')).overview,
  listUsers: async (q?: string): Promise<AdminUser[]> =>
    (await apiClient.get<{ users: AdminUser[] }>('/admin/users', { query: { q } })).users ?? [],
  updateUser: async (id: string, patch: UserPatch): Promise<AdminUser> =>
    (await apiClient.patch<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(id)}`, patch)).user,
  createCompUser: async (input: CompUserInput): Promise<AdminUser> =>
    (await apiClient.post<{ user: AdminUser }>('/admin/users/comp', input)).user,
  deleteUser: (id: string): Promise<{ ok: boolean; id: string }> =>
    apiClient.delete<{ ok: boolean; id: string }>(`/admin/users/${encodeURIComponent(id)}`),
  runQACleanup: (): Promise<QACleanupResult> => apiClient.post<QACleanupResult>('/admin/qa-cleanup', {}),
  listLobbies: async (q?: string): Promise<LobbySummary[]> =>
    (await apiClient.get<{ lobbies: LobbySummary[] }>('/admin/lobbies', { query: { q } })).lobbies ?? [],
  listOrgs: async (q?: string): Promise<LobbySummary[]> =>
    (await apiClient.get<{ lobbies: LobbySummary[] }>('/admin/orgs', { query: { q } })).lobbies ?? [],
  boostLobbyBudget: async (id: string, input: LobbyBudgetBoostInput): Promise<LobbySummary> =>
    (await apiClient.post<{ lobby: LobbySummary }>(`/admin/lobbies/${encodeURIComponent(id)}/budget`, input)).lobby,
  listPromos: async (): Promise<PromoCode[]> =>
    (await apiClient.get<{ promos: PromoCode[] }>('/admin/promos')).promos ?? [],
  createPromo: async (input: PromoInput): Promise<PromoCode> =>
    (await apiClient.post<{ promo: PromoCode }>('/admin/promos', input)).promo,
  updatePromo: async (code: string, patch: PromoPatch): Promise<PromoCode> =>
    (await apiClient.patch<{ promo: PromoCode }>(`/admin/promos/${encodeURIComponent(code)}`, patch)).promo,
  deletePromo: (code: string): Promise<{ ok: boolean; code: string }> =>
    apiClient.delete<{ ok: boolean; code: string }>(`/admin/promos/${encodeURIComponent(code)}`),
  listTickets: (filter?: { status?: string; priority?: string; category?: string; q?: string }): Promise<TicketListResponse> =>
    apiClient.get<TicketListResponse>('/admin/tickets', { query: filter }),
  getTicket: (id: string): Promise<{ ticket: TicketRecord; messages: TicketMessageRecord[] }> =>
    apiClient.get<{ ticket: TicketRecord; messages: TicketMessageRecord[] }>(`/admin/tickets/${encodeURIComponent(id)}`),
  updateTicket: async (id: string, patch: TicketPatch): Promise<TicketRecord> =>
    (await apiClient.patch<{ ticket: TicketRecord }>(`/admin/tickets/${encodeURIComponent(id)}`, patch)).ticket,
  replyTicket: (id: string, payload: { body: string; macroId?: string; isInternalNote: boolean }): Promise<{ message: TicketMessageRecord; ticket: TicketRecord }> =>
    apiClient.post<{ message: TicketMessageRecord; ticket: TicketRecord }>(`/admin/tickets/${encodeURIComponent(id)}/messages`, payload),
  getAITelemetry: (days = 30): Promise<AISpendReport> =>
    apiClient.get<AISpendReport>('/admin/ai-telemetry', { query: { days } }),
  listPlans: async (): Promise<CatalogPlan[]> =>
    (await apiClient.get<{ plans: CatalogPlan[] }>('/admin/billing/catalog')).plans ?? [],
  createPlan: async (plan: Partial<CatalogPlan>): Promise<CatalogPlan> =>
    (await apiClient.post<{ plan: CatalogPlan }>('/admin/billing/plans', plan)).plan,
  updatePlan: async (id: string, plan: Partial<CatalogPlan>): Promise<CatalogPlan> =>
    (await apiClient.put<{ plan: CatalogPlan }>(`/admin/billing/plans/${encodeURIComponent(id)}`, plan)).plan,
  archivePlan: (id: string): Promise<{ ok: boolean; id: string; archived: boolean }> =>
    apiClient.delete<{ ok: boolean; id: string; archived: boolean }>(`/admin/billing/plans/${encodeURIComponent(id)}`),
  getSystemHealth: (window: '1h' | '24h' | '7d' = '1h'): Promise<SystemHealthReport> =>
    apiClient.get<SystemHealthReport>('/admin/system-health', { query: { window } }),
  listVaultSecrets: async (): Promise<SecretView[]> =>
    (await apiClient.get<{ keys: SecretView[] }>('/admin/integrations')).keys ?? [],
  setVaultSecret: (key: string, value: string): Promise<SecretView> =>
    apiClient.put<SecretView>(`/admin/integrations/${encodeURIComponent(key)}`, { value }),
  deleteVaultSecret: (key: string): Promise<SecretView> =>
    apiClient.delete<SecretView>(`/admin/integrations/${encodeURIComponent(key)}`),
  probeVaultIntegration: (key: string): Promise<SecretProbeResult> =>
    apiClient.post<SecretProbeResult>(`/admin/integrations/${encodeURIComponent(key)}/probe`, {}),
  listCapabilities: async (): Promise<CapabilityFlag[]> =>
    (await apiClient.get<{ capabilities: CapabilityFlag[] }>('/admin/capabilities')).capabilities ?? [],
  updateCapabilityStatus: (id: string, status: CapabilityStatus): Promise<CapabilityFlag> =>
    apiClient.post<CapabilityFlag>(`/admin/capabilities/${encodeURIComponent(id)}/status`, { status }),
  listTeam: (): Promise<{ team: TeamAdmin[]; roleMatrix: RBACRoleSummary[] }> =>
    apiClient.get<{ team: TeamAdmin[]; roleMatrix: RBACRoleSummary[] }>('/admin/team'),
  createTeamMember: async (input: TeamAdminInput): Promise<TeamAdmin> =>
    (await apiClient.post<{ member: TeamAdmin }>('/admin/team', input)).member,
  updateTeamMember: async (id: string, patch: TeamAdminPatch): Promise<TeamAdmin> =>
    (await apiClient.patch<{ member: TeamAdmin }>(`/admin/team/${encodeURIComponent(id)}`, patch)).member,
  deleteTeamMember: (id: string): Promise<{ ok: boolean; id: string }> =>
    apiClient.delete<{ ok: boolean; id: string }>(`/admin/team/${encodeURIComponent(id)}`),
  listAuditLogs: async (filter?: { action?: string; limit?: number }): Promise<AuditEntry[]> =>
    (await apiClient.get<{ auditLogs: AuditEntry[] }>('/admin/audit-logs', { query: filter })).auditLogs ?? [],
  getThemeDefaults: (): Promise<ThemeDefaults> => apiClient.get<ThemeDefaults>('/admin/theme-defaults'),
  saveThemeDefaults: (td: ThemeDefaults): Promise<ThemeDefaults> => apiClient.put<ThemeDefaults>('/admin/theme-defaults', td),
};
