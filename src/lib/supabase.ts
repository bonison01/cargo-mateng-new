// /home/claude/cargoflow/src/lib/supabase.ts
import { createClient } from '@supabase/supabase-js'
import { reportingFetch, setReporter } from './errorReporter'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string

if (!url || !key) {
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY — copy .env.example to .env')
}

// Server errors (5xx) and network failures are reported to Activity Log → Errors.
export const supabase = createClient(url ?? '', key ?? '', { global: { fetch: reportingFetch } })
setReporter((p) => Promise.resolve(supabase.rpc('report_error', p)))