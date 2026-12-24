// /home/claude/merge/src/components/NotificationBell.tsx
// Bell next to the profile menu. Shows what needs attention, depending on the person's jobs:
//  · new bookings customers made on the website        (admin, booking, quick booking, operations)
//  · payments received online through Razorpay          (admin, accounts, cash flow)
//  · expense notes waiting for approval                 (admin, approver, accounts)
//  · open errors and crashes                            (admin, activity log)
// "Read" is remembered per person on this device. Refreshes every minute and when the window gets focus.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, Bug, CheckCheck, Globe, IndianRupee, ReceiptText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { inr } from '../lib/charges'
import { ago } from '../pages/ActivityLog'

type Kind = 'web' | 'paid' | 'expense' | 'error'
type Note = { key: string; kind: Kind; at: string; title: string; body: string; to: string }
const KIND: Record<Kind, { icon: typeof Bell; tone: string; label: string }> = {
  web: { icon: Globe, tone: 'bg-sky-100 text-sky-700', label: 'Online booking' },
  paid: { icon: IndianRupee, tone: 'bg-emerald-100 text-emerald-700', label: 'Paid online' },
  expense: { icon: ReceiptText, tone: 'bg-amber-100 text-amber-800', label: 'Expense to approve' },
  error: { icon: Bug, tone: 'bg-red-100 text-red-700', label: 'Error' },
}
const WEEK = () => new Date(Date.now() - 7 * 864e5).toISOString()

export default function NotificationBell() {
  const { profile, hasJob } = useAuth()
  const nav = useNavigate()
  const key = `mateng.notesSeen.${profile?.id ?? 'me'}`
  const [seen, setSeen] = useState<number>(() => { try { return Number(localStorage.getItem(key)) || Date.now() - 864e5 } catch { return 0 } })
  const [notes, setNotes] = useState<Note[]>([])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const want = {
    web: hasJob('admin', 'booking', 'quick_booking', 'operations'),
    paid: hasJob('admin', 'accounts', 'cashflow'),
    expense: hasJob('admin', 'approver'), // only approvers get "expense to approve" alerts
    error: hasJob('admin', 'audit'),
  }

  const load = useCallback(async () => {
    const jobs: Promise<Note[]>[] = []
    if (want.web) jobs.push(Promise.resolve(supabase.from('shipments')
      .select('id, awb_number, sender_name, sender_city, receiver_city, created_at').eq('booked_via', 'web').gte('created_at', WEEK())
      .order('created_at', { ascending: false }).limit(15)).then(({ data }) => ((data ?? []) as { id: string; awb_number: string; sender_name: string; sender_city: string | null; receiver_city: string | null; created_at: string }[])
      .map((s) => ({ key: `web:${s.id}`, kind: 'web' as const, at: s.created_at, title: `${s.sender_name} booked online`, body: `AWB ${s.awb_number}${s.sender_city || s.receiver_city ? ` · ${s.sender_city ?? '?'} → ${s.receiver_city ?? '?'}` : ''}`, to: `/shipments/${s.id}` }))))
    if (want.paid) jobs.push(Promise.resolve(supabase.from('payments')
      .select('id, shipment_id, amount, created_at, notes').eq('method', 'Razorpay').gte('created_at', WEEK())
      .order('created_at', { ascending: false }).limit(15)).then(({ data }) => ((data ?? []) as { id: string; shipment_id: string | null; amount: number; created_at: string; notes: string | null }[])
      .map((p) => ({ key: `paid:${p.id}`, kind: 'paid' as const, at: p.created_at, title: `${inr(p.amount)} received online`, body: p.notes?.replace(/^Paid online via /, 'Via ') ?? 'Razorpay', to: p.shipment_id ? `/shipments/${p.shipment_id}` : '/cashflow' }))))
    if (want.expense) jobs.push(Promise.resolve(supabase.from('expense_notes')
      .select('id, note_no, title, amount, created_at').eq('status', 'pending')
      .order('created_at', { ascending: false }).limit(10)).then(({ data }) => ((data ?? []) as { id: string; note_no: string; title: string; amount: number; created_at: string }[])
      .map((x) => ({ key: `exp:${x.id}`, kind: 'expense' as const, at: x.created_at, title: `Expense ${inr(x.amount)} to approve`, body: `${x.note_no} · ${x.title}`, to: '/expense-notes' }))))
    if (want.error) jobs.push(Promise.resolve(supabase.from('error_logs')
      .select('id, message, count, last_seen, source').eq('resolved', false)
      .order('last_seen', { ascending: false }).limit(10)).then(({ data }) => ((data ?? []) as { id: number; message: string; count: number; last_seen: string; source: string }[])
      .map((e) => ({ key: `err:${e.id}:${e.count}`, kind: 'error' as const, at: e.last_seen, title: e.message, body: `${e.count}× · ${e.source === 'edge' ? 'Payment function' : e.source === 'api' ? 'Server / API' : 'App'}`, to: '/activity?tab=errors' }))))
    const all = (await Promise.all(jobs.map((j) => j.catch(() => [] as Note[])))).flat()
    setNotes(all.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30))
  }, [want.web, want.paid, want.expense, want.error]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!profile) return
    load()
    const t = setInterval(load, 60_000)
    const f = () => load()
    addEventListener('focus', f)
    return () => { clearInterval(t); removeEventListener('focus', f) }
  }, [profile, load])

  useEffect(() => {
    const c = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close() }
    document.addEventListener('mousedown', c)
    return () => document.removeEventListener('mousedown', c)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  const unread = notes.filter((n) => new Date(n.at).getTime() > seen)
  const markRead = () => { const now = Date.now(); setSeen(now); try { localStorage.setItem(key, String(now)) } catch { /* ignore */ } }
  const close = () => { if (open) { setOpen(false); if (unread.length) markRead() } }

  if (!Object.values(want).some(Boolean)) return null
  const fresh = notes.filter((n) => new Date(n.at).getTime() > seen)
  const older = notes.filter((n) => new Date(n.at).getTime() <= seen)

  const Item = ({ n, isNew }: { n: Note; isNew: boolean }) => {
    const K = KIND[n.kind]
    return (
      <button onClick={() => { setOpen(false); markRead(); nav(n.to) }} className={`flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 ${isNew ? 'bg-brand-50/40' : ''}`}>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${K.tone}`}><K.icon size={15} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium leading-snug">{n.title}</span>
          <span className="block truncate text-xs text-slate-500">{n.body}</span>
          <span className="text-[11px] text-slate-400">{K.label} · {ago(n.at)}</span>
        </span>
        {isNew && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600" />}
      </button>
    )
  }

  return (
    <div ref={ref} className="relative shrink-0">
      <button onClick={() => (open ? close() : (setOpen(true), load()))} title="Notifications"
        className={`relative grid h-10 w-10 place-items-center rounded-xl transition hover:bg-slate-100 ${open ? 'bg-slate-100' : ''}`}>
        <Bell size={20} className={unread.length ? 'text-ink' : 'text-slate-500'} />
        {unread.length > 0 && (
          <span className="absolute right-1 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="font-semibold">Notifications</div>
            {unread.length > 0 && <button onClick={markRead} className="flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"><CheckCheck size={14} /> Mark all read</button>}
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            {!notes.length ? (
              <div className="px-6 py-10 text-center">
                <Bell className="mx-auto text-slate-300" size={28} />
                <div className="mt-2 text-sm font-medium">You're all caught up</div>
                <div className="text-xs text-slate-500">Online bookings, online payments{want.expense ? ', expenses to approve' : ''}{want.error ? ' and errors' : ''} show up here.</div>
              </div>
            ) : <>
              {fresh.length > 0 && <div className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">New</div>}
              {fresh.map((n) => <Item key={n.key} n={n} isNew />)}
              {older.length > 0 && <div className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Earlier</div>}
              {older.map((n) => <Item key={n.key} n={n} isNew={false} />)}
            </>}
          </div>
          {want.web && (
            <Link to="/shipments?web=1" onClick={() => { setOpen(false); markRead() }} className="block border-t border-slate-100 px-4 py-2.5 text-center text-xs font-medium text-brand-700 hover:bg-slate-50">
              See all online bookings
            </Link>
          )}
        </div>
      )}
    </div>
  )
}