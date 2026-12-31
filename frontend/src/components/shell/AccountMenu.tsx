import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, LogIn, LogOut, ShieldCheck, MonitorSmartphone } from 'lucide-react';
import { Popover, PopoverItem, Button, Badge, toast } from '../ui';
import { authApi } from '../../core/api';
import { useSession, SESSION_QUERY_KEY } from '../../core/api/useSession';
import { shellCommands } from './shellEvents';

export interface AccountMenuProps {
  onSignIn: () => void;
  onOpenAdmin?: () => void;
}

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin',
  ops_support: 'Ops support',
  finance_analytics: 'Finance',
  support_readonly: 'Support (RO)',
  user: 'Explorer',
};

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '?'
  );
}

/** Sign-in button, or avatar menu with role, Admin HQ link and sign-out. */
export function AccountMenu({ onSignIn, onOpenAdmin }: AccountMenuProps) {
  const qc = useQueryClient();
  const { user, isAuthenticated, isLoading } = useSession();

  if (isLoading) {
    return <span aria-hidden className="size-7 rounded-full bg-fill-2 animate-pulse" />;
  }

  if (!isAuthenticated || !user) {
    return (
      <Button variant="secondary" size="sm" icon={<LogIn />} onClick={onSignIn}>
        Sign in
      </Button>
    );
  }

  const isStaff = user.platformRole !== 'user';
  const signOut = async (all: boolean) => {
    try {
      await (all ? authApi.logoutAll() : authApi.logout());
    } finally {
      qc.setQueryData(SESSION_QUERY_KEY, null);
      await qc.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
      toast({ title: all ? 'Signed out on all devices' : 'Signed out' });
    }
  };

  return (
    <Popover
      label="Account"
      width={260}
      trigger={({ toggle, triggerProps }) => (
        <button
          type="button"
          onClick={toggle}
          aria-label={`Account: ${user.displayName}`}
          className="size-7 ml-1 rounded-full grid place-items-center bg-fill-2 border border-rim text-[11px] font-semibold text-ink hover:border-accent/50 hover:shadow-glow-solar transition-[border-color,box-shadow] cursor-pointer overflow-hidden"
          {...triggerProps}
        >
          {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="size-full object-cover" /> : initials(user.displayName)}
        </button>
      )}
    >
      {(close) => (
        <div className="py-1.5">
          <div className="px-3 pt-1.5 pb-2.5 border-b border-line">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-ink truncate">{user.displayName}</span>
              <Badge tone={isStaff ? 'accent' : 'neutral'}>{ROLE_LABEL[user.platformRole] ?? user.platformRole}</Badge>
            </div>
            <div className="mt-0.5 text-xs text-ink-3 truncate">{user.email}</div>
          </div>
          <div className="py-1">
            <PopoverItem
              icon={<BookOpen />}
              onClick={() => {
                close();
                shellCommands.openCodex();
              }}
            >
              Explorer Codex &amp; Profile
            </PopoverItem>
            {isStaff && onOpenAdmin && (
              <PopoverItem
                icon={<ShieldCheck />}
                onClick={() => {
                  close();
                  onOpenAdmin();
                }}
              >
                Admin HQ
              </PopoverItem>
            )}
            <PopoverItem
              icon={<LogOut />}
              onClick={() => {
                close();
                void signOut(false);
              }}
            >
              Sign out
            </PopoverItem>
            <PopoverItem
              icon={<MonitorSmartphone />}
              onClick={() => {
                close();
                void signOut(true);
              }}
            >
              Sign out everywhere
            </PopoverItem>
          </div>
        </div>
      )}
    </Popover>
  );
}
