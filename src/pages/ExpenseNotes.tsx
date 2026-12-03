// /home/claude/cargoflow/src/pages/ExpenseNotes.tsx
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, Camera, CircleCheck, CircleX, Clock, Download, Plus, ReceiptText, Search, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, inr } from '../lib/charges'
import { compressImage, usePhotoUrls } from '../lib/photos'
import { CASH_OUT_CATEGORIES, PAYMENT_METHODS, type ExpenseNote } from '../lib/types'
import { Spinner } from '../components/ui'
import { Drawer, Empty } from '../components/settings-ui'

const BUCKET = 'expense-notes'
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
const STATUS: Record<ExpenseNote['status'], { label: string; cls: string; icon: typeof Clock }> = {
  pending: { label: 'Waiting', cls: 'bg-amber-100 text-amber-800', icon: Clock },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-700', icon: CircleCheck },
  rejected: { label: 'Rejected', cls: 'bg-rose-100 text-rose-700', icon: CircleX },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500', icon: Ban },
}
function Badge({ s }: { s: ExpenseNote['status'] }) {
  const { label, cls, icon: I } = STATUS[s]
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}><I size={13} />{label}</span>
}

async function uploadBill(userId: string, f: File) {
  const path = `${userId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, await compressImage(f), { contentType: 'image/jpeg' })
  if (error) throw error
  return path
}

// ───────────── Add one or more expenses ─────────────
type Line = { key: string; expense_date: string; title: string; category: string; amount: string; vendor: string; file: { file: File; url: string } | null }
const newLine = (date = today()): Line => ({ key: crypto.randomUUID(), expense_date: date, title: '', category: '', amount: '', vendor: '', file: null })

function AddExpenses({ onClose, onDone }: { onClose: () => void; onDone: (n: number) => void }) {
  const { profile } = useAuth()
  const [lines, setLines] = useState<Line[]>([newLine()])
  const [method, setMethod] = useState('Cash')
  const [paidFrom, setPaidFrom] = useState<'company' | 'own'>('company')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const set = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const total = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0)

  async function submit() {
    const bad = lines.findIndex((l) => !l.title.trim() || !(Number(l.amount) > 0) || !l.category || !l.expense_date)
    if (bad >= 0) return setError(`Expense ${bad + 1}: fill in date, what it was for, category and amount`)
    setBusy(true); setError('')
    try {
      const rows = []
      for (const l of lines) {
        rows.push({
          expense_date: l.expense_date, title: l.title.trim(), category: l.category, amount: Number(l.amount),
          vendor: l.vendor.trim() || null, method, paid_from: paidFrom, description: description.trim() || null,
          bill_path: l.file ? await uploadBill(profile!.id, l.file.file) : null,
        })
      }
      const { error } = await supabase.from('expense_notes').insert(rows)
      if (error) throw error
      onDone(rows.length)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Drawer title="Add expenses" subtitle="Note what you spent. An admin approves it, then it's added to Cash Flow." onClose={onClose} width="max-w-2xl"
      footer={<>{error && <span className="mr-auto text-sm text-red-600">{error}</span>}
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Sending…' : `Submit ${lines.length > 1 ? `${lines.length} expenses · ` : ''}${inr(total)}`}</button></>}>
      {lines.map((l, i) => (
        <div key={l.key} className="space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Expense {i + 1}</span>
            {lines.length > 1 && <button className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={16} /></button>}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_2fr]">
            <label className="block"><span className="label">Date</span><input className="input" type="date" max={today()} value={l.expense_date} onChange={(e) => set(i, { expense_date: e.target.value })} /></label>
            <label className="block"><span className="label">Amount (₹)</span><input className="input text-lg font-bold" type="number" min={0} step="0.01" inputMode="decimal" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} /></label>
          </div>
          <label className="block"><span className="label">What was it for?</span><input className="input" value={l.title} autoFocus={i === lines.length - 1} placeholder="e.g. Taxi to airport for docket handover" onChange={(e) => set(i, { title: e.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Category</span>
              <select className="input" value={l.category} onChange={(e) => set(i, { category: e.target.value })}>
                <option value="">Choose…</option>{CASH_OUT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select></label>
            <label className="block"><span className="label">Paid to (optional)</span><input className="input" value={l.vendor} placeholder="Shop / person" onChange={(e) => set(i, { vendor: e.target.value })} /></label>
          </div>
          {l.file ? (
            <div className="relative inline-block"><img src={l.file.url} className="h-20 rounded-lg border object-cover" />
              <button className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white" onClick={() => set(i, { file: null })}><X size={13} /></button></div>
          ) : (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 hover:border-brand-500 hover:text-brand-700">
              <Camera size={17} /> Bill photo (optional)
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) set(i, { file: { file: f, url: URL.createObjectURL(f) } }); e.target.value = '' }} />
            </label>
          )}
        </div>
      ))}
      <button className="btn-ghost w-full border-dashed" onClick={() => setLines([...lines, newLine(lines[lines.length - 1]?.expense_date)])}><Plus size={16} /> Add another expense</button>

      <div className="space-y-3 rounded-xl bg-slate-50 p-3 sm:p-4">
        <div>
          <span className="label">Whose money?</span>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
            {([['company', 'Company cash / account'], ['own', 'My own money (pay me back)']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setPaidFrom(k)} className={`rounded-lg px-2 py-2 text-sm font-medium ${paidFrom === k ? 'bg-brand-600 text-white' : 'text-slate-600'}`}>{l}</button>
            ))}
          </div>
        </div>
        <label className="block"><span className="label">Paid via</span>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label className="block"><span className="label">Note for the admin (optional)</span><textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      </div>
    </Drawer>
  )
}

// ───────────── One expense: view, edit (while waiting), approve/reject ─────────────
function ExpenseDrawer({ note, onClose, onDone }: { note: ExpenseNote; onClose: () => void; onDone: () => void }) {
  const { profile, hasJob } = useAuth()
  const urls = usePhotoUrls(note.bill_path ? [note.bill_path] : [], BUCKET)
  const mine = note.submitted_by === profile?.id
  const canReview = hasJob('approver', 'accounts') && note.status === 'pending' && (!mine || hasJob('admin'))
  const canEdit = mine && note.status === 'pending'
  const [e, setE] = useState({ expense_date: note.expense_date, title: note.title, category: note.category, amount: String(note.amount), vendor: note.vendor ?? '', method: note.method, paid_from: note.paid_from, description: note.description ?? '' })
  const [remark, setRemark] = useState('')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const changed = canEdit && (e.expense_date !== note.expense_date || e.title !== note.title || e.category !== note.category || Number(e.amount) !== Number(note.amount)
    || e.vendor !== (note.vendor ?? '') || e.method !== note.method || e.paid_from !== note.paid_from || e.description !== (note.description ?? ''))

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError('')
    const { error } = await fn()
    setBusy(false); if (error) setError(error.message); else onDone()
  }
  const review = (approve: boolean) => {
    if (!approve && !remark.trim()) return setError('Write a reason for rejecting')
    run(() => supabase.rpc('review_expense_notes', { p_ids: [note.id], p_approve: approve, p_note: remark || null }))
  }
  const save = () => {
    if (!e.title.trim() || !(Number(e.amount) > 0)) return setError('What it was for and the amount are required')
    run(() => supabase.from('expense_notes').update({ ...e, title: e.title.trim(), amount: Number(e.amount), vendor: e.vendor.trim() || null, description: e.description.trim() || null }).eq('id', note.id))
  }
  const cancel = () => { if (confirm('Cancel this expense note?')) run(() => supabase.from('expense_notes').update({ status: 'cancelled' }).eq('id', note.id)) }

  return (
    <Drawer title={note.note_no} subtitle={`Added by ${note.submitter_name ?? '—'} · ${fmtDateTime(note.created_at)}`} onClose={onClose}
      footer={canReview ? <>
        {error && <span className="mr-auto text-sm text-red-600">{error}</span>}
        <button className="btn-ghost text-rose-600" disabled={busy} onClick={() => review(false)}><CircleX size={17} /> Reject</button>
        <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={() => review(true)}><CircleCheck size={17} /> Approve → Cash Flow</button>
      </> : canEdit ? <>
        {error && <span className="mr-auto text-sm text-red-600">{error}</span>}
        <button className="btn-ghost text-rose-600" disabled={busy} onClick={cancel}>Cancel note</button>
        <button className="btn-primary" disabled={busy || !changed} onClick={save}>Save changes</button>
      </> : undefined}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><div className="text-lg font-semibold">{note.title}</div>
          <div className="text-sm text-slate-500">{note.category}{note.vendor && ` · paid to ${note.vendor}`}</div></div>
        <Badge s={note.status} />
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
        <div><div className="text-xs uppercase text-slate-500">Amount</div><div className="text-2xl font-bold">{inr(note.amount)}</div></div>
        <div><div className="text-xs uppercase text-slate-500">Spent on</div><div className="font-semibold">{fmtDate(note.expense_date)}</div>
          <div className="text-xs text-slate-500">{note.method} · {note.paid_from === 'own' ? <b className="text-amber-700">own money, pay back</b> : 'company money'}</div></div>
      </div>
      {note.description && !canEdit && <p className="whitespace-pre-line text-sm text-slate-700">{note.description}</p>}
      {note.bill_path && urls[note.bill_path] && <a href={urls[note.bill_path]} target="_blank" rel="noreferrer"><img src={urls[note.bill_path]} className="max-h-64 rounded-lg border object-contain" /></a>}

      {canEdit && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="text-sm font-semibold">Edit (until it's approved)</div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Date</span><input className="input" type="date" max={today()} value={e.expense_date} onChange={(x) => setE({ ...e, expense_date: x.target.value })} /></label>
            <label className="block"><span className="label">Amount (₹)</span><input className="input font-bold" type="number" min={0} step="0.01" value={e.amount} onChange={(x) => setE({ ...e, amount: x.target.value })} /></label>
          </div>
          <label className="block"><span className="label">What was it for?</span><input className="input" value={e.title} onChange={(x) => setE({ ...e, title: x.target.value })} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Category</span><select className="input" value={e.category} onChange={(x) => setE({ ...e, category: x.target.value })}>{CASH_OUT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="block"><span className="label">Paid via</span><select className="input" value={e.method} onChange={(x) => setE({ ...e, method: x.target.value })}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Paid to</span><input className="input" value={e.vendor} onChange={(x) => setE({ ...e, vendor: x.target.value })} /></label>
            <label className="block"><span className="label">Whose money</span><select className="input" value={e.paid_from} onChange={(x) => setE({ ...e, paid_from: x.target.value as 'company' | 'own' })}><option value="company">Company</option><option value="own">My own (pay back)</option></select></label>
          </div>
          <label className="block"><span className="label">Note</span><textarea className="input" rows={2} value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} /></label>
        </div>
      )}

      {note.reviewed_at && (
        <div className={`rounded-xl p-3 text-sm ${note.status === 'approved' ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
          {note.status === 'approved' ? 'Approved' : 'Rejected'} by <b>{note.reviewer_name}</b> · {fmtDateTime(note.reviewed_at)}
          {note.review_note && <div className="mt-1">“{note.review_note}”</div>}
          {note.status === 'approved' && <div className="mt-1 text-xs">Added to Cash Flow as money out.</div>}
        </div>
      )}
      {canReview && <label className="block"><span className="label">Remark (needed to reject)</span><input className="input" value={remark} onChange={(x) => setRemark(x.target.value)} /></label>}
      {mine && note.status === 'pending' && !canReview && <p className="text-xs text-slate-500">An admin will check and approve this.</p>}
    </Drawer>
  )
}

// ───────────── Page ─────────────
type Tab = 'review' | 'mine' | 'all'
export default function ExpenseNotes() {
  const { hasJob, profile } = useAuth()
  const approver = hasJob('approver', 'accounts')
  const [tab, setTab] = useState<Tab>(approver ? 'review' : 'mine')
  const [rows, setRows] = useState<ExpenseNote[] | null>(null)
  const [q, setQ] = useState(''); const [who, setWho] = useState(''); const [status, setStatus] = useState('')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<ExpenseNote | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)

  const load = useCallback(async () => {
    let qb = supabase.from('expense_notes').select('*').order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)
    if (tab === 'mine') qb = qb.eq('submitted_by', profile!.id)
    if (tab === 'review') qb = qb.eq('status', 'pending')
    const { data } = await qb
    setRows((data as ExpenseNote[]) ?? []); setSel(new Set())
  }, [tab, profile])
  useEffect(() => { setRows(null); load() }, [load])

  const people = useMemo(() => [...new Set((rows ?? []).map((r) => r.submitter_name ?? '—'))].sort(), [rows])
  const shown = useMemo(() => (rows ?? []).filter((r) => (!who || (r.submitter_name ?? '—') === who) && (!status || r.status === status)
    && (!q || `${r.title} ${r.category} ${r.vendor ?? ''} ${r.note_no} ${r.submitter_name ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [rows, who, status, q])
  const total = shown.reduce((a, r) => a + Number(r.amount), 0)
  const selectable = (r: ExpenseNote) => approver && r.status === 'pending' && (r.submitted_by !== profile?.id || hasJob('admin'))
  const selRows = shown.filter((r) => sel.has(r.id))
  const selTotal = selRows.reduce((a, r) => a + Number(r.amount), 0)
  const allSel = shown.filter(selectable).length > 0 && shown.filter(selectable).every((r) => sel.has(r.id))
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function bulk(approve: boolean) {
    let note: string | null = null
    if (!approve) { note = prompt(`Reason for rejecting ${selRows.length} expense(s)?`); if (!note?.trim()) return }
    else if (!confirm(`Approve ${selRows.length} expense(s) for ${inr(selTotal)}? They will be added to Cash Flow.`)) return
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('review_expense_notes', { p_ids: selRows.map((r) => r.id), p_approve: approve, p_note: note })
    setBusy(false)
    if (error) setMsg({ text: error.message, ok: false }); else { setMsg({ text: `${selRows.length} expense(s) ${approve ? 'approved and added to Cash Flow' : 'rejected'}.`, ok: true }); load() }
  }

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Date,Note no,Added by,What for,Category,Amount,Paid via,Whose money,Paid to,Status,Approved/rejected by,Remark',
      ...shown.map((r) => [r.expense_date, r.note_no, r.submitter_name, r.title, r.category, r.amount, r.method, r.paid_from === 'own' ? 'Own (pay back)' : 'Company', r.vendor, STATUS[r.status].label, r.reviewer_name, r.review_note].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `expenses-${today()}.csv`; a.click()
  }

  const tabs: { k: Tab; l: string }[] = [
    ...(approver ? [{ k: 'review' as const, l: 'To approve' }] : []),
    { k: 'mine', l: 'My expenses' },
    ...(approver ? [{ k: 'all' as const, l: 'All expenses' }] : []),
  ]

  return (
    <div className="space-y-4 pb-24 lg:space-y-5 lg:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Expense notes</h1>
          <p className="text-sm text-slate-500">Note down money you've spent for work. {approver ? 'Approve them here; approved expenses go to Cash Flow.' : 'An admin approves them, then they go to Cash Flow.'}</p>
        </div>
        <button className="btn-primary hidden sm:inline-flex" onClick={() => setAdding(true)}><Plus size={17} /> Add expenses</button>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map(({ k, l }) => (
            <button key={k} onClick={() => { setTab(k); setStatus('') }} className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium ${tab === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search expenses" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {approver && tab !== 'mine' && people.length > 1 && (
          <select className="input w-auto" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p}>{p}</option>)}</select>
        )}
        {tab !== 'review' && (
          <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        )}
        {shown.length > 0 && <span className="ml-auto text-sm text-slate-500">{shown.length} · <b className="text-ink">{inr(total)}</b></span>}
        {shown.length > 0 && <button className="btn-ghost btn-sm" onClick={exportCsv} title="Download CSV"><Download size={15} /> CSV</button>}
      </div>

      {msg && <p className={`flex items-start justify-between gap-3 rounded-lg p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}<button onClick={() => setMsg(null)}><X size={15} /></button></p>}

      {!rows ? <Spinner /> : !shown.length ? (
        <Empty icon={<ReceiptText size={22} />} title={tab === 'review' ? 'Nothing waiting for approval' : 'No expenses yet'}
          text={tab === 'review' ? 'Expenses your team adds will show up here.' : 'Spent money on fuel, taxi, packaging…? Add it here.'}
          action={tab !== 'review' ? <button className="btn-primary btn-sm" onClick={() => setAdding(true)}><Plus size={16} /> Add expenses</button> : undefined} />
      ) : (<>
        {/* Desktop table */}
        <div className="card hidden overflow-hidden lg:block">
          <table className="w-full">
            <thead><tr>
              {approver && <th className="th w-10"><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(shown.filter(selectable).map((r) => r.id)))} /></th>}
              <th className="th">Date</th><th className="th">What for</th><th className="th">Added by</th><th className="th">Paid</th><th className="th text-right">Amount</th><th className="th">Status</th>
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={`cursor-pointer hover:bg-slate-50 ${sel.has(r.id) ? 'bg-brand-50/60' : ''}`} onClick={() => setOpen(r)}>
                  {approver && <td className="td" onClick={(e) => e.stopPropagation()}>{selectable(r) && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}</td>}
                  <td className="td whitespace-nowrap">{fmtDate(r.expense_date)}</td>
                  <td className="td"><div className="font-medium">{r.title}{r.bill_path && <Camera size={13} className="ml-1.5 inline text-slate-400" />}</div>
                    <div className="text-xs text-slate-500"><span className="font-mono">{r.note_no}</span> · {r.category}{r.vendor && ` · ${r.vendor}`}</div></td>
                  <td className="td">{r.submitter_name}</td>
                  <td className="td text-sm">{r.method}{r.paid_from === 'own' && <div className="text-xs font-medium text-amber-700">own money</div>}</td>
                  <td className="td text-right text-base font-bold tabular-nums">{inr(r.amount)}</td>
                  <td className="td"><Badge s={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Phone cards */}
        <div className="space-y-2 lg:hidden">
          {shown.map((r) => (
            <div key={r.id} className={`card flex items-start gap-3 p-3 ${sel.has(r.id) ? 'ring-2 ring-brand-500' : ''}`}>
              {approver && selectable(r) && <input type="checkbox" className="mt-1 h-5 w-5" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(r)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 font-medium">{r.title}</div>
                  <div className="shrink-0 font-bold tabular-nums">{inr(r.amount)}</div>
                </div>
                <div className="mt-0.5 text-xs text-slate-500">{fmtDate(r.expense_date)} · {r.category} · {r.submitter_name}</div>
                <div className="mt-1.5 flex items-center gap-2"><Badge s={r.status} />{r.paid_from === 'own' && <span className="text-xs font-medium text-amber-700">own money</span>}</div>
              </button>
            </div>
          ))}
        </div>
      </>)}

      {/* Bulk approve bar */}
      {selRows.length > 0 && (
        <div className="fixed inset-x-3 bottom-20 z-30 flex flex-wrap items-center gap-2 rounded-2xl bg-ink p-3 text-white shadow-xl lg:bottom-6 lg:left-auto lg:right-8 lg:inset-x-auto">
          <span className="mr-auto text-sm">{selRows.length} selected · <b>{inr(selTotal)}</b></span>
          <button className="btn-sm rounded-lg px-3 text-sm text-white/80 hover:bg-white/10" onClick={() => setSel(new Set())}>Clear</button>
          <button className="btn btn-sm bg-rose-500 text-white hover:bg-rose-600" disabled={busy} onClick={() => bulk(false)}><CircleX size={15} /> Reject</button>
          <button className="btn btn-sm bg-emerald-500 text-white hover:bg-emerald-600" disabled={busy} onClick={() => bulk(true)}><CircleCheck size={15} /> Approve</button>
        </div>
      )}

      {/* Phone add button */}
      {!selRows.length && <button className="btn-primary fixed bottom-20 right-4 z-30 h-12 rounded-full px-5 shadow-lg sm:hidden" onClick={() => setAdding(true)}><Plus size={18} /> Add</button>}

      {adding && <AddExpenses onClose={() => setAdding(false)} onDone={(n) => { setAdding(false); setMsg({ text: `${n} expense(s) sent for approval.`, ok: true }); if (tab !== 'mine' && !approver) setTab('mine'); else load() }} />}
      {open && <ExpenseDrawer note={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load() }} />}
    </div>
  )
}