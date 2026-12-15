// /home/claude/merge/src/components/SheetGrid.tsx
// Lays printable pieces (labels, tags, receipts…) N per A4 sheet: 1, 2, 4, 6 or 8, with margin, gap and cut lines.
// Used by Shipments → Print, the single-booking label page and Bags → Print.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export const GRIDS: Record<number, [number, number]> = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3], 8: [2, 4] } // [columns, rows]
export const PAGE = { w: 210, h: 297 } // A4 in mm
const MM = 96 / 25.4 // px per mm

/** Shrinks (or slightly enlarges) its content to fit a fixed-size cell, keeping proportions. */
export function Fit({ w, h, natural, children }: { w: number; h: number; natural: number; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const el = inner.current; if (!el) return
    const measure = () => {
      const cw = w * MM, ch = h * MM
      const nw = natural * MM, nh = el.scrollHeight || 1
      setScale(Math.min(cw / nw, ch / nh, 1.6))
    }
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    return () => ro.disconnect()
  }, [w, h, natural])
  return (
    <div className="relative flex justify-center overflow-hidden" style={{ width: `${w}mm`, height: `${h}mm` }}>
      <div ref={inner} className="shrink-0 bg-white" style={{ width: `${natural}mm`, transform: `scale(${scale})`, transformOrigin: 'top center' }}>{children}</div>
    </div>
  )
}

export type SheetPiece = { key: string; node: ReactNode; natural: number }

/** A4 sheets holding `per` pieces each. Put `@page { margin: 0 }` on the page (SheetPrintStyle) — the margin is drawn here. */
export function SheetPages({ pieces, per, margin, gap, cut, breakAfterLast = false }: {
  pieces: SheetPiece[]; per: number; margin: number; gap: number; cut: boolean; breakAfterLast?: boolean
}) {
  const [cols, rows] = GRIDS[per] ?? GRIDS[1]
  const cellW = (PAGE.w - 2 * margin - (cols - 1) * gap) / cols
  const cellH = (PAGE.h - 2 * margin - (rows - 1) * gap) / rows
  const sheets: SheetPiece[][] = []
  for (let i = 0; i < pieces.length; i += per) sheets.push(pieces.slice(i, i + per))
  return (
    <div className="flex flex-col items-center gap-6 py-6 print:block print:gap-0 print:py-0">
      {sheets.map((pg, pi) => (
        <div key={pi} className={`bg-white shadow-lg print:shadow-none ${pi < sheets.length - 1 || breakAfterLast ? 'break-after-page' : ''}`}
          style={{ width: `${PAGE.w}mm`, height: `${PAGE.h}mm`, padding: `${margin}mm`, overflow: 'hidden' }}>
          <div className="grid h-full" style={{ gridTemplateColumns: `repeat(${cols}, ${cellW}mm)`, gridTemplateRows: `repeat(${rows}, ${cellH}mm)`, gap: `${gap}mm` }}>
            {pg.map((x) => (
              <div key={x.key} className={cut ? 'outline-dashed outline-1 outline-slate-300' : ''} style={cut ? { outlineOffset: `${gap / 2}mm` } : undefined}>
                <Fit w={cellW} h={cellH} natural={x.natural}>{x.node}</Fit>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export const sheetCount = (n: number, per: number) => Math.ceil(n / per)
export const SheetPrintStyle = () => <style>{'@media print { @page { size: A4; margin: 0 } }'}</style>

/** "1 2 4 6 8" picker. */
export function PerSheetPicker({ label = 'Per A4 sheet', value, onChange }: { label?: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <div className="inline-flex rounded-xl bg-slate-100 p-1">
        {Object.keys(GRIDS).map((n) => (
          <button key={n} type="button" onClick={() => onChange(Number(n))}
            className={`min-w-9 rounded-lg px-2.5 py-1.5 font-semibold ${value === Number(n) ? 'bg-brand-600 text-white' : 'text-slate-600'}`}>{n}</button>
        ))}
      </div>
    </div>
  )
}

/** A per-sheet choice remembered on this computer. */
export function useRememberedPer(key: string, fallback: number): [number, (n: number) => void] {
  const [v, setV] = useState<number>(() => { try { const n = Number(localStorage.getItem(key)); return GRIDS[n] ? n : fallback } catch { return fallback } })
  return [v, (n: number) => { setV(n); try { localStorage.setItem(key, String(n)) } catch { /* ignore */ } }]
}