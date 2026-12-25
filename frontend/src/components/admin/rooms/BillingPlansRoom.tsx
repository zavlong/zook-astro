import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  adminApi,
  type CatalogPlan,
  type PromoCode,
} from '../../../core/api/adminApi';
import { Badge, Button, Dialog, Tabs, TextField, toast } from '../../ui';

const TABS = [
  { id: 'plans' as const, label: 'Plans & Pricing Catalog' },
  { id: 'promos' as const, label: 'Promo Codes' },
];

export function BillingPlansRoom() {
  const [tab, setTab] = useState<'plans' | 'promos'>('plans');
  const [plans, setPlans] = useState<CatalogPlan[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);

  const [planDraft, setPlanDraft] = useState<{
    id: string;
    name: string;
    tagline: string;
    monthlyPriceUsd: string;
    annualPriceUsd: string;
    monthlyCredits: string;
    monthlyBudgetUsd: string;
    maxGalaxies: string;
    maxLobbyPlayers: string;
    isEdit: boolean;
  } | null>(null);

  const [promoOpen, setPromoOpen] = useState(false);
  const [promoForm, setPromoForm] = useState({
    code: '',
    label: '',
    planTier: 'observatory_pro',
    discountPercent: '25',
    bonusCredits: '500',
    maxUses: '100',
  });

  const loadAll = async () => {
    try {
      const [pl, pr] = await Promise.all([adminApi.listPlans(), adminApi.listPromos()]);
      setPlans(pl);
      setPromos(pr);
    } catch (err) {
      toast({ tone: 'danger', title: 'Load failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const openNewPlan = () =>
    setPlanDraft({
      id: '',
      name: '',
      tagline: '',
      monthlyPriceUsd: '19',
      annualPriceUsd: '190',
      monthlyCredits: '5000',
      monthlyBudgetUsd: '10',
      maxGalaxies: '25',
      maxLobbyPlayers: '8',
      isEdit: false,
    });

  const openEditPlan = (p: CatalogPlan) =>
    setPlanDraft({
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      monthlyPriceUsd: String(p.monthlyPriceUsd),
      annualPriceUsd: String(p.annualPriceUsd),
      monthlyCredits: String(p.monthlyCredits),
      monthlyBudgetUsd: String(p.monthlyBudgetUsd),
      maxGalaxies: String(p.maxGalaxies),
      maxLobbyPlayers: String(p.maxLobbyPlayers),
      isEdit: true,
    });

  const handleSavePlan = async () => {
    if (!planDraft) return;
    const payload = {
      id: planDraft.id.trim(),
      name: planDraft.name.trim(),
      tagline: planDraft.tagline.trim(),
      monthlyPriceUsd: parseFloat(planDraft.monthlyPriceUsd) || 0,
      annualPriceUsd: parseFloat(planDraft.annualPriceUsd) || 0,
      monthlyCredits: parseInt(planDraft.monthlyCredits, 10) || 0,
      monthlyBudgetUsd: parseFloat(planDraft.monthlyBudgetUsd) || 0,
      maxGalaxies: parseInt(planDraft.maxGalaxies, 10) || 1,
      maxLobbyPlayers: parseInt(planDraft.maxLobbyPlayers, 10) || 1,
      recurring: true,
      active: true,
    };
    try {
      const saved = planDraft.isEdit
        ? await adminApi.updatePlan(planDraft.id, payload)
        : await adminApi.createPlan(payload);
      setPlans((prev) => {
        const idx = prev.findIndex((p) => p.id === saved.id);
        return idx >= 0 ? prev.map((p) => (p.id === saved.id ? saved : p)) : [...prev, saved];
      });
      setPlanDraft(null);
      toast({ tone: 'ok', title: 'Plan saved', description: saved.name });
    } catch (err) {
      toast({ tone: 'danger', title: 'Save failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleArchivePlan = async (p: CatalogPlan) => {
    try {
      await adminApi.archivePlan(p.id);
      toast({ tone: 'ok', title: 'Plan archived', description: p.id });
      void loadAll();
    } catch (err) {
      toast({ tone: 'danger', title: 'Archive failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCreatePromo = async () => {
    try {
      const created = await adminApi.createPromo({
        code: promoForm.code,
        label: promoForm.label,
        planTier: promoForm.planTier,
        discountPercent: parseInt(promoForm.discountPercent, 10) || 0,
        bonusCredits: parseInt(promoForm.bonusCredits, 10) || 0,
        maxUses: parseInt(promoForm.maxUses, 10) || 0,
        active: true,
      });
      setPromos((prev) => [created, ...prev]);
      setPromoOpen(false);
      setPromoForm({
        code: '',
        label: '',
        planTier: 'observatory_pro',
        discountPercent: '25',
        bonusCredits: '500',
        maxUses: '100',
      });
      toast({ tone: 'ok', title: 'Promo created', description: created.code });
    } catch (err) {
      toast({ tone: 'danger', title: 'Create promo failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs aria-label="Billing sections" items={TABS} value={tab} onChange={setTab} variant="underline" />
        {tab === 'plans' ? (
          <Button variant="primary" size="sm" icon={<Plus />} onClick={openNewPlan}>
            New Plan
          </Button>
        ) : (
          <Button variant="primary" size="sm" icon={<Plus />} onClick={() => setPromoOpen(true)}>
            New Promo Code
          </Button>
        )}
      </div>

      {tab === 'plans' ? (
        <section className="zk-panel overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-4 zk-label">Plan</th>
                <th className="px-4 zk-label">State</th>
                <th className="px-4 zk-label text-right">Monthly</th>
                <th className="px-4 zk-label text-right">Annual</th>
                <th className="px-4 zk-label text-right">Credits</th>
                <th className="px-4 zk-label text-right">AI Cap</th>
                <th className="px-4 zk-label text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id} className="group h-10 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4">
                    <div className="font-medium text-ink">{p.name}</div>
                    <div className="text-[11px] font-mono text-ink-3">{p.id}</div>
                  </td>
                  <td className="px-4">
                    <Badge tone={p.archived ? 'danger' : p.active ? 'ok' : 'warn'}>
                      {p.archived ? 'Archived' : p.active ? 'Active' : 'Draft'}
                    </Badge>
                  </td>
                  <td className="px-4 text-right zk-num">${p.monthlyPriceUsd.toFixed(2)}</td>
                  <td className="px-4 text-right zk-num">${p.annualPriceUsd.toFixed(2)}</td>
                  <td className="px-4 text-right zk-num">{p.monthlyCredits.toLocaleString()}</td>
                  <td className="px-4 text-right zk-num">${p.monthlyBudgetUsd.toFixed(2)}</td>
                  <td className="px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button variant="ghost" size="xs" iconOnly icon={<Pencil />} onClick={() => openEditPlan(p)} aria-label={`Edit ${p.name}`} />
                      {!p.isSystem && !p.archived && (
                        <Button variant="danger" size="xs" iconOnly icon={<Trash2 />} onClick={() => void handleArchivePlan(p)} aria-label={`Archive ${p.name}`} />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="zk-panel overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-4 zk-label">Code</th>
                <th className="px-4 zk-label">Tier</th>
                <th className="px-4 zk-label">Status</th>
                <th className="px-4 zk-label text-right">Discount</th>
                <th className="px-4 zk-label text-right">Bonus Credits</th>
                <th className="px-4 zk-label text-right">Uses</th>
                <th className="px-4 zk-label text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {promos.map((pr) => (
                <tr key={pr.code} className="group h-10 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4">
                    <div className="font-mono text-xs font-semibold text-ink">{pr.code}</div>
                    <div className="text-[11px] text-ink-3">{pr.label}</div>
                  </td>
                  <td className="px-4"><Badge>{pr.planTier}</Badge></td>
                  <td className="px-4">
                    <Badge tone={pr.active ? 'ok' : 'neutral'} dot>{pr.active ? 'Active' : 'Paused'}</Badge>
                  </td>
                  <td className="px-4 text-right zk-num">{pr.discountPercent}%</td>
                  <td className="px-4 text-right zk-num">+{pr.bonusCredits.toLocaleString()}</td>
                  <td className="px-4 text-right zk-num">{pr.usesCount}/{pr.maxUses || '∞'}</td>
                  <td className="px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={async () => {
                          const updated = await adminApi.updatePromo(pr.code, { active: !pr.active });
                          setPromos((prev) => prev.map((x) => (x.code === pr.code ? updated : x)));
                        }}
                      >
                        {pr.active ? 'Pause' : 'Enable'}
                      </Button>
                      <Button
                        variant="danger"
                        size="xs"
                        iconOnly
                        icon={<Trash2 />}
                        onClick={async () => {
                          await adminApi.deletePromo(pr.code);
                          setPromos((prev) => prev.filter((x) => x.code !== pr.code));
                        }}
                        aria-label={`Delete promo ${pr.code}`}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <Dialog
        open={Boolean(planDraft)}
        onClose={() => setPlanDraft(null)}
        title={planDraft?.isEdit ? `Edit Plan · ${planDraft.id}` : 'Create Billing Plan'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPlanDraft(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSavePlan()}>Save Plan</Button>
          </>
        }
      >
        {planDraft && (
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Plan ID"
              disabled={planDraft.isEdit}
              value={planDraft.id}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, id: e.target.value } : d))}
            />
            <TextField
              label="Name"
              value={planDraft.name}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, name: e.target.value } : d))}
            />
            <TextField
              label="Tagline"
              className="col-span-2"
              value={planDraft.tagline}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, tagline: e.target.value } : d))}
            />
            <TextField
              label="Monthly USD"
              type="number"
              value={planDraft.monthlyPriceUsd}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, monthlyPriceUsd: e.target.value } : d))}
            />
            <TextField
              label="Annual USD"
              type="number"
              value={planDraft.annualPriceUsd}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, annualPriceUsd: e.target.value } : d))}
            />
            <TextField
              label="Monthly Credits"
              type="number"
              value={planDraft.monthlyCredits}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, monthlyCredits: e.target.value } : d))}
            />
            <TextField
              label="AI Budget USD"
              type="number"
              value={planDraft.monthlyBudgetUsd}
              onChange={(e) => setPlanDraft((d) => (d ? { ...d, monthlyBudgetUsd: e.target.value } : d))}
            />
          </div>
        )}
      </Dialog>

      <Dialog
        open={promoOpen}
        onClose={() => setPromoOpen(false)}
        title="Create Promo Code"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPromoOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleCreatePromo()}>Create</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Code"
            placeholder="OBSERVATORY25"
            value={promoForm.code}
            onChange={(e) => setPromoForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
          />
          <TextField
            label="Label"
            value={promoForm.label}
            onChange={(e) => setPromoForm((f) => ({ ...f, label: e.target.value }))}
          />
          <TextField
            label="Discount %"
            type="number"
            value={promoForm.discountPercent}
            onChange={(e) => setPromoForm((f) => ({ ...f, discountPercent: e.target.value }))}
          />
          <TextField
            label="Bonus Credits"
            type="number"
            value={promoForm.bonusCredits}
            onChange={(e) => setPromoForm((f) => ({ ...f, bonusCredits: e.target.value }))}
          />
          <TextField
            label="Max Uses"
            type="number"
            value={promoForm.maxUses}
            onChange={(e) => setPromoForm((f) => ({ ...f, maxUses: e.target.value }))}
          />
        </div>
      </Dialog>
    </div>
  );
}
