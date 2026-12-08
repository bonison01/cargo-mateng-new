// /home/claude/cargoflow/src/components/public/PinField.tsx
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { isPin, lookupPincode } from '../../lib/pincode'

export interface PinState { status: 'idle' | 'checking' | 'ok' | 'no' | 'error'; place: string; state: string }

export const digits6 = (s: string) => s.replace(/\D/g, '').slice(0, 6)

/** Looks the PIN up (city/state) and asks the database whether we serve it. */
export function usePin(pin: string): PinState {
  const [s, setS] = useState<PinState>({ status: 'idle', place: '', state: '' })
  useEffect(() => {
    if (!isPin(pin)) { setS({ status: 'idle', place: '', state: '' }); return }
    let alive = true
    setS({ status: 'checking', place: '', state: '' })
    ;(async () => {
      const info = await lookupPincode(pin).catch(() => null)
      const state = info?.state ?? ''
      const place = info ? [info.city, info.state].filter(Boolean).join(', ') : ''
      const { data, error } = await supabase.rpc('check_pin', { p_pin: pin, p_state: state || null })
      if (!alive) return
      if (error) return setS({ status: 'error', place, state })
      setS({ status: data ? 'ok' : 'no', place, state })
    })()
    return () => { alive = false }
  }, [pin])
  return s
}

export function PinField({ label, value, onChange, state, autoFocus, size = 'lg' }: {
  label: string; value: string; onChange: (v: string) => void; state: PinState; autoFocus?: boolean; size?: 'md' | 'lg'
}) {
  const short = value.length > 0 && value.length < 6
  return (
    <div>
      <label className="text-xs text-slate-400">{label}</label>
      <input
        className={`mt-1 w-full border-b-2 border-slate-200 bg-transparent font-mono tracking-[0.3em] text-slate-900 outline-none transition placeholder:text-slate-200 focus:border-brand-600 ${size === 'lg' ? 'py-3 text-3xl' : 'py-2 text-xl'}`}
        inputMode="numeric" maxLength={6} placeholder="······" autoFocus={autoFocus}
        value={value} onChange={(e) => onChange(digits6(e.target.value))} />
      <div className="mt-2 min-h-5 text-sm">
        {short && <span className="text-slate-400">Enter the 6-digit PIN code</span>}
        {state.status === 'checking' && <span className="text-slate-400">Checking…</span>}
        {state.status === 'ok' && <span className="text-emerald-700">✓ {state.place || 'We serve this PIN code'}</span>}
        {state.status === 'no' && (
          <span className="text-red-600">
            We don’t serve this PIN code yet{state.place ? ` (${state.place})` : ''}.{' '}
            <a href="tel:6009709928" className="underline">Call 6009709928</a>
          </span>
        )}
        {state.status === 'error' && <span className="text-red-600">Couldn’t check this PIN right now. Please try again.</span>}
      </div>
    </div>
  )
}