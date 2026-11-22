// /home/claude/cargoflow/src/pages/PaymentNotes.tsx
import { useCallback, useEffect, useState } from 'react'
import { Ban, Camera, CircleCheck, CircleX, Clock, FileText, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, inr } from '../lib/charges'
import { compressImage, usePhotoUrls } from '../lib/photos'
import { CASH_OUT_CATEGORIES, PAYMENT_METHODS, type PaymentNote } from '../lib/types'
import { Spinner } from '../components/ui'
import { Drawer, Empty } from '../components/settings-ui'

const BUCKET = 'payment-notes'
const KIND: Record<PaymentNote['kind'], string> = { expense: 'Expense', reimbursement: 'Reimbursement', advance: 'Advance' }
const STATUS: Record<PaymentNote['status'], { label: string; cls: string; icon: typeof Clock }> = {
  pending: { label: 'Pending', cls: 'bg-amber-100 text-amber-800', icon: Clock },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-700', icon: CircleCheck },
  rejected: { label: 'Rejected', cls: 'bg-rose-100 text-rose-700', icon: CircleX },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500', icon: Ban },
}
function Badge({ s }: { s: PaymentNote['status'] }) {
  const { label, cls, icon: I } = STATUS[s]
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}><I size={13} />{label}</span>
}

function NewNote({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { profile } = useAuth()
  const [n, setN] = useState({ kind: 'expense' as PaymentNote['kind'], title: '', amount: '', category: '', needed_by: '', pay_to: '', description: '' })
  const [file, setFile] = useState<{ file: File; url: string } | null>(null)
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function submit() {
    if (!n.title || !(Number(n.amount) > 0) || !n.category) return setError('Title, amount and category are required')
    setBusy(true); setError('')
    try {
      let bill_path: string | null = null
      if (file) {
        bill_path = `${profile!.id}/${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from(BUCKET).upload(bill_path, await compressImage(file.file), { contentType: 'image/jpeg' })
        if (error) throw error
      }
      const { error } = await supabase.from('payment_notes').insert({
        ...n, amount: Number(n.amount), needed_by: n.needed_by || null, pay_to: n.pay_to || null, description: n.description || null, bill_path,
      })
      if (error) throw error
      onDone()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Drawer title="New payment note" subtitle="Ask for funds or a reimbursement. An approver verifies it, then it's added to cash flow." onClose={onClose}
      footer={<>{error && <span className="mr-auto text-sm text-red-600">{error}</span>}<button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Sending…' : 'Submit request'}</button></>}>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
        {(Object.keys(KIND) as PaymentNote['kind'][]).map((k) => (
          <button key={k} type="button" onClick={() => setN({ ...n, kind: k })}
            className={`rounded-lg py-2 text-sm font-medium ${n.kind === k ? 'bg-white text-ink shadow-sm' : 'text-slate-600'}`}>{KIND[k]}</button>
        ))}
      </div>
      <p className="-mt-2 text-xs text-slate-500">
        {n.kind === 'expense' && 'Money needed to pay for something (fuel, packaging, vendor…).'}
        {n.kind === 'reimbursement' && 'You already paid from your own pocket; ask to be paid back. Attach the bill.'}
        {n.kind === 'advance' && 'Money in advance for upcoming work or travel.'}
      </p>
      <label className="block"><span className="label">What is it for?</span><input className="input" value={n.title} onChange={(e) => setN({ ...n, title: e.target.value })} placeholder="e.g. Taxi to airport for docket handover" autoFocus /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="label">Amount (₹)</span><input className="input text-xl font-bold" type="number" min={0} value={n.amount} onChange={(e) => setN({ ...n, amount: e.target.value })} /></label>
        <label className="block"><span className="label">Needed by (optional)</span><input className="input" type="date" value={n.needed_by} onChange={(e) => setN({ ...n, needed_by: e.target.value })} /></label>
      </div>
      <div>
        <span className="label">Category</span>
        <div className="flex flex-wrap gap-1.5">
          {CASH_OUT_CATEGORIES.map((c) => (
            <button key={c} type="button" onClick={() => setN({ ...n, category: c })}
              className={`rounded-full border px-3 py-1 text-sm ${n.category === c ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 hover:border-slate-400'}`}>{c}</button>
          ))}
        </div>
      </div>
      <label className="block"><span className="label">Pay to (optional)</span><input className="input" value={n.pay_to} onChange={(e) => setN({ ...n, pay_to: e.target.value })} placeholder={n.kind === 'reimbursement' ? 'Leave blank to pay yourself' : 'Vendor / person'} /></label>
      <label className="block"><span className="label">Details</span><textarea className="input" rows={3} value={n.description} onChange={(e) => setN({ ...n, description: e.target.value })} /></label>
      <div>
        <span className="label">Bill / receipt photo (optional)</span>
        {file ? (
          <div className="relative inline-block"><img src={file.url} className="h-32 rounded-lg border object-cover" />
            <button className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white" onClick={() => setFile(null)}><X size={14} /></button></div>
        ) : (
          <label className="flex h-24 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-sm text-slate-500 hover:border-brand-500">
            <Camera size={20} /> Add photo
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile({ file: f, url: URL.createObjectURL(f) }) }} />
          </label>
        )}
      </div>
    </Drawer>
  )
}

function NoteDrawer({ note, onClose, onDone }: { note: PaymentNote; onClose: () => void; onDone: () => void }) {
  const { profile, hasJob } = useAuth()
  const urls = usePhotoUrls(note.bill_path ? [note.bill_path] : [], BUCKET)
  const [method, setMethod] = useState('UPI'); const [reference, setReference] = useState(''); const [remark, setRemark] = useState('')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const mine = note.requested_by === profile?.id
  const canReview = hasJob('approver', 'accounts') && note.status === 'pending' && (!mine || hasJob('admin'))

  async function review(approve: boolean) {
    if (!approve && !remark) return setError('Add a reason for rejecting')
    setBusy(true); setError('')
    const { error } = await supabase.rpc('review_payment_note', { p_id: note.id, p_approve: approve, p_note: remark || null, p_method: method, p_reference: reference || null })
    setBusy(false); if (error) setError(error.message); else onDone()
  }
  async function cancel() {
    if (!confirm('Cancel this request?')) return
    const { error } = await supabase.from('payment_notes').update({ status: 'cancelled' }).eq('id', note.id)
    if (error) setError(error.message); else onDone()
  }

  return (
    <Drawer title={note.note_no} subtitle={`${KIND[note.kind]} · requested by ${note.requester_name ?? '—'}`} onClose={onClose}
      footer={canReview ? <>
        {error && <span className="mr-auto text-sm text-red-600">{error}</span>}
        <button className="btn-ghost text-rose-600" disabled={busy} onClick={() => review(false)}><CircleX size={17} /> Reject</button>
        <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={() => review(true)}><CircleCheck size={17} /> Verify & add to cash flow</button>
      </> : mine && note.status === 'pending' ? <>
        {error && <span className="mr-auto text-sm text-red-600">{error}</span>}
        <button className="btn-ghost text-rose-600" onClick={cancel}>Cancel request</button>
      </> : undefined}>
      <div className="flex items-start justify-between">
        <div><div className="text-lg font-semibold">{note.title}</div><div className="text-sm text-slate-500">{note.category}{note.pay_to && ` · pay to ${note.pay_to}`}</div></div>
        <Badge s={note.status} />
      </div>
      <div className="rounded-xl bg-slate-50 p-4 text-center"><div className="text-xs uppercase text-slate-500">Amount</div><div className="text-3xl font-bold">{inr(note.amount)}</div>
        {note.needed_by && <div className="text-xs text-slate-500">needed by {fmtDate(note.needed_by)}</div>}</div>
      {note.description && <p className="whitespace-pre-line text-sm text-slate-700">{note.description}</p>}
      {note.bill_path && urls[note.bill_path] && <a href={urls[note.bill_path]} target="_blank" rel="noreferrer"><img src={urls[note.bill_path]} className="max-h-64 rounded-lg border object-contain" /></a>}

      <ol className="relative ml-2 border-l-2 border-slate-200 text-sm">
        <li className="mb-4 ml-5"><span className="absolute -left-[7px] mt-1 h-3 w-3 rounded-full bg-slate-400" />Requested by <b>{note.requester_name}</b><div className="text-xs text-slate-500">{fmtDateTime(note.created_at)}</div></li>
        {note.reviewed_at && (
          <li className="ml-5"><span className={`absolute -left-[7px] mt-1 h-3 w-3 rounded-full ${note.status === 'approved' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
            {note.status === 'approved' ? 'Verified' : 'Rejected'} by <b>{note.reviewer_name}</b>
            <div className="text-xs text-slate-500">{fmtDateTime(note.reviewed_at)}{note.paid_method && ` · paid via ${note.paid_method}`}{note.paid_reference && ` (${note.paid_reference})`}</div>
            {note.review_note && <div className="mt-1 text-slate-600">“{note.review_note}”</div>}
            {note.status === 'approved' && <div className="mt-1 text-xs text-emerald-700">Added to cash flow as an expense.</div>}
          </li>
        )}
      </ol>

      {canReview && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="text-sm font-semibold">Verify</div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Paid via</span><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Reference / UTR</span><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></label>
          </div>
          <label className="block"><span className="label">Remark (required to reject)</span><input className="input" value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
        </div>
      )}
      {mine && note.status === 'pending' && !canReview && <p className="text-xs text-slate-500">Someone with the “Approve Payment Notes” permission will verify this.</p>}
    </Drawer>
  )
}

export default function PaymentNotes() {
  const { hasJob, profile } = useAuth()
  const approver = hasJob('approver', 'accounts')
  const [tab, setTab] = useState<'verify' | 'mine' | 'all'>(approver ? 'verify' : 'mine')
  const [rows, setRows] = useState<PaymentNote[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<PaymentNote | null>(null)

  const load = useCallback(async () => {
    let qb = supabase.from('payment_notes').select('*').order('created_at', { ascending: false }).limit(300)
    if (tab === 'mine') qb = qb.eq('requested_by', profile!.id)
    if (tab === 'verify') qb = qb.eq('status', 'pending')
    const { data } = await qb
    setRows((data as PaymentNote[]) ?? [])
  }, [tab, profile])
  useEffect(() => { load() }, [load])

  const total = (rows ?? []).reduce((a, r) => a + Number(r.amount), 0)
  const tabs = [
    ...(approver ? [{ k: 'verify' as const, l: 'To verify' }] : []),
    { k: 'mine' as const, l: 'My requests' },
    ...(approver ? [{ k: 'all' as const, l: 'All notes' }] : []),
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Payment notes</h1><p className="text-sm text-slate-500">Requests for expense funds, reimbursements and advances. Verified notes go to cash flow automatically.</p></div>
        <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={17} /> New request</button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map(({ k, l }) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
          ))}
        </div>
        {rows && rows.length > 0 && <span className="text-sm text-slate-500">{rows.length} note{rows.length === 1 ? '' : 's'} · {inr(total)}</span>}
      </div>

      {!rows ? <Spinner /> : !rows.length ? (
        <Empty icon={<FileText size={22} />} title={tab === 'verify' ? 'Nothing waiting for verification' : 'No payment notes yet'}
          text={tab === 'verify' ? 'New requests from your team will show up here.' : 'Need money for an expense, or paid something yourself? Raise a payment note.'}
          action={tab !== 'verify' ? <button className="btn-primary btn-sm" onClick={() => setCreating(true)}><Plus size={16} /> New request</button> : undefined} />
      ) : (
        <div className="card divide-y divide-slate-100 overflow-hidden">
          {rows.map((r) => (
            <button key={r.id} onClick={() => setOpen(r)} className="flex w-full flex-wrap items-center gap-4 px-5 py-4 text-left hover:bg-slate-50">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 font-semibold text-brand-700">{(r.requester_name ?? '?').slice(0, 1).toUpperCase()}</div>
              <div className="min-w-[200px] flex-1">
                <div className="font-medium">{r.title}</div>
                <div className="text-xs text-slate-500"><span className="font-mono">{r.note_no}</span> · {KIND[r.kind]} · {r.category} · {r.requester_name} · {fmtDate(r.created_at)}</div>
              </div>
              {r.needed_by && r.status === 'pending' && <span className="text-xs text-slate-500">needed by {fmtDate(r.needed_by)}</span>}
              <div className="w-28 text-right text-lg font-bold">{inr(r.amount)}</div>
              <div className="w-28 text-right"><Badge s={r.status} /></div>
            </button>
          ))}
        </div>
      )}
      {creating && <NewNote onClose={() => setCreating(false)} onDone={() => { setCreating(false); setTab('mine'); load() }} />}
      {open && <NoteDrawer note={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load() }} />}
    </div>
  )
}