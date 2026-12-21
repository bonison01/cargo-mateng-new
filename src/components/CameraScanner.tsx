// /home/claude/merge/src/components/CameraScanner.tsx
// Camera barcode scanner in a pop-up. Uses the browser's built-in scanner where it exists (Chrome, Edge, Android)
// and a bundled one everywhere else (Safari / iPhone, Firefox, Brave…). USB & Bluetooth scanners don't need this.
import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'

interface Detected { rawValue: string }
interface Detector { detect: (src: HTMLVideoElement) => Promise<Detected[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector
declare global { interface Window { BarcodeDetector?: DetectorCtor } }

const FORMATS = ['code_128', 'code_39', 'code_93', 'qr_code', 'ean_13', 'ean_8', 'upc_a', 'itf', 'codabar', 'data_matrix']

async function makeDetector(): Promise<Detector> {
  if (window.BarcodeDetector) {
    try { return new window.BarcodeDetector({ formats: FORMATS }) } catch { /* some formats not supported: fall through */ }
  }
  // bundled scanner; its engine file is served from our own site (no outside download)
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })
  return new (BarcodeDetector as unknown as DetectorCtor)({ formats: FORMATS })
}

export default function CameraScanner({ onCode, onClose, title = 'Scan a barcode', hint = 'Point the camera at the barcode on the label or bag tag' }: {
  onCode: (code: string) => void; onClose: () => void; title?: string; hint?: string
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [last, setLast] = useState('')
  const lastAt = useRef<{ code: string; t: number }>({ code: '', t: 0 })
  const cb = useRef(onCode)
  cb.current = onCode

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: number | undefined
    let stopped = false
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot open the camera. Use a USB/Bluetooth scanner or type the code.'); return }
      try {
        const detector = await makeDetector()
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
        if (stopped) return
        video.current!.srcObject = stream
        await video.current!.play()
        setReady(true)
        const tick = async () => {
          if (stopped || !video.current) return
          try {
            const found = await detector.detect(video.current)
            const code = found[0]?.rawValue?.trim()
            const now = Date.now()
            if (code && (code !== lastAt.current.code || now - lastAt.current.t > 2500)) {
              lastAt.current = { code, t: now }
              setLast(code)
              navigator.vibrate?.(80)
              cb.current(code)
            }
          } catch { /* frame not ready */ }
          timer = window.setTimeout(tick, 200)
        }
        tick()
      } catch (e) {
        const name = (e as Error)?.name
        setError(name === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site (address bar → site settings) and try again.'
          : name === 'NotFoundError' ? 'No camera found on this device.'
          : 'Could not start the camera scanner. Check your connection and camera permission, then try again.')
      }
    })()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', esc)
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); removeEventListener('keydown', esc) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-ink text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2 font-semibold"><Camera size={18} /> {title}</div>
          <button className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10" onClick={onClose} title="Close (Esc)"><X size={18} /></button>
        </div>
        {error ? <p className="px-4 pb-5 text-sm text-amber-300">{error}</p> : (
          <div className="relative aspect-[4/3] bg-black">
            <video ref={video} className="h-full w-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-[14%] rounded-xl border-2 border-white/70" />
            <div className="pointer-events-none absolute inset-x-[16%] top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-red-500 shadow-[0_0_10px_red]" />
            {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-white/70">Starting camera…</div>}
          </div>
        )}
        <p className="px-4 py-3 text-xs text-slate-300">{last ? <>Last scanned: <span className="font-mono text-white">{last}</span></> : hint}</p>
      </div>
    </div>
  )
}