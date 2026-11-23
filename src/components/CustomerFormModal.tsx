// /home/claude/cargoflow/src/components/CustomerFormModal.tsx
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { applyPinToRecord } from './pinRecord'
import { INDIAN_STATES, type Customer } from '../lib/types'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'

const withCleanPhone = <T extends { phone?: string | null }>(x: T): T => ({ ...x, phone: cleanPhone(x.phone) })

type Form = Omit<Customer, 'id' | 'customer_code' | 'created_at'>
const blank: Form = {
  customer_type: 'B2B', name: '', company: '', phone: '', email: '', address: '', city: '', state: '', pincode: '', gstin: '',
  credit_limit: 0, credit_days: 30, notes: '', is_active: true,
}

export default function CustomerFormModal({ customer, initial, onClose, onSaved }: {
  customer?: Customer | null; initial?: Partial<Form>; onClose: () => void; onSaved: (id: string, label: string) => void
}) {
  const [f, setF] = useState<Form>(() => withCleanPhone(customer
    ? (Object.fromEntries(Object.keys(blank).map((k) => [k, (customer as unknown as Record<string, unknown>)[k] ?? blank[k as keyof Form]])) as unknown as Form)
    : { ...blank, ...initial }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.type === 'number' ? Number(e.target.value) : e.target.value })

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v]))
    const { id: _i, customer_code: _c, created_at: _d, ...rest } = clean as Record<string, unknown>
    const res = customer
      ? await supabase.from('customers').update(rest).eq('id', customer.id).select('id').single()
      : await supabase.from('customers').insert(rest).select('id').single()
    setBusy(false)
    if (res.error) return setError(res.error.message)
    onSaved(res.data.id as string, (f.company || f.name) as string)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-auto bg-slate-900/40 p-4" onClick={onClose}>
      <form onSubmit={save} className="card w-full max-w-2xl space-y-4 p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">{customer ? `Edit ${customer.customer_code}` : 'New customer'}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Type</span>
            <select className="input" value={f.customer_type} onChange={set('customer_type')}><option>B2B</option><option>B2C</option></select></label>
          <label className="block"><span className="label">Company</span><input className="input" value={f.company ?? ''} onChange={set('company')} /></label>
          <label className="block"><span className="label">Contact name *</span><input className="input" required value={f.name} onChange={set('name')} /></label>
          <label className="block"><span className="label">Phone *</span><input className="input" required {...phoneAttrs} value={cleanPhone(f.phone)} onChange={onPhone(set('phone'))} /></label>
          <label className="block"><span className="label">Email</span><input className="input" type="email" value={f.email ?? ''} onChange={set('email')} /></label>
          <label className="block"><span className="label">GSTIN</span><input className="input" maxLength={15} value={f.gstin ?? ''} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
          <label className="block sm:col-span-2"><span className="label">Address</span><textarea className="input" rows={2} value={f.address ?? ''} onChange={set('address')} /></label>
          <label className="block"><span className="label">PIN code</span>
            <input className="input" maxLength={6} value={f.pincode ?? ''} onChange={(e) => applyPinToRecord(e.target.value.replace(/\D/g, ''), setF)} /></label>
          <label className="block"><span className="label">City</span><input className="input" value={f.city ?? ''} onChange={set('city')} /></label>
          <label className="block"><span className="label">State</span>
            <select className="input" value={f.state ?? ''} onChange={set('state')}><option value="">— Select —</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Credit limit (₹)</span><input className="input" type="number" min={0} value={f.credit_limit} onChange={set('credit_limit')} /></label>
            <label className="block"><span className="label">Credit days</span><input className="input" type="number" min={0} value={f.credit_days} onChange={set('credit_days')} /></label>
          </div>
          <label className="block sm:col-span-2"><span className="label">Notes</span><input className="input" value={f.notes ?? ''} onChange={set('notes')} /></label>
          {customer && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active</label>}
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save customer'}</button>
        </div>
      </form>
    </div>
  )
}