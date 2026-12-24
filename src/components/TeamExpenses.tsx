// /home/claude/cargoflow/src/components/TeamExpenses.tsx
// Expense notes by team member: one row per member with their totals, a page per member with every
// expense and every payment, and "Give money" (goes to Cash Flow as money out). Migration 039.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Banknote, Camera, ChevronRight, Download, HandCoins, Search, Trash2, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import { PAYMENT_METHODS, type ExpenseNote } from '../lib/types'
import { Spinner } from './ui'
import { Empty } from './settings-ui'

export type TeamRow = {
  user_id: string; name: string; email: string | null; user_status: string
  approved: number; own_approved: number; company_approved: number; pending: number; pending_count: number; approved_count: number
  given: number; balance: number; last_expense: string | null; last_given: string | null
  /** own-money expenses still waiting: approved automatically when money is given (migration 040) */
  own_pending?: number
}
export type TeamPayment = {
  id: string; user_id: string; user_name: string | null; pay_date: string; amount: number; method: string
  reference: string | null; note: string | null; legacy: boolean; given_by_name: string | null; created_at: string
}

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
const n = (v: unknown) => Number(v) || 0

/** "To pay ₹300" (company owes them) / "Holding ₹200" (they have company money) / "Settled". */
/** self = the person's own view: "Balance ₹300" (owed to them) / "Advance with you ₹200". */
export function BalanceChip({ balance, big = false, self = false }: { balance: number; big?: boolean; self?: boolean }) {
  const b = n(balance)
  const cls = big ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'
  if (Math.abs(b) < 0.005) return <span className={`inline-flex rounded-full bg-emerald-50 font-semibold text-emerald-700 ${cls}`}>Settled</span>
  return b > 0
    ? <span className={`inline-flex whitespace-nowrap rounded-full bg-amber-100 font-semibold text-amber-800 ${cls}`}>{self ? 'Balance' : 'To pay'} {inr(b)}</span>
    : <span className={`inline-flex whitespace-nowrap rounded-full bg-sky-100 font-semibold text-sky-800 ${cls}`}>{self ? 'Advance with you' : 'Holding'} {inr(-b)}</span>
}

// ───────────── Give money ─────────────
export function GiveMoney({ member, members, onClose, onDone }: {
  member: TeamRow | null; members: TeamRow[]; onClose: () => void; onDone: (text: string) => void
}) {
  const [userId, setUserId] = useState(member?.user_id ?? '')
  const who = members.find((m) => m.user_id === userId) ?? member
  // what they'll be owed once their waiting expenses are approved (giving money approves them)
  const dueOf = (m: TeamRow | null | undefined) => m ? n(m.balance) + n(m.own_pending) : 0
  const [amount, setAmount] = useState(who && dueOf(who) > 0 ? String(dueOf(who)) : '')
  const [method, setMethod] = useState('Cash')
  const [date, setDate] = useState(today())
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const amt = Number(amount)
  const after = who ? dueOf(who) - (amt > 0 ? amt : 0) : 0

  async function save() {
    if (!userId) return setError('Choose who you are giving money to')
    if (!(amt > 0)) return setError('Enter an amount')
    setBusy(true); setError('')
    const { error: e } = await supabase.rpc('give_team_money', { p_user: userId, p_amount: amt, p_method: method, p_date: date, p_reference: reference || null, p_note: note || null })
    setBusy(false)
    if (e) return setError(e.message)
    onDone(`${inr(amt)} given to ${who?.name ?? 'team member'} · added to Cash Flow as money out.${who && who.pending_count > 0 ? ` ${who.pending_count} waiting expense(s) approved.` : ''}`)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <form className="card w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="flex items-start justify-between gap-3 bg-emerald-50 px-6 py-4">
          <div>
            <div className="flex items-center gap-2 text-lg font-semibold text-emerald-900"><HandCoins size={20} /> Give money</div>
            <p className="text-sm text-emerald-900/70">Pays back their expenses, or an advance. Approves anything of theirs still waiting. Goes to Cash Flow as money out.</p>
          </div>
          <button type="button" className="rounded-lg p-1 text-emerald-700/60 hover:bg-emerald-100" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="space-y-4 p-6">
          {member ? (
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
              <div><div className="font-semibold">{member.name}</div><div className="text-xs text-slate-500">Own-money expenses {inr(member.own_approved + n(member.own_pending))} · given {inr(member.given)}</div></div>
              <BalanceChip balance={dueOf(member)} />
            </div>
          ) : (
            <label className="block"><span className="label">Team member</span>
              <select className="input" value={userId} autoFocus onChange={(e) => { setUserId(e.target.value); const m = members.find((x) => x.user_id === e.target.value); setAmount(m && dueOf(m) > 0 ? String(dueOf(m)) : '') }}>
                <option value="">Choose…</option>
                {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}{dueOf(m) > 0 ? ` · to pay ${inr(dueOf(m))}` : dueOf(m) < 0 ? ` · holding ${inr(-dueOf(m))}` : ''}</option>)}
              </select></label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Amount (₹)</span>
              <input className="input text-lg font-bold" type="number" min={0} step="0.01" inputMode="decimal" autoFocus={!!member} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="block"><span className="label">Date</span><input className="input" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          </div>
          {who && n(who.pending) > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <b>{who.pending_count} waiting expense{who.pending_count === 1 ? '' : 's'} ({inr(who.pending)})</b> will be approved now.
              {n(who.own_pending) > 0 && <> Own-money ones ({inr(n(who.own_pending))}) are added to what they're owed.</>}
              {n(who.pending) - n(who.own_pending) > 0 && <> Company-money ones ({inr(n(who.pending) - n(who.own_pending))}) go to Cash Flow.</>}
            </div>
          )}
          {who && dueOf(who) > 0 && Number(amount) !== dueOf(who) && (
            <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => setAmount(String(dueOf(who)))}>Pay the full {inr(dueOf(who))}</button>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Paid via</span>
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Reference (optional)</span><input className="input" value={reference} placeholder="UPI ref / cheque no." onChange={(e) => setReference(e.target.value)} /></label>
          </div>
          <label className="block"><span className="label">Note (optional)</span><input className="input" value={note} placeholder="e.g. December expenses / advance for trip" onChange={(e) => setNote(e.target.value)} /></label>
          {who && amt > 0 && (
            <p className="rounded-lg bg-slate-50 p-3 text-sm">After this: <BalanceChip balance={after} />
              {after < -0.005 && <span className="mt-1 block text-xs text-slate-500">More than they're owed: the extra counts as an advance. Their next expenses come off it.</span>}</p>
          )}
          {error && <p className="text-sm font-medium text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t bg-slate-50 px-6 py-3">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50" disabled={busy || !(amt > 0) || !userId}>{busy ? 'Saving…' : `Give ${amt > 0 ? inr(amt) : 'money'}`}</button>
        </div>
      </form>
    </div>
  )
}

// ───────────── Team list ─────────────
export function TeamList({ onOpen, onGive, refreshKey }: { onOpen: (m: TeamRow) => void; onGive: (members: TeamRow[]) => void; refreshKey: number }) {
  const [rows, setRows] = useState<TeamRow[] | null>(null)
  const [q, setQ] = useState('')
  const [onlyDue, setOnlyDue] = useState(false)
  const { hasJob } = useAuth()
  const canGive = hasJob('accounts', 'approver')

  useEffect(() => {
    supabase.from('team_expense_summary').select('*').then(({ data }) => setRows(((data as TeamRow[]) ?? []).map((r) => ({ ...r, approved: n(r.approved), own_approved: n(r.own_approved), company_approved: n(r.company_approved), pending: n(r.pending), given: n(r.given), balance: n(r.balance) }))))
  }, [refreshKey])

  const shown = useMemo(() => (rows ?? [])
    .filter((r) => r.approved > 0 || r.pending > 0 || r.given > 0 || !onlyDue)
    .filter((r) => !onlyDue || Math.abs(r.balance) > 0.005 || r.pending > 0)
    .filter((r) => !q || `${r.name} ${r.email ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    // Not settled first (owed or holding, or something waiting), biggest amount first; settled people after.
    .sort((a, b) => {
      const open = (r: TeamRow) => Math.abs(r.balance) > 0.005 || r.pending > 0
      return Number(open(b)) - Number(open(a))
        || Math.abs(b.balance) + b.pending - (Math.abs(a.balance) + a.pending)
        || b.approved - a.approved || a.name.localeCompare(b.name)
    }), [rows, q, onlyDue])
  const tot = shown.reduce((a, r) => ({ approved: a.approved + r.approved, pending: a.pending + r.pending, given: a.given + r.given, owed: a.owed + Math.max(0, r.balance), holding: a.holding + Math.max(0, -r.balance) }),
    { approved: 0, pending: 0, given: 0, owed: 0, holding: 0 })

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Team member,Approved expenses,Company money,Own money,Waiting approval,Given,Balance (+ to pay / - holding)',
      ...shown.map((r) => [r.name, r.approved, r.company_approved, r.own_approved, r.pending, r.given, r.balance].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `team-expenses-${today()}.csv`; a.click()
  }

  if (!rows) return <Spinner />
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Approved expenses" value={inr(tot.approved)} />
        <Stat label="Waiting approval" value={inr(tot.pending)} tone="amber" />
        <Stat label="Still to pay the team" value={inr(tot.owed)} tone="rose" sub={tot.holding > 0 ? `Team holding ${inr(tot.holding)} as advance` : undefined} />
        <Stat label="Money given" value={inr(tot.given)} tone="emerald" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search team" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} /> Only with money to settle</label>
        <button className="btn-ghost btn-sm ml-auto" onClick={exportCsv}><Download size={15} /> CSV</button>
        {canGive && <button className="btn btn-sm bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => onGive(rows)}><HandCoins size={15} /> Give money</button>}
      </div>

      {!shown.length ? <Empty icon={<Users size={22} />} title="No team expenses yet" text="Expenses your team adds show up here, one row per person." /> : (<>
        <div className="card hidden overflow-hidden lg:block">
          <table className="w-full">
            <thead><tr>
              <th className="th">Team member</th>
              <th className="th text-right">Approved expenses</th>
              <th className="th text-right">Own money</th>
              <th className="th text-right">Waiting</th>
              <th className="th text-right">Given</th>
              <th className="th text-right">Balance</th>
              <th className="th w-10" />
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.user_id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(r)}>
                  <td className="td"><div className="font-semibold">{r.name}</div>
                    <div className="text-xs text-slate-500">{r.approved_count} approved{r.last_expense && ` · last ${fmtDate(r.last_expense)}`}{r.user_status !== 'active' && ' · inactive'}</div></td>
                  <td className="td text-right tabular-nums"><div className="font-semibold">{inr(r.approved)}</div>{r.company_approved > 0 && <div className="text-xs text-slate-500">{inr(r.company_approved)} company money</div>}</td>
                  <td className="td text-right tabular-nums">{inr(r.own_approved)}</td>
                  <td className="td text-right tabular-nums">{r.pending > 0 ? <span className="font-medium text-amber-700">{inr(r.pending)} <span className="text-xs">({r.pending_count})</span></span> : <span className="text-slate-300">—</span>}</td>
                  <td className="td text-right tabular-nums">{r.given > 0 ? <span className="text-emerald-700">{inr(r.given)}</span> : <span className="text-slate-300">—</span>}{r.last_given && <div className="text-xs text-slate-400">{fmtDate(r.last_given)}</div>}</td>
                  <td className="td text-right"><BalanceChip balance={r.balance} /></td>
                  <td className="td text-slate-300"><ChevronRight size={18} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="bg-slate-50 font-semibold">
              <td className="td">{shown.length} people</td>
              <td className="td text-right tabular-nums">{inr(tot.approved)}</td>
              <td className="td text-right tabular-nums">{inr(shown.reduce((a, r) => a + r.own_approved, 0))}</td>
              <td className="td text-right tabular-nums">{inr(tot.pending)}</td>
              <td className="td text-right tabular-nums">{inr(tot.given)}</td>
              <td className="td text-right tabular-nums">{inr(tot.owed - tot.holding)}</td>
              <td className="td" />
            </tr></tfoot>
          </table>
        </div>
        <div className="space-y-2 lg:hidden">
          {shown.map((r) => (
            <button key={r.user_id} className="card flex w-full items-center gap-3 p-3 text-left" onClick={() => onOpen(r)}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{r.name}</span><BalanceChip balance={r.balance} /></div>
                <div className="mt-1 text-xs text-slate-500">Approved {inr(r.approved)} · given {inr(r.given)}{r.pending > 0 && <> · <span className="text-amber-700">{inr(r.pending)} waiting</span></>}</div>
              </div>
              <ChevronRight size={18} className="text-slate-300" />
            </button>
          ))}
        </div>
      </>)}
      <p className="text-xs text-slate-500">Balance = own-money expenses (approved) − money given. <b>To pay</b>: the company owes them. <b>Holding</b>: they have company money left as an advance. Company-money expenses are already in Cash Flow and don't change the balance.</p>
    </div>
  )
}

function Stat({ label, value, sub, tone = 'slate' }: { label: string; value: string; sub?: string; tone?: 'slate' | 'amber' | 'rose' | 'emerald' }) {
  const c = { slate: 'text-ink', amber: 'text-amber-700', rose: 'text-rose-700', emerald: 'text-emerald-700' }[tone]
  return <div className="card p-4"><div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div><div className={`mt-1 text-xl font-bold tabular-nums ${c}`}>{value}</div>{sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}</div>
}

// ───────────── One member: every expense and payment ─────────────
type Line =
  | { kind: 'expense'; date: string; at: string; e: ExpenseNote }
  | { kind: 'payment'; date: string; at: string; p: TeamPayment }

/** self = the person looking at their own expenses (My expenses): no Back / Give money, "you" wording. */
export function MemberView({ member, onBack, onOpenExpense, onGive, refreshKey, onChanged, self = false }: {
  member: TeamRow; onBack?: () => void; onOpenExpense: (e: ExpenseNote) => void; onGive?: () => void; refreshKey: number; onChanged?: () => void; self?: boolean
}) {
  const { hasJob } = useAuth()
  const canGive = !self && hasJob('accounts', 'approver')
  const [m, setM] = useState<TeamRow>(member)
  const [ex, setEx] = useState<ExpenseNote[] | null>(null)
  const [pays, setPays] = useState<TeamPayment[]>([])
  const [show, setShow] = useState<'all' | 'expenses' | 'payments'>('all')
  const [status, setStatus] = useState('')

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('expense_notes').select('*').eq('submitted_by', member.user_id).order('expense_date', { ascending: false }).limit(1000),
      supabase.from('team_payments').select('*').eq('user_id', member.user_id).order('pay_date', { ascending: false }),
      supabase.from('team_expense_summary').select('*').eq('user_id', member.user_id).maybeSingle(),
    ])
    setEx((a.data as ExpenseNote[]) ?? []); setPays((b.data as TeamPayment[]) ?? [])
    if (c.data) { const r = c.data as TeamRow; setM({ ...r, approved: n(r.approved), own_approved: n(r.own_approved), company_approved: n(r.company_approved), pending: n(r.pending), given: n(r.given), balance: n(r.balance) }) }
  }, [member.user_id])
  useEffect(() => { load() }, [load, refreshKey])

  // Oldest first to work out the running balance, then newest first to show.
  const lines = useMemo(() => {
    const all: Line[] = [
      ...(ex ?? []).map((e) => ({ kind: 'expense' as const, date: e.expense_date, at: e.created_at, e })),
      ...pays.map((p) => ({ kind: 'payment' as const, date: p.pay_date, at: p.created_at, p })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at))
    let bal = 0
    const withBal = all.map((l) => {
      if (l.kind === 'expense' && l.e.status === 'approved' && l.e.paid_from === 'own') bal += n(l.e.amount)
      if (l.kind === 'payment') bal -= n(l.p.amount)
      return { ...l, bal }
    })
    return withBal.reverse()
  }, [ex, pays])
  const shown = lines.filter((l) => (show === 'all' || (show === 'expenses' ? l.kind === 'expense' : l.kind === 'payment'))
    && (!status || (l.kind === 'expense' && l.e.status === status)))

  async function del(p: TeamPayment) {
    if (!confirm(`Delete the ${inr(p.amount)} given on ${fmtDate(p.pay_date)}? It is removed from Cash Flow too.`)) return
    const { error } = await supabase.rpc('delete_team_payment', { p_id: p.id })
    if (error) alert(error.message); else { load(); onChanged?.() }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {!self && <button className="btn-ghost btn-sm" onClick={onBack}><ArrowLeft size={16} /> Team</button>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold">{self ? 'Your expenses' : m.name}</h2>
          <p className="text-sm text-slate-500">{self ? 'What you spent, what was paid to you, and your balance' : m.email}</p>
        </div>
        <BalanceChip balance={m.balance} big self={self} />
        {canGive && <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" onClick={onGive}><HandCoins size={17} /> Give money</button>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Approved expenses" value={inr(m.approved)} sub={`${m.approved_count} expense${m.approved_count === 1 ? '' : 's'}`} />
        <Stat label="Paid with company money" value={inr(m.company_approved)} sub="already in Cash Flow" />
        <Stat label={self ? 'Your own money spent' : 'Own money spent'} value={inr(m.own_approved)} tone="amber" />
        <Stat label={self ? 'Paid to you' : 'Money given'} value={inr(m.given)} tone="emerald" sub={m.last_given ? `last ${fmtDate(m.last_given)}` : undefined} />
        <Stat label={self ? (m.balance >= 0 ? 'Balance (to be paid to you)' : 'Advance with you') : m.balance >= 0 ? 'Still to pay' : 'Holding (advance)'} value={inr(Math.abs(m.balance))} tone={m.balance > 0.005 ? 'rose' : 'emerald'}
          sub={m.pending > 0 ? `+ ${inr(m.pending)} waiting approval` : undefined} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
          {([['all', 'Everything'], ['expenses', 'Expenses'], ['payments', self ? 'Paid to you' : 'Money given']] as const).map(([k, l]) => (
            <button key={k} onClick={() => { setShow(k); if (k === 'payments') setStatus('') }} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${show === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
          ))}
        </div>
        {show !== 'payments' && (
          <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option><option value="pending">Waiting</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option>
          </select>
        )}
      </div>

      {!ex ? <Spinner /> : !shown.length ? <Empty icon={<Banknote size={22} />} title="Nothing here yet" text={self ? 'Your expenses and the money paid to you will show here.' : `${m.name}'s expenses and payments will show here.`} /> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead><tr>
                <th className="th">Date</th><th className="th">Details</th><th className="th">Status</th>
                <th className="th text-right">Expense</th><th className="th text-right">{self ? 'Paid to you' : 'Given'}</th><th className="th text-right">Balance</th><th className="th w-10" />
              </tr></thead>
              <tbody>
                {shown.map((l) => l.kind === 'expense' ? (
                  <tr key={l.e.id} className={`cursor-pointer hover:bg-slate-50 ${l.e.status === 'rejected' || l.e.status === 'cancelled' ? 'text-slate-400' : ''}`} onClick={() => onOpenExpense(l.e)}>
                    <td className="td whitespace-nowrap">{fmtDate(l.e.expense_date)}</td>
                    <td className="td"><div className="font-medium">{l.e.title}{l.e.bill_path && <Camera size={13} className="ml-1.5 inline text-slate-400" />}</div>
                      <div className="text-xs text-slate-500"><span className="font-mono">{l.e.note_no}</span> · {l.e.category} · {l.e.method} · {l.e.paid_from === 'own' ? <b className="font-medium text-amber-700">own money</b> : 'company money'}</div></td>
                    <td className="td"><ExStatus s={l.e.status} /></td>
                    <td className={`td text-right font-semibold tabular-nums ${l.e.status === 'rejected' || l.e.status === 'cancelled' ? 'line-through' : ''}`}>{inr(l.e.amount)}</td>
                    <td className="td" />
                    <td className="td text-right text-sm tabular-nums text-slate-500">{l.e.status === 'approved' && l.e.paid_from === 'own' ? inr(l.bal) : ''}</td>
                    <td className="td" />
                  </tr>
                ) : (
                  <tr key={l.p.id} className="bg-emerald-50/40">
                    <td className="td whitespace-nowrap">{fmtDate(l.p.pay_date)}</td>
                    <td className="td"><div className="flex items-center gap-1.5 font-medium text-emerald-800"><HandCoins size={15} /> {l.p.legacy ? 'Settled when approved' : self ? 'Paid to you' : 'Money given'}</div>
                      <div className="text-xs text-slate-500">{l.p.method}{l.p.reference && ` · ${l.p.reference}`}{l.p.note && ` · ${l.p.note}`}{l.p.given_by_name && ` · by ${l.p.given_by_name}`}</div></td>
                    <td className="td"><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">{l.p.legacy ? 'Settled' : 'Cash Flow'}</span></td>
                    <td className="td" />
                    <td className="td text-right font-semibold tabular-nums text-emerald-700">− {inr(l.p.amount)}</td>
                    <td className="td text-right text-sm tabular-nums text-slate-500">{inr(l.bal)}</td>
                    <td className="td">{hasJob('admin') && !l.p.legacy && <button className="rounded p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600" title="Delete (also removed from Cash Flow)" onClick={() => del(l.p)}><Trash2 size={15} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="text-xs text-slate-500">Balance column: own-money expenses add to it, money given takes it down. Only approved own-money expenses count.</p>
    </div>
  )
}

function ExStatus({ s }: { s: ExpenseNote['status'] }) {
  const m = { pending: ['Waiting', 'bg-amber-100 text-amber-800'], approved: ['Approved', 'bg-emerald-100 text-emerald-700'], rejected: ['Rejected', 'bg-rose-100 text-rose-700'], cancelled: ['Cancelled', 'bg-slate-100 text-slate-500'] }[s]
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${m[1]}`}>{m[0]}</span>
}