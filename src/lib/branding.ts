// /home/claude/cargoflow/src/lib/branding.ts
// The company logo (uploaded in Business Settings). Loaded once, remembered between visits.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export interface Branding { company_name?: string; logo_dark_url: string | null; logo_light_url: string | null; logo_scale: number }
const KEY = 'cf_brand'
const empty: Branding = { logo_dark_url: null, logo_light_url: null, logo_scale: 100 }

let current: Branding = (() => { try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return empty } })()
let loading: Promise<void> | null = null
const subs = new Set<(b: Branding) => void>()

/** Fetch the latest logo settings (call after saving them in Business Settings). */
export function refreshBranding() {
  loading = (async () => {
    const { data } = await supabase.rpc('public_branding')
    if (data) {
      current = { ...empty, ...(data as Branding) }
      try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* ignore */ }
      subs.forEach((f) => f(current))
    }
  })()
  return loading
}

export function useBranding(): Branding {
  const [b, setB] = useState(current)
  useEffect(() => {
    subs.add(setB)
    if (!loading) refreshBranding()
    return () => { subs.delete(setB) }
  }, [])
  return b
}