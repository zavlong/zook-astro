import { useEffect, useState } from 'react';
import { Gift, Shield, Sparkles, Trash2, UserPlus } from 'lucide-react';
import {
  adminApi,
  type AdminUser,
  type RBACRoleSummary,
  type TeamAdmin,
} from '../../../core/api/adminApi';
import { Badge, Button, Dialog, Select, Tabs, TextField, toast } from '../../ui';

const TABS = [
  { id: 'explorers' as const, label: 'Explorers & VIP Comps' },
  { id: 'team' as const, label: 'SysAdmin Team & RBAC' },
];

const ROLE_OPTIONS = [
  { value: 'super_admin', label: 'Super Admin' },
  { value: 'ops_support', label: 'Ops Support' },
  { value: 'finance_analytics', label: 'Finance & Analytics' },
  { value: 'support_readonly', label: 'Support Read-Only' },
];

const PLAN_OPTIONS = [
  { value: 'explorer', label: 'Explorer (Free)' },
  { value: 'observatory_pro', label: 'Observatory Pro' },
  { value: 'federation_studio', label: 'Federation Studio' },
];

export function UsersTeamRoom() {
  const [tab, setTab] = useState<'explorers' | 'team'>('explorers');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [team, setTeam] = useState<TeamAdmin[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<RBACRoleSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [compOpen, setCompOpen] = useState(false);
  const [compForm, setCompForm] = useState({
    email: '',
    displayName: '',
    planOverride: 'observatory_pro',
    compNote: 'VIP Observatory Reviewer',
  });

  const [teamOpen, setTeamOpen] = useState(false);
  const [teamForm, setTeamForm] = useState({
    email: '',
    displayName: '',
    role: 'ops_support',
    notes: '',
  });

  const loadAll = async (q = query) => {
    setLoading(true);
    try {
      const [uList, tData] = await Promise.all([adminApi.listUsers(q), adminApi.listTeam()]);
      setUsers(uList);
      setTeam(tData.team);
      setRoleMatrix(tData.roleMatrix);
    } catch (err) {
      toast({ tone: 'danger', title: 'Load failed', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll('');
  }, []);

  const handleToggleSuspend = async (u: AdminUser) => {
    const nextStatus = u.accountStatus === 'active' ? 'suspended' : 'active';
    try {
      const updated = await adminApi.updateUser(u.id, { accountStatus: nextStatus });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      toast({ tone: 'ok', title: `${u.email} ${nextStatus}` });
    } catch (err) {
      toast({ tone: 'danger', title: 'Update failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCreateComp = async () => {
    try {
      const created = await adminApi.createCompUser(compForm);
      setUsers((prev) => [created, ...prev]);
      setCompOpen(false);
      setCompForm({ email: '', displayName: '', planOverride: 'observatory_pro', compNote: 'VIP Observatory Reviewer' });
      toast({ tone: 'ok', title: 'Comp account created', description: created.email });
    } catch (err) {
      toast({ tone: 'danger', title: 'Create comp failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteUser = async (u: AdminUser) => {
    try {
      await adminApi.deleteUser(u.id);
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      toast({ tone: 'ok', title: 'User deleted', description: u.email });
    } catch (err) {
      toast({ tone: 'danger', title: 'Delete failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleQACleanup = async () => {
    try {
      const res = await adminApi.runQACleanup();
      toast({
        tone: 'ok',
        title: 'QA cleanup complete',
        description: `Removed ${res.deletedUsers} users · ${res.deletedLobbies} lobbies · ${res.deletedTickets} tickets`,
      });
      void loadAll(query);
    } catch (err) {
      toast({ tone: 'danger', title: 'Cleanup failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleAddTeamMember = async () => {
    try {
      const created = await adminApi.createTeamMember(teamForm);
      setTeam((prev) => [...prev, created]);
      setTeamOpen(false);
      setTeamForm({ email: '', displayName: '', role: 'ops_support', notes: '' });
      toast({ tone: 'ok', title: 'Staff member added', description: created.email });
    } catch (err) {
      toast({ tone: 'danger', title: 'Add member failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleChangeMemberRole = async (m: TeamAdmin, role: string) => {
    try {
      const updated = await adminApi.updateTeamMember(m.id, { role });
      setTeam((prev) => prev.map((x) => (x.id === m.id ? updated : x)));
      toast({ tone: 'ok', title: 'Role updated', description: `${m.email} → ${role}` });
    } catch (err) {
      toast({ tone: 'danger', title: 'Role update failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRemoveTeamMember = async (m: TeamAdmin) => {
    try {
      await adminApi.deleteTeamMember(m.id);
      setTeam((prev) => prev.filter((x) => x.id !== m.id));
      toast({ tone: 'ok', title: 'Removed staff member', description: m.email });
    } catch (err) {
      toast({ tone: 'danger', title: 'Remove failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs aria-label="Users and team view" items={TABS} value={tab} onChange={setTab} variant="underline" />
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" icon={<Sparkles />} onClick={() => void handleQACleanup()}>
            QA Cleanup
          </Button>
          {tab === 'explorers' ? (
            <Button variant="primary" size="sm" icon={<Gift />} onClick={() => setCompOpen(true)}>
              New Comp Account
            </Button>
          ) : (
            <Button variant="primary" size="sm" icon={<UserPlus />} onClick={() => setTeamOpen(true)}>
              Add Staff
            </Button>
          )}
        </div>
      </div>

      {tab === 'explorers' ? (
        <>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void loadAll(query);
            }}
          >
            <TextField
              label="Search explorers"
              size="sm"
              placeholder="Email or display name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-72"
            />
            <Button type="submit" variant="secondary" size="sm" loading={loading}>
              Search
            </Button>
          </form>

          <section className="zk-panel overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="h-9 border-b border-line text-left">
                  <th className="px-4 zk-label">Explorer</th>
                  <th className="px-4 zk-label">Plan</th>
                  <th className="px-4 zk-label">Status</th>
                  <th className="px-4 zk-label">MFA</th>
                  <th className="px-4 zk-label text-right">Lobbies</th>
                  <th className="px-4 zk-label text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="group h-10 border-b border-line hover:bg-surface-3/50">
                    <td className="px-4">
                      <div className="font-medium text-ink">{u.displayName}</div>
                      <div className="text-[11px] font-mono text-ink-3">{u.email}</div>
                    </td>
                    <td className="px-4">
                      <Badge tone={u.isComp ? 'accent' : 'neutral'}>
                        {u.planOverride || u.planTier}
                        {u.isComp ? ' · VIP' : ''}
                      </Badge>
                    </td>
                    <td className="px-4">
                      <Badge tone={u.accountStatus === 'active' ? 'ok' : 'danger'} dot>
                        {u.accountStatus}
                      </Badge>
                    </td>
                    <td className="px-4 text-xs text-ink-2">{u.mfaEnabled ? 'Enabled' : 'Off'}</td>
                    <td className="px-4 text-right zk-num">{u.lobbyCount}</td>
                    <td className="px-4 text-right">
                      <div className="inline-flex items-center gap-1 opacity-80 group-hover:opacity-100">
                        <Button variant="ghost" size="xs" onClick={() => void handleToggleSuspend(u)}>
                          {u.accountStatus === 'active' ? 'Suspend' : 'Restore'}
                        </Button>
                        <Button
                          variant="danger"
                          size="xs"
                          iconOnly
                          icon={<Trash2 />}
                          onClick={() => void handleDeleteUser(u)}
                          aria-label={`Delete ${u.email}`}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
          <section className="zk-panel overflow-x-auto h-fit">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="h-9 border-b border-line text-left">
                  <th className="px-4 zk-label">Operator</th>
                  <th className="px-4 zk-label">RBAC Role</th>
                  <th className="px-4 zk-label">Status</th>
                  <th className="px-4 zk-label text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {team.map((m) => (
                  <tr key={m.id} className="group h-10 border-b border-line hover:bg-surface-3/50">
                    <td className="px-4">
                      <div className="font-medium text-ink flex items-center gap-1.5">
                        {m.displayName}
                        {m.isFounder && <Badge tone="accent">Founder</Badge>}
                      </div>
                      <div className="text-[11px] font-mono text-ink-3">{m.email}</div>
                    </td>
                    <td className="px-4">
                      <Select
                        size="sm"
                        disabled={m.isFounder}
                        options={ROLE_OPTIONS}
                        value={m.role}
                        onChange={(role) => void handleChangeMemberRole(m, role)}
                      />
                    </td>
                    <td className="px-4">
                      <Badge tone={m.status === 'active' ? 'ok' : 'danger'} dot>
                        {m.status}
                      </Badge>
                    </td>
                    <td className="px-4 text-right">
                      {!m.isFounder && (
                        <Button
                          variant="danger"
                          size="xs"
                          iconOnly
                          icon={<Trash2 />}
                          onClick={() => void handleRemoveTeamMember(m)}
                          aria-label={`Remove ${m.email}`}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <aside className="zk-panel p-4 flex flex-col gap-3 h-fit">
            <div className="flex items-center gap-2">
              <Shield className="size-4 text-accent" aria-hidden />
              <h2 className="zk-label">4-Tier RBAC Matrix</h2>
            </div>
            <div className="divide-y divide-line">
              {roleMatrix.map((rm) => (
                <div key={rm.role} className="py-2.5 flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-ink">{rm.label}</span>
                    <Badge>{rm.role}</Badge>
                  </div>
                  <p className="text-[11px] font-mono text-ink-3 leading-relaxed">
                    {rm.permissions.join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      <Dialog
        open={compOpen}
        onClose={() => setCompOpen(false)}
        title="Create VIP Comp Account"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCompOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleCreateComp()}>Create Comp</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <TextField
            label="Email"
            type="email"
            value={compForm.email}
            onChange={(e) => setCompForm((f) => ({ ...f, email: e.target.value }))}
          />
          <TextField
            label="Display name"
            value={compForm.displayName}
            onChange={(e) => setCompForm((f) => ({ ...f, displayName: e.target.value }))}
          />
          <Select
            label="Granted Plan Tier"
            options={PLAN_OPTIONS}
            value={compForm.planOverride}
            onChange={(planOverride) => setCompForm((f) => ({ ...f, planOverride }))}
          />
          <TextField
            label="Comp note"
            value={compForm.compNote}
            onChange={(e) => setCompForm((f) => ({ ...f, compNote: e.target.value }))}
          />
        </div>
      </Dialog>

      <Dialog
        open={teamOpen}
        onClose={() => setTeamOpen(false)}
        title="Add SysAdmin Staff Member"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTeamOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleAddTeamMember()}>Add Member</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <TextField
            label="Staff email"
            type="email"
            value={teamForm.email}
            onChange={(e) => setTeamForm((f) => ({ ...f, email: e.target.value }))}
          />
          <TextField
            label="Display name"
            value={teamForm.displayName}
            onChange={(e) => setTeamForm((f) => ({ ...f, displayName: e.target.value }))}
          />
          <Select
            label="RBAC tier"
            options={ROLE_OPTIONS}
            value={teamForm.role}
            onChange={(role) => setTeamForm((f) => ({ ...f, role }))}
          />
          <TextField
            label="Notes"
            value={teamForm.notes}
            onChange={(e) => setTeamForm((f) => ({ ...f, notes: e.target.value }))}
          />
        </div>
      </Dialog>
    </div>
  );
}
