import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Building2,
  CreditCard,
  Gauge,
  Globe2,
  KeyRound,
  LifeBuoy,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type { PlatformRole } from '../../core/api';

export type AdminRoomId =
  | 'overview'
  | 'users'
  | 'orgs'
  | 'lobbies'
  | 'tickets'
  | 'billing'
  | 'ai-telemetry'
  | 'system-health'
  | 'integrations'
  | 'audit-logs'
  | 'platform';

export interface AdminRoom {
  id: AdminRoomId;
  label: string;
  group: 'Operations' | 'People' | 'Universe' | 'Business' | 'Platform';
  icon: LucideIcon;
  summary: string;
  /** Go backend endpoints this room is built on. */
  endpoints: string[];
  /** Roles allowed to open the room (super_admin always allowed). */
  roles: PlatformRole[];
}

const ALL_STAFF: PlatformRole[] = ['super_admin', 'ops_support', 'finance_analytics', 'support_readonly'];

/** The 11 Admin HQ control rooms, in sidebar order. */
export const ADMIN_ROOMS: AdminRoom[] = [
  {
    id: 'overview',
    label: 'Overview',
    group: 'Operations',
    icon: Gauge,
    summary: 'Platform pulse: active explorers, live lobbies, open tickets, AI spend and capability budget.',
    endpoints: ['GET /api/admin/overview'],
    roles: ALL_STAFF,
  },
  {
    id: 'system-health',
    label: 'System Health',
    group: 'Operations',
    icon: Activity,
    summary: 'HTTP latency windows, Go 1.24 runtime and PostgreSQL 16 pool/cache/table diagnostics.',
    endpoints: ['GET /api/admin/system-health'],
    roles: ['super_admin', 'ops_support'],
  },
  {
    id: 'audit-logs',
    label: 'Security & Audit Logs',
    group: 'Operations',
    icon: ScrollText,
    summary: 'Security posture and immutable record of privileged admin_audit_logs actions.',
    endpoints: ['GET /api/admin/audit-logs'],
    roles: ['super_admin', 'ops_support'],
  },
  {
    id: 'users',
    label: 'Users & Team RBAC',
    group: 'People',
    icon: Users,
    summary: 'Search explorers, grant VIP comps, manage SysAdmin 4-tier RBAC roster and run QA cleanup.',
    endpoints: ['GET /api/admin/users', 'POST /api/admin/users/comp', 'GET /api/admin/team', 'POST /api/admin/qa-cleanup'],
    roles: ['super_admin', 'ops_support', 'support_readonly'],
  },
  {
    id: 'orgs',
    label: 'Organizations',
    group: 'People',
    icon: Building2,
    summary: 'Schools, clubs and studios: seat counts, plan tiers and quota/budget boosts.',
    endpoints: ['GET /api/admin/orgs', 'POST /api/admin/lobbies/{id}/budget'],
    roles: ALL_STAFF,
  },
  {
    id: 'tickets',
    label: 'Support Tickets',
    group: 'People',
    icon: LifeBuoy,
    summary: '5-column Kanban triage queue with internal staff notes, canned macros and scene context.',
    endpoints: ['GET /api/admin/tickets', 'PATCH /api/admin/tickets/{id}', 'POST /api/admin/tickets/{id}/messages'],
    roles: ['super_admin', 'ops_support', 'support_readonly'],
  },
  {
    id: 'lobbies',
    label: 'Lobbies & Galaxies',
    group: 'Universe',
    icon: Globe2,
    summary: 'Multiplayer galaxies: player capacity, USD spend caps and quota unit boosts.',
    endpoints: ['GET /api/admin/lobbies', 'POST /api/admin/lobbies/{id}/budget'],
    roles: ['super_admin', 'ops_support'],
  },
  {
    id: 'ai-telemetry',
    label: 'AI Telemetry',
    group: 'Universe',
    icon: Sparkles,
    summary: '3-tier AI model spend breakdown, daily call volume and per-subject circuit breakers.',
    endpoints: ['GET /api/admin/ai-telemetry'],
    roles: ['super_admin', 'ops_support', 'finance_analytics'],
  },
  {
    id: 'billing',
    label: 'Billing & Plans',
    group: 'Business',
    icon: CreditCard,
    summary: 'Live billing plans & pricing catalog CRUD alongside promotional discount codes.',
    endpoints: ['GET /api/admin/billing/catalog', 'POST /api/admin/billing/plans', 'GET /api/admin/promos'],
    roles: ['super_admin', 'finance_analytics'],
  },
  {
    id: 'integrations',
    label: 'Integrations & Vault',
    group: 'Platform',
    icon: KeyRound,
    summary: 'Super-admin AES-256-GCM API key vault with masked hints and live connectivity probes.',
    endpoints: ['GET /api/admin/integrations', 'PUT /api/admin/integrations/{key}', 'POST /api/admin/integrations/{key}/probe'],
    roles: ['super_admin'],
  },
  {
    id: 'platform',
    label: 'Platform & Theme',
    group: 'Platform',
    icon: SlidersHorizontal,
    summary: 'Live capability kill-switches (GA / BETA / DISABLED), default accessibility theme studio and QA cleanup.',
    endpoints: ['GET /api/admin/capabilities', 'GET /api/admin/theme-defaults', 'PUT /api/admin/theme-defaults', 'POST /api/admin/qa-cleanup'],
    roles: ['super_admin'],
  },
];

export const ADMIN_GROUPS = ['Operations', 'People', 'Universe', 'Business', 'Platform'] as const;

const HASH_ALIASES: Record<string, AdminRoomId> = {
  ai_telemetry: 'ai-telemetry',
  plans_pricing: 'billing',
  system_health: 'system-health',
  vault: 'integrations',
  modules: 'platform',
  team: 'users',
  security_audit: 'audit-logs',
  theme_accessibility: 'platform',
};

export function resolveAdminRoomId(rawHash: string): AdminRoomId {
  const clean = rawHash.replace(/^#/, '');
  const mapped = HASH_ALIASES[clean] ?? (clean as AdminRoomId);
  return ADMIN_ROOMS.some((r) => r.id === mapped) ? mapped : 'overview';
}

export function canOpenRoom(room: AdminRoom, role: PlatformRole | undefined): boolean {
  if (!role) return false;
  return role === 'super_admin' || room.roles.includes(role);
}
