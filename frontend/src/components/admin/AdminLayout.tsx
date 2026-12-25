import React, { useEffect, useState } from 'react';
import { ArrowLeft, EyeOff, Lock, ShieldCheck, Construction } from 'lucide-react';
import { Badge, Button, EmptyState, ToastViewport } from '../ui';
import { AuthModal } from '../shell/AuthModal';
import { AppearanceToggle } from '../shell/AppearanceToggle';
import { AccountMenu } from '../shell/AccountMenu';
import { BrandMark } from '../shell/AppCommandBar';
import { useSession } from '../../core/api/useSession';
import { cx } from '../../core/utils/cx';
import { ADMIN_GROUPS, ADMIN_ROOMS, canOpenRoom, type AdminRoom, type AdminRoomId } from './adminRooms';

export interface AdminLayoutProps {
  onExit: () => void;
  /**
   * Optional room renderer. Stage 4B: return the room page for `room.id`
   * (e.g. `room.id === 'tickets' ? <TicketsRoom /> : null`). `null` shows the placeholder.
   */
  renderRoom?: (room: AdminRoom) => React.ReactNode;
}

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin',
  ops_support: 'Ops support',
  finance_analytics: 'Finance & analytics',
  support_readonly: 'Support · read-only',
  user: 'Explorer',
};

function readRoomFromHash(): AdminRoomId {
  const id = window.location.hash.replace(/^#/, '') as AdminRoomId;
  return ADMIN_ROOMS.some((r) => r.id === id) ? id : 'overview';
}

/** Keeps admin HQ out of search indexes while mounted. */
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    const prevTitle = document.title;
    document.title = 'Admin HQ · Zook Astro';
    return () => {
      meta.remove();
      document.title = prevTitle;
    };
  }, []);
}

/**
 * Admin HQ operator shell — "editorial observatory" aesthetic: opaque surfaces, hairline
 * structure, dense tabular data, zero 3D, fully theme-aware (light/dark).
 * Rooms are addressed by hash (`/admin#tickets`) so deep links work with relative asset base.
 */
export function AdminLayout({ onExit, renderRoom }: AdminLayoutProps) {
  useNoIndex();
  const { user, isAuthenticated, isLoading } = useSession();
  const [roomId, setRoomId] = useState<AdminRoomId>(readRoomFromHash);
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    const onHash = () => setRoomId(readRoomFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const role = user?.platformRole;
  const isStaff = Boolean(role && role !== 'user');
  const room = ADMIN_ROOMS.find((r) => r.id === roomId) ?? ADMIN_ROOMS[0];
  const allowed = canOpenRoom(room, role);

  const selectRoom = (id: AdminRoomId) => {
    window.location.hash = id;
    setRoomId(id);
  };

  return (
    <div className="h-full w-full flex bg-canvas text-ink select-text">
      {/* Sidebar */}
      <aside className="w-[248px] shrink-0 h-full flex flex-col bg-surface-1 border-r border-line">
        <div className="h-[var(--zk-commandbar-h)] px-3 flex items-center gap-2 border-b border-line">
          <BrandMark onClick={onExit} />
          <Badge tone="accent" variant="soft">HQ</Badge>
        </div>

        <nav aria-label="Control rooms" className="flex-1 overflow-y-auto px-2 py-3">
          {ADMIN_GROUPS.map((group) => (
            <div key={group} className="mb-4">
              <div className="zk-label px-2 mb-1.5">{group}</div>
              <ul>
                {ADMIN_ROOMS.filter((r) => r.group === group).map((r) => {
                  const Icon = r.icon;
                  const active = r.id === room.id;
                  const locked = isStaff && !canOpenRoom(r, role);
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => selectRoom(r.id)}
                        aria-current={active ? 'page' : undefined}
                        className={cx(
                          'w-full h-8 px-2 rounded-sm flex items-center gap-2.5 text-[13px] cursor-pointer transition-colors',
                          active ? 'bg-surface-3 text-ink font-medium' : 'text-ink-2 hover:text-ink hover:bg-surface-3/60'
                        )}
                      >
                        <Icon className={cx('size-4 shrink-0', active ? 'text-accent' : 'text-ink-3')} aria-hidden />
                        <span className="flex-1 truncate text-left">{r.label}</span>
                        {locked && <Lock className="size-3 text-ink-3" aria-label="Restricted" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="px-3 py-3 border-t border-line flex flex-col gap-2.5">
          <p className="flex items-start gap-2 text-[11px] leading-snug text-ink-3">
            <EyeOff className="size-3.5 shrink-0 mt-px" aria-hidden />
            Internal operator console · noindex · every action is audit-logged.
          </p>
          <Button variant="ghost" size="sm" icon={<ArrowLeft />} onClick={onExit} className="justify-start -ml-1">
            Back to observatory
          </Button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0 h-full flex flex-col">
        <header className="h-[var(--zk-commandbar-h)] shrink-0 px-6 flex items-center gap-3 border-b border-line bg-surface-1">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-ink-3 min-w-0">
            <span>Admin HQ</span>
            <span aria-hidden>/</span>
            <span className="text-ink font-medium truncate">{room.label}</span>
          </nav>
          <div className="flex-1" />
          {role && (
            <Badge tone={isStaff ? 'accent' : 'neutral'} dot>
              {ROLE_LABEL[role] ?? role}
            </Badge>
          )}
          <AppearanceToggle />
          <AccountMenu onSignIn={() => setAuthOpen(true)} />
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto">
          {isLoading ? (
            <div className="p-8 text-xs text-ink-3">Verifying session…</div>
          ) : !isAuthenticated ? (
            <EmptyState
              size="page"
              icon={<Lock />}
              title="Sign in to Admin HQ"
              description="Operator access requires a staff account with an elevated platform role."
              action={
                <Button variant="primary" onClick={() => setAuthOpen(true)}>
                  Sign in
                </Button>
              }
            />
          ) : !isStaff || !allowed ? (
            <EmptyState
              size="page"
              icon={<ShieldCheck />}
              title="Restricted control room"
              description={`Your role (${ROLE_LABEL[role ?? 'user']}) cannot open ${room.label}. Ask a super admin for access.`}
              action={<Button onClick={onExit}>Back to observatory</Button>}
            />
          ) : (
            <div className="max-w-[1200px] mx-auto px-6 lg:px-8 py-7">
              <div className="flex items-end justify-between gap-6 pb-5 border-b border-line">
                <div className="min-w-0">
                  <div className="zk-label mb-2">{room.group}</div>
                  <h1 className="font-display text-[34px] leading-none tracking-[-0.01em]">{room.label}</h1>
                  <p className="mt-2 text-[13px] text-ink-2 max-w-[640px]">{room.summary}</p>
                </div>
              </div>
              {renderRoom?.(room) ?? <RoomPlaceholder room={room} />}
            </div>
          )}
        </main>
      </div>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      <ToastViewport />
    </div>
  );
}

function RoomPlaceholder({ room }: { room: AdminRoom }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6 pt-6">
      <div className="zk-panel">
        <EmptyState
          size="page"
          icon={<Construction />}
          title="Control room scaffolded"
          description="This page is ready for its data views. Build tables with hairline rows, tabular numerics and right-aligned figures (see DESIGN_SYSTEM.md §10)."
        />
      </div>
      <aside className="zk-panel p-4 h-fit">
        <div className="zk-label mb-2.5">Backing endpoints</div>
        <ul className="flex flex-col gap-1.5">
          {room.endpoints.map((e) => (
            <li key={e} className="zk-num text-[11px] text-ink-2 break-all">
              {e}
            </li>
          ))}
        </ul>
        <div className="zk-label mt-4 mb-2">Allowed roles</div>
        <div className="flex flex-wrap gap-1">
          {room.roles.map((r) => (
            <Badge key={r}>{r.replace(/_/g, ' ')}</Badge>
          ))}
        </div>
      </aside>
    </div>
  );
}
