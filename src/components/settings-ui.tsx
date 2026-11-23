// /home/claude/cargoflow/src/components/settings-ui.tsx
import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** Right-hand side panel for create/edit forms. */
export function Drawer({ title, subtitle, onClose, children, footer, width = 'max-w-lg' }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: string
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]" onClick={onClose}>
      <div className={`flex h-full w-full ${width} flex-col bg-white shadow-2xl`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
          <div className="min-w-0"><h3 className="text-lg font-semibold">{title}</h3>{subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}</div>
          <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" onClick={onClose} title="Close (Esc)"><X size={20} /></button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">{footer}</div>}
      </div>
    </div>
  )
}

/** Text entry that turns comma/Enter-separated values into removable chips. */
export function ChipInput({ value, onChange, placeholder, suggestions, mono }: {
  value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: readonly string[]; mono?: boolean
}) {
  const [text, setText] = useState('')
  const add = (raw: string) => {
    const parts = raw.split(',').map((x) => x.trim()).filter(Boolean).filter((x) => !value.includes(x))
    if (parts.length) onChange([...value, ...parts])
    setText('')
  }
  const listId = suggestions ? `chips-${placeholder?.replace(/\W/g, '')}` : undefined
  return (
    <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
      {value.map((v) => (
        <span key={v} className={`inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-sm text-brand-700 ${mono ? 'font-mono' : ''}`}>
          {v}<button type="button" className="text-brand-400 hover:text-brand-700" onClick={() => onChange(value.filter((x) => x !== v))}><X size={13} /></button>
        </span>
      ))}
      <input className="min-w-[120px] flex-1 border-0 bg-transparent px-1 py-1 text-sm outline-none" placeholder={value.length ? '' : placeholder}
        list={listId} value={text}
        onChange={(e) => { const t = e.target.value; if (t.endsWith(',')) add(t); else if (suggestions?.includes(t)) add(t); else setText(t) }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text) } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)) }}
        onBlur={() => text && add(text)} />
      {suggestions && <datalist id={listId}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>}
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (b: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-brand-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
      <span><span className="text-sm font-medium">{label}</span>{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
    </label>
  )
}

export function Panel({ title, desc, action, children }: { title: string; desc?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-6">
        <div><h2 className="text-base font-semibold">{title}</h2>{desc && <p className="mt-0.5 text-sm text-slate-500">{desc}</p>}</div>
        {action}
      </header>
      <div className="p-4 sm:p-6">{children}</div>
    </section>
  )
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-slate-200 px-6 py-10 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600">{icon}</div>
      <div className="font-medium">{title}</div>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}