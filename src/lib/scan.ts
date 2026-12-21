// /home/claude/merge/src/lib/scan.ts
// Barcode helpers for Shipments and Bags: understand what was scanned, and pick up USB / Bluetooth scanners
// even when no search box has focus (they "type" the code very fast and press Enter).
import { useEffect, useRef } from 'react'

export type Scan =
  | { kind: 'awb'; awb: string; box?: number }   // our AWB, or a box label "AWB-02"
  | { kind: 'bag'; code: string }                // bag tag
  | { kind: 'other'; text: string }              // carrier tracking ID, phone, anything else

export function parseScan(raw: string): Scan {
  const s = raw.trim().replace(/\s+/g, '')
  const box = s.match(/^(\d{8,12})-(\d{1,3})$/)
  if (box) return { kind: 'awb', awb: box[1]!, box: Number(box[2]) }
  if (/^\d{8,12}$/.test(s)) return { kind: 'awb', awb: s }
  if (/^BAG[0-9A-Z-]+$/i.test(s)) return { kind: 'bag', code: s.toUpperCase() }
  // a QR on our own pages can hold a tracking link: …/track?awb=2610001714
  const fromUrl = s.match(/[?&]awb=(\d{8,12})/)
  if (fromUrl) return { kind: 'awb', awb: fromUrl[1]! }
  return { kind: 'other', text: raw.trim() }
}

/** Calls onScan when a hardware scanner types a code while the focus is NOT in a text field. */
export function useScannerWedge(onScan: (code: string) => void, enabled = true) {
  const cb = useRef(onScan)
  cb.current = onScan
  useEffect(() => {
    if (!enabled) return
    let buf = '', last = 0
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const now = Date.now()
      if (now - last > 60) buf = ''             // people type slower than this; scanners don't
      last = now
      if (e.key === 'Enter') {
        if (buf.length >= 6) { e.preventDefault(); cb.current(buf) }
        buf = ''
      } else if (e.key.length === 1) buf += e.key
    }
    addEventListener('keydown', down, true)
    return () => removeEventListener('keydown', down, true)
  }, [enabled])
}