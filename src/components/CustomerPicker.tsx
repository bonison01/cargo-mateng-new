// /home/claude/cargoflow/src/components/CustomerPicker.tsx
import { Ic } from './icons'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { inr } from '../lib/charges'
import type { CustomerBalance } from '../lib/types'

interface Props {
  selectedId: string | null
  selectedLabel?: string
  onPick: (c: CustomerBalance) => void
  onClear: () => void
  disabled?: boolean
}

/** Search-as-you-type picker over customers (with their current dues). */
export default function CustomerPicker({ selectedId, selectedLabel, onPick, onClear, disabled }: Props) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<CustomerBalance[]>([])
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const t = setTimeout(async () => {
      let qb = supabase.from('customer_balances').select('*').eq('is_active', true).order('name').limit(8)
      const term = q.trim().replace(/[%,()]/g, '')
      if (term) qb = qb.or(`name.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term}%,customer_code.ilike.%${term}%,gstin.ilike.%${term}%`)
      const { data } = await qb
      setRows((data as CustomerBalance[]) ?? [])
    }, 200)
    return () => clearTimeout(t)
  }, [q, open])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  if (selectedId) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-brand-500 bg-brand-50 px-3 py-2 text-sm">
        <span><Ic.User /> <b>{selectedLabel ?? 'Linked customer'}</b></span>
        {!disabled && <button type="button" className="text-xs text-slate-500 hover:text-red-600" onClick={onClear}>Unlink ✕</button>}
      </div>
    )
  }

  return (
    <div ref={box} className="relative">
      <input className="input" disabled={disabled} placeholder="Pick from customer list (name, phone, GSTIN, code)…"
        value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true) }} />
      {open && (
        <div className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {rows.map((c) => (
            <button type="button" key={c.id} className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
              onClick={() => { onPick(c); setOpen(false); setQ('') }}>
              <span>
                <b>{c.company || c.name}</b>{c.company && <span className="text-slate-500"> · {c.name}</span>}
                <span className="block text-xs text-slate-500">{c.customer_code} · {c.phone} · {c.city}{c.gstin && ` · ${c.gstin}`}</span>
              </span>
              {Number(c.due) > 0 && <span className="whitespace-nowrap text-xs font-medium text-amber-700">Due {inr(c.due)}</span>}
            </button>
          ))}
          {!rows.length && <div className="px-3 py-3 text-sm text-slate-400">No matching customers.</div>}
        </div>
      )}
    </div>
  )
}