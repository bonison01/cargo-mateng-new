// /home/claude/cargoflow/src/pages/BulkPrint.tsx
// Print labels, invoices or receipts for many bookings at once, laid out N per A4 sheet (1, 2, 4, 6 or 8).
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { CompanySettings, Parcel, Payment, Shipment } from '../lib/types'
import { Spinner } from '../components/ui'
import { InvoiceDoc, LabelCard, MmInput, ReceiptDoc, labelList, usePrintSpacing } from './Print'
import { latestPayLinks, type PayLink } from '../lib/payLinks'
import { GRIDS, PerSheetPicker, SheetPages, SheetPrintStyle, sheetCount } from '../components/SheetGrid'

type Doc = 'labels' | 'invoices' | 'receipts'
const NATURAL_MM: Record<Doc, number> = { labels: 100, invoices: 190, receipts: 138 } // natural width of each piece

export default function BulkPrint() {
  const [params, setParams] = useSearchParams()
  const ids = useMemo(() => (params.get('ids') ?? '').split(',').filter(Boolean), [params])
  const doc = (params.get('doc') as Doc) || 'labels'
  const per = GRIDS[Number(params.get('per'))] ? Number(params.get('per')) : doc === 'labels' ? 4 : doc === 'receipts' ? 2 : 1
  const [cut, setCut] = useState(true)
  const [sp, setSp] = usePrintSpacing()
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); p.set(k, v); if (k === 'doc') p.delete('per'); setParams(p, { replace: true }) }

  const [data, setData] = useState<{ ships: Shipment[]; parcels: Parcel[]; paid: Record<string, number>; co: CompanySettings; links: Record<string, PayLink> } | null>(null)
  useEffect(() => {
    if (!ids.length) return
    Promise.all([
      supabase.from('shipments').select('*').in('id', ids),
      supabase.from('parcels').select('*').in('shipment_id', ids).order('piece_no'),
      supabase.from('payments').select('shipment_id, amount').in('shipment_id', ids),
      supabase.from('company_settings').select('*').eq('id', 1).single(),
      doc === 'invoices' ? latestPayLinks(ids) : Promise.resolve({}),
    ]).then(([s, p, pay, c, links]) => {
      const paid: Record<string, number> = {}
      for (const x of (pay.data as Pick<Payment, 'shipment_id' | 'amount'>[]) ?? []) if (x.shipment_id) paid[x.shipment_id] = (paid[x.shipment_id] ?? 0) + Number(x.amount)
      const ships = ((s.data as Shipment[]) ?? []).sort((a, b) => a.awb_number.localeCompare(b.awb_number))
      setData({ ships, parcels: (p.data as Parcel[]) ?? [], paid, co: c.data as CompanySettings, links: links as Record<string, PayLink> })
      supabase.rpc('log_activity', { p_action: 'printed', p_entity: 'shipment', p_entity_id: null,
        p_label: ships.map((x) => x.awb_number).join(', ').slice(0, 200), p_summary: `Printed ${doc} for ${ships.length} booking(s)` })
    })
  }, [ids]) // eslint-disable-line react-hooks/exhaustive-deps

  // Every printable piece, in AWB order (labels: one per box).
  const pieces = useMemo(() => {
    if (!data) return []
    const out: { key: string; node: ReactNode; natural: number }[] = []
    let fallback = 0
    for (const s of data.ships) {
      if (doc === 'labels') {
        const { total, list, avg } = labelList(s, data.parcels.filter((p) => p.shipment_id === s.id))
        list.forEach((p, i) => out.push({ key: `${s.id}-${i}`, natural: NATURAL_MM.labels, node: <LabelCard s={s} p={p} n={i + 1} total={total} avg={avg} /> }))
      } else if (doc === 'invoices' && s.invoice_finalized) {
        out.push({ key: s.id, natural: NATURAL_MM.invoices, node: <div className="p-2"><InvoiceDoc s={s} co={data.co} paid={data.paid[s.id] ?? 0} link={data.links[s.id]} /></div> })
      } else {
        if (doc === 'invoices') fallback++
        out.push({ key: s.id, natural: NATURAL_MM.receipts, node: <div className="p-2"><ReceiptDoc s={s} co={data.co} paid={data.paid[s.id] ?? 0} /></div> })
      }
    }
    return Object.assign(out, { fallback })
  }, [data, doc])

  if (!ids.length) return <p className="p-10 text-center text-slate-500">No bookings selected.</p>
  if (!data) return <Spinner />

  const nSheets = sheetCount(pieces.length, per)
  const fallback = (pieces as unknown as { fallback: number }).fallback ?? 0

  return (
    <div className="min-h-screen bg-slate-200 print:bg-white">
      <SheetPrintStyle />
      <div className="no-print sticky top-0 z-10 space-y-2 border-b bg-white px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto font-medium">{data.ships.length} booking{data.ships.length === 1 ? '' : 's'} · {pieces.length} {doc === 'labels' ? 'label' : 'page'}{pieces.length === 1 ? '' : 's'} on <b>{nSheets} A4 sheet{nSheets === 1 ? '' : 's'}</b></span>
          <button className="btn-ghost" onClick={() => window.close()}>Close</button>
          <button className="btn-primary" onClick={() => window.print()}><Printer size={16} /> Print / Save PDF</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {([['labels', 'Labels'], ['invoices', 'Invoices'], ['receipts', 'Receipts']] as const).map(([k, l]) => (
              <button key={k} onClick={() => set('doc', k)} className={`rounded-lg px-3 py-1.5 font-medium ${doc === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
            ))}
          </div>
          <PerSheetPicker value={per} onChange={(n) => set('per', String(n))} />
          <label className="flex items-center gap-1.5 text-slate-600"><input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} /> Cut lines</label>
          <MmInput label="Margin" value={sp.margin} onChange={(v) => setSp({ ...sp, margin: v })} />
          <MmInput label="Gap" value={sp.gap} onChange={(v) => setSp({ ...sp, gap: v })} max={15} />
          {(sp.margin !== 4 || sp.gap !== 2) && <button className="text-xs text-slate-500 underline" onClick={() => setSp({ margin: 4, gap: 2 })}>Reset</button>}
          {fallback > 0 && <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs text-amber-800">{fallback} not finalized yet: printed as booking receipts</span>}
        </div>
      </div>

      <SheetPages pieces={pieces} per={per} margin={sp.margin} gap={sp.gap} cut={cut} />
    </div>
  )
}