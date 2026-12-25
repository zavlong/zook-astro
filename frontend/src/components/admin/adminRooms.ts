import type { LucideIcon } from 'lucide-react';
import {
  Gauge,
  Users,
  Building2,
  Globe2,
  LifeBuoy,
  CreditCard,
  Sparkles,
  Activity,
  KeyRound,
  ScrollText,
  SlidersHorizontal,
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
  /** Go backend endpoints this room is built on (Stage 4B wiring checklist). */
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
    summary: 'Platform pulse: active explorers, live lobbies, open tickets, AI spend and error budget.',
    endpoints: ['GET /api/admin/overview'],
    roles: ALL_STAFF,
  },
  {
    id: 'system-health',
    label: 'System Health',
    group: 'Operations',
    icon: Activity,
    summary: 'Service latency, Postgres & realtime status, queue depth and recent incidents.',
    endpoints: ['GET /api/admin/system-health'],
    roles: ['super_admin', 'ops_support'],
  },
  {
    id: 'audit-logs',
    label: 'Audit Logs',
    group: 'Operations',
    icon: ScrollText,
    summary: 'Immutable record of privileged actions, filterable by actor, target and time.',
    endpoints: ['GET /api/admin/audit-logs'],
    roles: ['super_admin', 'ops_support'],
  },
  {
    id: 'users',
    label: 'Users & Team',
    group: 'People',
    icon: Users,
    summary: 'Search accounts, manage platform roles, suspend, force sign-out and review MFA state.',
    endpoints: ['GET /api/admin/users', 'GET /api/admin/team'],
    roles: ['super_admin', 'ops_support', 'support_readonly'],
  },
  {
    id: 'orgs',
    label: 'Organizations',
    group: 'People',
    icon: Building2,
    summary: 'Schools, clubs and studios: seats, plans and member rosters.',
    endpoints: ['GET /api/admin/orgs'],
    roles: ALL_STAFF,
  },
  {
    id: 'tickets',
    label: 'Support Tickets',
    group: 'People',
    icon: LifeBuoy,
    summary: 'Triage queue for “Need help?” tickets with attached scene context.',
    endpoints: ['GET /api/admin/tickets'],
    roles: ['super_admin', 'ops_support', 'support_readonly'],
  },
  {
    id: 'lobbies',
    label: 'Lobbies & Galaxies',
    group: 'Universe',
    icon: Globe2,
    summary: 'Multiplayer galaxies: members, rulesets, invite codes and moderation.',
    endpoints: ['GET /api/admin/lobbies'],
    roles: ['super_admin', 'ops_support'],
  },
  {
    id: 'ai-telemetry',
    label: 'AI Telemetry',
    group: 'Universe',
    icon: Sparkles,
    summary: 'AI media generations, model mix, latency and cost per org.',
    endpoints: ['GET /api/admin/ai-telemetry'],
    roles: ['super_admin', 'ops_support', 'finance_analytics'],
  },
  {
    id: 'billing',
    label: 'Billing & Plans',
    group: 'Business',
    icon: CreditCard,
    summary: 'Revenue, subscriptions, plan catalogue and promo codes.',
    endpoints: ['GET /api/admin/billing', 'GET /api/admin/plans', 'GET /api/admin/promos'],
    roles: ['super_admin', 'finance_analytics'],
  },
  {
    id: 'integrations',
    label: 'Integrations & Vault',
    group: 'Platform',
    icon: KeyRound,
    summary: 'Third-party connections and encrypted secrets with rotation history.',
    endpoints: ['GET /api/admin/integrations', 'GET /api/admin/vault'],
    roles: ['super_admin'],
  },
  {
    id: 'platform',
    label: 'Platform Config',
    group: 'Platform',
    icon: SlidersHorizontal,
    summary: 'Capability flags, theme defaults, demo data seeding and QA cleanup.',
    endpoints: [
      'GET /api/admin/capabilities',
      'GET /api/admin/theme-defaults',
      'POST /api/admin/demo-data',
      'POST /api/admin/qa-cleanup',
    ],
    roles: ['super_admin'],
  },
];

export const ADMIN_GROUPS = ['Operations', 'People', 'Universe', 'Business', 'Platform'] as const;

export function canOpenRoom(room: AdminRoom, role: PlatformRole | undefined): boolean {
  if (!role) return false;
  return role === 'super_admin' || room.roles.includes(role);
}
