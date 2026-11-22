// /home/claude/cargoflow/src/components/CameraScanner.tsx
import { useEffect, useRef, useState } from 'react'

interface Detected { rawValue: string }
interface Detector { detect: (src: HTMLVideoElement) => Promise<Detected[]> }
declare global { interface Window { BarcodeDetector?: new (o: { formats: string[] }) => Detector } }

/** Continuous camera barcode scanning (Chrome / Edge / Android). USB & Bluetooth scanners work via the text box instead. */
export default function CameraScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [last, setLast] = useState('')
  const lastAt = useRef<{ code: string; t: number }>({ code: '', t: 0 })
  const cb = useRef(onCode)
  cb.current = onCode

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: number | undefined
    let stopped = false
    ;(async () => {
      if (!window.BarcodeDetector) {
        setError('Camera scanning is not supported in this browser. Use Chrome on Android/desktop, a USB/Bluetooth scanner, or type the AWB.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (stopped) return
        video.current!.srcObject = stream
        await video.current!.play()
        const detector = new window.BarcodeDetector({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13'] })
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
          timer = window.setTimeout(tick, 250)
        }
        tick()
      } catch {
        setError('Could not open the camera. Allow camera access for this site and try again.')
      }
    })()
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-black/90 p-3 text-white">
      {error ? <p className="text-sm text-amber-300">{error}</p> : (
        <div className="relative mx-auto aspect-video max-w-md overflow-hidden rounded">
          <video ref={video} className="h-full w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80 shadow-[0_0_8px_red]" />
        </div>
      )}
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{last ? `Last scanned: ${last}` : 'Point the camera at the AWB barcode on the label'}</span>
        <button className="rounded bg-white/15 px-2 py-1 hover:bg-white/25" onClick={onClose}>Close camera</button>
      </div>
    </div>
  )
}