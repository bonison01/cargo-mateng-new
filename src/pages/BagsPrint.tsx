// /home/claude/cargoflow/src/pages/BagsPrint.tsx
// Print several bags at once: a bag tag (big barcode) and/or a manifest per bag, one bag per page.
// Defaults to "Bag tags only", and the logo on the tag is optional (off by default).
// Bag tags can be laid out 1, 2, 4, 6 or 8 per A4 sheet (like Shipments → Print), with editable margin / gap and
// cut lines. Manifests are lists that can run long, so each stays on its own page(s) after the tags.
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime } from '../lib/charges'
import type { Bag, Location, Shipment } from '../lib/types'
import { Barcode, Spinner } from '../components/ui'
import { Logo } from '../components/Layout'
import { GRIDS, PerSheetPicker, SheetPages, SheetPrintStyle } from '../components/SheetGrid'
import { MmInput, usePrintSpacing } from './Print'
import { boxesText, loadBagItems, type InBag } from '../lib/bagBoxes'

type Mode = 'both' | 'tags' | 'manifests'
// One row per bag × booking: a booking split over bags shows in each bag with just its boxes there.
type Row = InBag<Pick<Shipment, 'id' | 'awb_number' | 'booking_date' | 'receiver_name' | 'receiver_phone' | 'receiver_city' | 'receiver_pincode' | 'pieces' | 'actual_weight' | 'payment_mode' | 'status'>>

const MODES: Mode[] = ['tags', 'both', 'manifests']
const TAG_MM = 150 // natural width of one bag tag
const PER_KEY = 'mateng.bagTagsPerSheet'

export default function BagsPrint() {
  const [params] = useSearchParams()
  const ids = useMemo(() => (params.get('ids') ?? '').split(',').filter(Boolean), [params])
  const initialMode = params.get('mode') as Mode
  const [mode, setMode] = useState<Mode>(MODES.includes(initialMode) ? initialMode : 'tags')
  const [showLogo, setShowLogo] = useState(params.get('logo') === '1')
  const [bags, setBags] = useState<Bag[] | null>(null)
  const [items, setItems] = useState<Row[]>([])
  const [locs, setLocs] = useState<Location[]>([])
  const [per, setPerState] = useState<number>(() => {
    const q = Number(params.get('per')); if (GRIDS[q]) return q
    try { const v = Number(localStorage.getItem(PER_KEY)); return GRIDS[v] ? v : 1 } catch { return 1 }
  })
  const setPer = (n: number) => { setPerState(n); try { localStorage.setItem(PER_KEY, String(n)) } catch { /* ignore */ } }
  const [cut, setCut] = useState(true)
  const [sp, setSp] = usePrintSpacing()

  useEffect(() => {
    if (!ids.length) { setBags([]); return }
    Promise.all([
      supabase.from('bags').select('*').in('id', ids),
      loadBagItems<Row>(ids, 'id, awb_number, booking_date, receiver_name, receiver_phone, receiver_city, receiver_pincode, pieces, actual_weight, payment_mode, status'),
      supabase.from('locations').select('*'),
    ]).then(([b, s, l]) => {
      const list = ((b.data as Bag[]) ?? []).sort((x, y) => x.bag_code.localeCompare(y.bag_code))
      setBags(list); setItems(s); setLocs((l.data as Location[]) ?? [])
      supabase.rpc('log_activity', { p_action: 'printed', p_entity: 'bag', p_entity_id: null, p_label: list.map((x) => x.bag_code).join(', ').slice(0, 200), p_summary: `Printed ${list.length} bag(s)` })
    })
  }, [ids])

  if (!bags) return <Spinner />
  const locName = (id: string | null) => locs.find((l) => l.id === id)?.name ?? ''

  const stats = (b: Bag) => {
    const rows = items.filter((s) => s.bag_id === b.id)
    return { rows, boxes: rows.reduce((a, s) => a + s.boxes_here, 0), kg: rows.reduce((a, s) => a + s.weight_here, 0) }
  }
  const tag = (b: Bag) => {
    const { rows, boxes, kg } = stats(b)
    return (
      <div className="rounded-2xl border-[3px] border-ink p-6 text-center">
                    <div className="flex items-center justify-between">
                      {showLogo && <Logo place="receipt" tone="light" />}
                      <span className="ml-auto text-sm font-semibold uppercase tracking-widest text-slate-500">Bag tag</span>
                    </div>
                    <div className="mt-6 text-sm uppercase tracking-wide text-slate-500">From</div>
                    <div className="text-2xl font-bold">{locName(b.location_id) || '—'}</div>
                    <div className="mt-4 text-sm uppercase tracking-wide text-slate-500">To</div>
                    <div className="text-4xl font-extrabold leading-tight">{b.destination || '—'}</div>
                    <div className="mt-6 flex justify-center"><Barcode value={b.bag_code} height={90} width={2.6} fontSize={22} /></div>
                    <div className="mt-6 grid grid-cols-3 divide-x divide-slate-300 rounded-xl border border-slate-300 py-3">
                      <div><div className="text-xs uppercase text-slate-500">Bookings</div><div className="text-2xl font-bold">{rows.length}</div></div>
                      <div><div className="text-xs uppercase text-slate-500">Boxes</div><div className="text-2xl font-bold">{boxes}</div></div>
                      <div><div className="text-xs uppercase text-slate-500">Weight</div><div className="text-2xl font-bold">{b.weight_kg ?? kg.toFixed(1)} kg</div></div>
                    </div>
                    {b.notes && <div className="mt-4 rounded-xl bg-slate-100 px-4 py-3 text-lg font-semibold">{b.notes}</div>}
                    <div className="mt-4 text-xs text-slate-500">{b.seal_no && <>Seal {b.seal_no} · </>}Created {fmtDateTime(b.created_at)}</div>
                  </div>
    )
  }
  const manifest = (b: Bag) => {
    const { rows, boxes, kg } = stats(b)
    return (
                <section className="bg-white p-8 text-sm shadow-sm print:shadow-none">
                  <div className="flex items-start justify-between gap-4 border-b-2 border-ink pb-3">
                    <div><Logo place="receipt" tone="light" /><div className="mt-2 text-lg font-bold">Bag manifest</div></div>
                    <div className="text-right"><Barcode value={b.bag_code} height={40} /><div className="text-xs text-slate-500">{b.status}{b.seal_no && ` · Seal ${b.seal_no}`}</div></div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
                    <span><b>From:</b> {locName(b.location_id) || '—'}</span><span><b>To:</b> {b.destination || '—'}</span>
                    {b.vehicle_no && <span><b>Vehicle / flight:</b> {b.vehicle_no}</span>}
                    <span><b>{rows.length}</b> bookings · <b>{boxes}</b> boxes · <b>{kg.toFixed(2)}</b> kg</span>
                  </div>
                  {b.notes && <div className="mt-2 rounded bg-slate-100 px-3 py-1.5"><b>Note:</b> {b.notes}</div>}
                  <table className="mt-4 w-full border-collapse">
                    <thead><tr className="border-b border-slate-400 text-left text-xs uppercase text-slate-500">
                      <th className="py-1.5 pr-2">#</th><th className="pr-2">AWB</th><th className="pr-2">Receiver</th><th className="pr-2">Destination</th>
                      <th className="pr-2 text-right">Boxes</th><th className="pr-2 text-right">Kg</th><th>Payment</th>
                    </tr></thead>
                    <tbody>
                      {rows.map((s, i) => (
                        <tr key={s.id} className="border-b border-slate-200 align-top">
                          <td className="py-1.5 pr-2 text-slate-500">{i + 1}</td>
                          <td className="pr-2 font-mono">{s.awb_number}<div className="text-[10px] text-slate-500">{fmtDate(s.booking_date)}</div></td>
                          <td className="pr-2">{s.receiver_name}<div className="text-xs text-slate-500">{s.receiver_phone}</div></td>
                          <td className="pr-2">{s.receiver_city} {s.receiver_pincode}</td>
                          <td className="pr-2 text-right">{s.boxes_here < s.total_boxes
                            ? <>{s.boxes_here} / {s.total_boxes}<div className="text-[10px] text-slate-500">{boxesText({ boxes: s.boxes_here, piece_nos: s.piece_nos, total_boxes: s.total_boxes })}</div></>
                            : s.pieces}</td>
                          <td className="pr-2 text-right">{s.weight_here}</td>
                          <td>{s.payment_mode}</td>
                        </tr>
                      ))}
                      {!rows.length && <tr><td colSpan={7} className="py-6 text-center text-slate-400">This bag is empty.</td></tr>}
                    </tbody>
                  </table>
                  <div className="mt-10 grid grid-cols-2 gap-10 text-xs text-slate-500">
                    <div className="border-t border-slate-400 pt-1">Handed over by (name, sign)</div>
                    <div className="border-t border-slate-400 pt-1">Received by (name, sign, date)</div>
                  </div>
                </section>
    )
  }

  // tags in a grid when more than one per sheet
  const grid = mode !== 'manifests' && per > 1
  const tagPieces = grid ? bags.map((b) => ({ key: b.id, natural: TAG_MM, node: <div className="p-2">{tag(b)}</div> })) : []

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-white px-4 py-3 sm:px-6">
        <span className="mr-auto font-medium">Print {bags.length} bag{bags.length === 1 ? '' : 's'}</span>
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm">
          {([['tags', 'Bag tags only'], ['both', 'Tag + manifest'], ['manifests', 'Manifests only']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className={`rounded-lg px-3 py-1.5 font-medium ${mode === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
          ))}
        </div>
        {mode !== 'manifests' && (
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" className="h-4 w-4" checked={showLogo} onChange={(e) => setShowLogo(e.target.checked)} />
            Include logo on tag
          </label>
        )}
        {mode !== 'manifests' && <>
          <PerSheetPicker label="Tags per A4" value={per} onChange={setPer} />
          {per > 1 && <>
            <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} /> Cut lines</label>
            <MmInput label="Margin" value={sp.margin} onChange={(v) => setSp({ ...sp, margin: v })} />
            <MmInput label="Gap" value={sp.gap} onChange={(v) => setSp({ ...sp, gap: v })} max={15} />
          </>}
        </>}
        <button className="btn-ghost" onClick={() => window.close()}>Close</button>
        <button className="btn-primary" onClick={() => window.print()}><Printer size={16} /> Print / Save PDF</button>
      </div>

      {!bags.length && <p className="p-10 text-center text-slate-500">No bags selected.</p>}

      {grid && <SheetPrintStyle />}
      {/* bag tags: N per A4 sheet */}
      {grid && <SheetPages pieces={tagPieces} per={per} margin={sp.margin} gap={sp.gap} cut={cut} breakAfterLast={mode === 'both'} />}

      <div className="mx-auto max-w-[210mm] space-y-6 p-4 print:space-y-0 print:p-0">
        {bags.map((b, bi) => {
          const last = bi === bags.length - 1
          const showTag = mode !== 'manifests' && !grid
          const showMan = mode !== 'tags'
          if (!showTag && !showMan) return null
          return (
            <div key={b.id} className={`space-y-6 print:space-y-0 ${last ? '' : 'print:break-after-page'}`}>
              {showTag && (
                <section className={`bg-white p-8 shadow-sm print:shadow-none ${mode === 'both' ? 'print:break-after-page' : ''}`}>{tag(b)}</section>
              )}
              {showMan && manifest(b)}
            </div>
          )
        })}
      </div>
    </div>
  )
}