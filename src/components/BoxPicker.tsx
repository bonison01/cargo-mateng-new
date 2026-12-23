// /home/claude/cargoflow/src/components/BoxPicker.tsx
// For a booking with more than one box: put all boxes in the bag together, or choose which boxes go.
// value = null → all boxes not in a bag yet (or every box, if "move" is ticked);
// value = [1, 3] → just those boxes (they move here even if they're in another open bag).
import type { BoxSpot } from '../lib/bagBoxes'

export default function BoxPicker({ awb, spots, target, targetCode, value, onChange, compact = false }: {
  awb: string; spots: BoxSpot[]; target: string; targetCode?: string | null
  value: number[] | null; onChange: (v: number[] | null) => void; compact?: boolean
}) {
  const n = spots.length
  const elsewhere = spots.filter((b) => b.bag_id && b.bag_id !== target && !b.delivered)
  const free = spots.filter((b) => !b.bag_id && !b.delivered)
  const choosing = value !== null
  const locked = (b: BoxSpot) => !!b.delivered || (!!b.bag_id && b.bag_id !== target && b.bag_status !== 'Open')
  const toggle = (p: number) => {
    const cur = value ?? []
    onChange(cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p].sort((a, b) => a - b))
  }
  const seg = (on: boolean) => `flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${on ? 'bg-white text-ink shadow-sm' : 'text-slate-500 hover:text-slate-700'}`

  return (
    <div className={`rounded-xl border border-violet-200 bg-violet-50/50 ${compact ? 'p-2' : 'p-3'}`} onClick={(e) => { e.stopPropagation(); e.preventDefault() }}>
      {!compact && (
        <div className="mb-2 text-sm">
          <span className="font-mono font-semibold">{awb}</span> has <b>{n} boxes</b>.{' '}
          <span className="text-slate-600">Put them in {targetCode ? <span className="font-mono">{targetCode}</span> : 'this bag'} together, or separately?</span>
        </div>
      )}
      <div className="inline-flex w-full max-w-sm rounded-xl bg-slate-200/70 p-1">
        <button type="button" className={seg(!choosing)} onClick={() => onChange(null)}>
          {free.length && free.length < n ? `The ${free.length} box${free.length > 1 ? 'es' : ''} not in a bag` : `All ${n} boxes together`}
        </button>
        <button type="button" className={seg(choosing)} onClick={() => onChange(free.length ? free.map((b) => b.piece_no) : [])}>Choose boxes</button>
      </div>
      {choosing && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {spots.map((b) => {
            const here = b.bag_id === target && !b.delivered
            const on = here || (value ?? []).includes(b.piece_no)
            const dis = here || locked(b)
            return (
              <button key={b.piece_no} type="button" disabled={dis} onClick={() => toggle(b.piece_no)}
                title={b.delivered ? 'Already delivered' : here ? 'Already in this bag' : locked(b) ? `In bag ${b.bag_code} (${b.bag_status}) — reopen it to move this box` : b.bag_code ? `Now in ${b.bag_code}: it will move here` : 'Not in a bag yet'}
                className={`flex min-w-[4.5rem] flex-col items-start rounded-lg border px-2.5 py-1.5 text-left text-xs transition
                  ${on ? 'border-violet-600 bg-violet-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-violet-400'}
                  ${dis ? 'cursor-not-allowed opacity-60' : ''}`}>
                <span className="font-semibold">Box {b.piece_no}</span>
                <span className={`font-mono text-[10px] ${on ? 'text-violet-100' : 'text-slate-400'}`}>{b.delivered ? 'delivered' : here ? 'here' : b.bag_code ? b.bag_code.slice(-6) : 'no bag'}</span>
              </button>
            )
          })}
        </div>
      )}
      {!choosing && elsewhere.length > 0 && (
        <p className="mt-1.5 text-xs text-slate-500">
          {elsewhere.map((b) => `Box ${b.piece_no} → ${b.bag_code}`).join(' · ')}
          {free.length ? ` · ${free.length} not in a bag` : ''}
        </p>
      )}
      {choosing && value && value.length === 0 && <p className="mt-1.5 text-xs text-amber-700">Pick at least one box.</p>}
    </div>
  )
}