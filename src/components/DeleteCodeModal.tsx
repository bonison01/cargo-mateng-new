// /home/claude/cargoflow/src/components/DeleteCodeModal.tsx
// Deleting bookings needs the delete code. The code is checked in the database (migration 037),
// it is never stored in the app.
import { useState } from 'react'
import { KeyRound, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'

export default function DeleteCodeModal({ ids, awbs, onClose, onDeleted }: {
  ids: string[]; awbs: string[]; onClose: () => void; onDeleted: (n: number) => void
}) {
  const [code, setCode] = useState('')
  const [withPayments, setWithPayments] = useState(false)
  const [askPayments, setAskPayments] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run() {
    if (!code.trim()) return setError('Enter the delete code.')
    setBusy(true); setError('')
    const { data, error: e } = await supabase.rpc('delete_shipments', { p_ids: ids, p_with_payments: withPayments, p_code: code.trim() })
    setBusy(false)
    if (e) {
      if (e.message.includes('has payments')) { setAskPayments(e.message); return }
      return setError(e.message)
    }
    const n = Number(data)
    if (n === -1) { setCode(''); return setError('Wrong delete code.') }
    if (n === -2) return setError('Too many wrong codes. Try again in 15 minutes.')
    onDeleted(n)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <form className="card w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); run() }}>
        <div className="flex items-start justify-between gap-3 bg-rose-50 px-6 py-4">
          <div>
            <div className="flex items-center gap-2 font-semibold text-rose-800"><Trash2 size={18} /> Delete {ids.length} booking{ids.length === 1 ? '' : 's'}?</div>
            <p className="mt-1 break-words font-mono text-sm text-rose-900/80">{awbs.slice(0, 8).join(', ')}{awbs.length > 8 ? ` +${awbs.length - 8} more` : ''}</p>
          </div>
          <button type="button" className="rounded-lg p-1 text-rose-400 hover:bg-rose-100" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="space-y-4 p-6">
          <p className="text-sm text-slate-600">Their boxes and history are deleted too. This cannot be undone.</p>
          <label className="block">
            <span className="label">Delete code</span>
            <div className="relative">
              <KeyRound size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9 font-mono tracking-[0.3em]" type="password" inputMode="numeric" autoComplete="off" autoFocus
                placeholder="••••••" value={code} onChange={(e) => { setCode(e.target.value); setError('') }} />
            </div>
          </label>
          {askPayments && (
            <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <input type="checkbox" className="mt-0.5" checked={withPayments} onChange={(e) => setWithPayments(e.target.checked)} />
              <span>{askPayments}<br /><b>Delete the payments too</b> (they are also removed from Cash Flow).</span>
            </label>
          )}
          {error && <p className="text-sm font-medium text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t bg-slate-50 px-6 py-3">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50" disabled={busy || !code.trim() || (!!askPayments && !withPayments)}>
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </form>
    </div>
  )
}