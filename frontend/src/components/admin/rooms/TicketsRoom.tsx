import { useEffect, useState } from 'react';
import { Lock, RefreshCw, Send } from 'lucide-react';
import {
  adminApi,
  type CannedMacro,
  type TicketKanbanCounts,
  type TicketMessageRecord,
  type TicketRecord,
} from '../../../core/api/adminApi';
import { Badge, Button, Dialog, Select, TextField, toast } from '../../ui';

const KANBAN_COLUMNS = [
  { id: 'open', label: 'Open', countKey: 'open' as const, tone: 'warn' as const },
  { id: 'in_progress', label: 'In Progress', countKey: 'inProgress' as const, tone: 'signal' as const },
  { id: 'waiting_on_user', label: 'Waiting on User', countKey: 'waitingOnUser' as const, tone: 'neutral' as const },
  { id: 'resolved', label: 'Resolved', countKey: 'resolved' as const, tone: 'ok' as const },
  { id: 'closed', label: 'Closed', countKey: 'closed' as const, tone: 'neutral' as const },
];

const STATUS_OPTIONS = KANBAN_COLUMNS.map((c) => ({ value: c.id, label: c.label }));
const PRIORITY_OPTIONS = [
  { value: '', label: 'All priorities' },
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export function TicketsRoom() {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [counts, setCounts] = useState<TicketKanbanCounts>({
    open: 0,
    inProgress: 0,
    waitingOnUser: 0,
    resolved: 0,
    closed: 0,
    total: 0,
  });
  const [macros, setMacros] = useState<CannedMacro[]>([]);
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState('');
  const [loading, setLoading] = useState(true);

  const [activeTicket, setActiveTicket] = useState<TicketRecord | null>(null);
  const [messages, setMessages] = useState<TicketMessageRecord[]>([]);
  const [replyBody, setReplyBody] = useState('');
  const [macroId, setMacroId] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);

  const load = async (q = query, prio = priority) => {
    setLoading(true);
    try {
      const res = await adminApi.listTickets({ q: q.trim() || undefined, priority: prio || undefined });
      setTickets(res.tickets ?? []);
      setCounts(res.counts);
      setMacros(res.macros ?? []);
    } catch (err) {
      toast({ tone: 'danger', title: 'Load failed', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load('', '');
  }, []);

  const openDetail = async (t: TicketRecord) => {
    setActiveTicket(t);
    setMessages([]);
    setReplyBody('');
    setMacroId('');
    setIsInternalNote(false);
    try {
      const res = await adminApi.getTicket(t.id);
      setActiveTicket(res.ticket);
      setMessages(res.messages ?? []);
    } catch (err) {
      toast({ tone: 'danger', title: 'Unable to load ticket', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handlePatchTicket = async (patch: { status?: string; priority?: string }) => {
    if (!activeTicket) return;
    try {
      const updated = await adminApi.updateTicket(activeTicket.id, patch);
      setActiveTicket(updated);
      void load(query, priority);
      toast({ tone: 'ok', title: 'Ticket updated', description: `${updated.ticketNumber} → ${updated.status}` });
    } catch (err) {
      toast({ tone: 'danger', title: 'Update failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSendReply = async () => {
    if (!activeTicket || (!replyBody.trim() && !macroId)) return;
    try {
      const res = await adminApi.replyTicket(activeTicket.id, {
        body: replyBody.trim(),
        macroId: macroId || undefined,
        isInternalNote,
      });
      setMessages((prev) => [...prev, res.message]);
      setActiveTicket(res.ticket);
      setReplyBody('');
      setMacroId('');
      void load(query, priority);
      toast({ tone: 'ok', title: isInternalNote ? 'Internal note added' : 'Reply sent' });
    } catch (err) {
      toast({ tone: 'danger', title: 'Reply failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const macroOptions = [
    { value: '', label: 'Insert canned macro…' },
    ...macros.map((m) => ({ value: m.id, label: `[${m.category}] ${m.title}` })),
  ];

  return (
    <div className="pt-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query, priority);
          }}
        >
          <TextField
            label="Search tickets"
            size="sm"
            placeholder="Number, subject, user email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-64"
          />
          <Select
            label="Priority"
            size="sm"
            options={PRIORITY_OPTIONS}
            value={priority}
            onChange={(p) => {
              setPriority(p);
              void load(query, p);
            }}
            className="w-40"
          />
          <Button type="submit" variant="secondary" size="sm" loading={loading}>
            Filter
          </Button>
        </form>
        <div className="flex items-center gap-2">
          <span className="zk-num text-xs text-ink-3">{counts.total} total</span>
          <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
        </div>
      </div>

      {/* 5-Column Kanban Board */}
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3 items-start">
        {KANBAN_COLUMNS.map((col) => {
          const colTickets = tickets.filter((t) => t.status === col.id);
          return (
            <section key={col.id} className="zk-panel flex flex-col min-h-[260px]">
              <header className="px-3 py-2.5 border-b border-line flex items-center justify-between gap-2">
                <Badge tone={col.tone} dot>{col.label}</Badge>
                <span className="zk-num text-xs text-ink-2">{counts[col.countKey]}</span>
              </header>
              <div className="divide-y divide-line">
                {colTickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void openDetail(t)}
                    className="w-full p-3 text-left hover:bg-surface-3/60 transition cursor-pointer flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="zk-num text-[11px] text-accent">{t.ticketNumber}</span>
                      <Badge tone={t.priority === 'urgent' ? 'danger' : t.priority === 'high' ? 'warn' : 'neutral'}>
                        {t.priority}
                      </Badge>
                    </div>
                    <div className="text-xs font-medium text-ink line-clamp-2">{t.subject}</div>
                    <div className="text-[11px] text-ink-3 truncate">{t.userEmail}</div>
                  </button>
                ))}
                {colTickets.length === 0 && (
                  <div className="p-4 text-center text-[11px] text-ink-3">Empty column</div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <Dialog
        open={Boolean(activeTicket)}
        onClose={() => setActiveTicket(null)}
        title={activeTicket ? `${activeTicket.ticketNumber} · ${activeTicket.subject}` : ''}
        description={activeTicket ? `${activeTicket.userName} (${activeTicket.userEmail}) · ${activeTicket.category}` : undefined}
        width={640}
      >
        {activeTicket && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-line">
              <Select
                label="Status"
                size="sm"
                options={STATUS_OPTIONS}
                value={activeTicket.status}
                onChange={(status) => void handlePatchTicket({ status })}
              />
              <Select
                label="Priority"
                size="sm"
                options={PRIORITY_OPTIONS.filter((o) => o.value !== '')}
                value={activeTicket.priority}
                onChange={(prio) => void handlePatchTicket({ priority: prio })}
              />
            </div>

            <div className="text-[13px] text-ink-2 whitespace-pre-wrap">{activeTicket.description}</div>

            {activeTicket.context && Object.keys(activeTicket.context).length > 0 && (
              <pre className="p-2.5 rounded-sm bg-surface-2 border border-line text-[11px] font-mono text-ink-3 overflow-x-auto">
                {JSON.stringify(activeTicket.context, null, 2)}
              </pre>
            )}

            <div className="divide-y divide-line border-t border-b border-line max-h-56 overflow-y-auto">
              {messages.map((m) => (
                <div key={m.id} className="py-2.5 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-ink">
                      {m.authorName} <span className="text-ink-3 font-mono">({m.authorRole})</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {m.isInternalNote && (
                        <Badge tone="warn" variant="soft">
                          <Lock className="size-2.5" /> Internal note
                        </Badge>
                      )}
                      <span className="zk-num text-ink-3">
                        {new Date(m.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-ink-2 whitespace-pre-wrap">{m.body}</p>
                </div>
              ))}
              {messages.length === 0 && (
                <div className="py-4 text-xs text-ink-3 text-center">No replies yet.</div>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Select
                  size="sm"
                  options={macroOptions}
                  value={macroId}
                  onChange={(id) => {
                    setMacroId(id);
                    const found = macros.find((m) => m.id === id);
                    if (found) setReplyBody(found.body);
                  }}
                  className="w-64"
                />
                <label className="flex items-center gap-1.5 text-xs text-ink-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                    className="accent-accent"
                  />
                  Internal staff note only
                </label>
              </div>
              <TextField
                label={isInternalNote ? 'Internal staff note' : 'Public reply'}
                multiline
                rows={3}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder={isInternalNote ? 'Hidden from user…' : 'Response to explorer…'}
              />
              <div className="flex justify-end">
                <Button
                  variant={isInternalNote ? 'secondary' : 'primary'}
                  size="sm"
                  icon={<Send />}
                  onClick={() => void handleSendReply()}
                >
                  {isInternalNote ? 'Add Internal Note' : 'Send Reply'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
