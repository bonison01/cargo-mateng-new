// /home/claude/cargoflow/src/context/AuthContext.tsx
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { Job, Location, Profile } from '../lib/types'

interface AuthCtx {
  session: Session | null
  profile: Profile | null
  loading: boolean
  hasJob: (...jobs: Job[]) => boolean
  /** Locations this user may work in (all active ones for admins / all-locations users). */
  myLocations: Location[]
  currentLocation: Location | null
  setCurrentLocationId: (id: string) => void
  reloadLocations: () => Promise<void>
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx)

// Remember the profile and locations from the last visit so the app opens instantly;
// fresh copies are fetched in the background and replace them.
const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : null } catch { return null } }
const write = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [allLocations, setAllLocations] = useState<Location[]>(() => read<Location[]>('cf_locations') ?? [])
  const [currentId, setCurrentId] = useState<string>(() => { try { return localStorage.getItem('cf_location') ?? '' } catch { return '' } })

  const reloadLocations = useCallback(async () => {
    const { data } = await supabase.from('locations').select('*').eq('is_active', true).order('name')
    if (data) { setAllLocations(data as Location[]); write('cf_locations', data) }
  }, [])
  useEffect(() => { if (profile?.status === 'active') reloadLocations() }, [profile?.id, profile?.status, reloadLocations])

  const myLocations = !profile ? [] : profile.all_locations
    ? allLocations
    : allLocations.filter((l) => (profile.location_ids ?? []).includes(l.id))
  const currentLocation = myLocations.find((l) => l.id === currentId) ?? myLocations[0] ?? null
  const setCurrentLocationId = (id: string) => { setCurrentId(id); try { localStorage.setItem('cf_location', id) } catch { /* ignore */ } }

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); write('cf_profile', null); return }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    if (error) return // keep the saved copy if the network hiccups
    setProfile((data as Profile) ?? null)
    write('cf_profile', data ?? null)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      const cached = read<Profile>('cf_profile')
      if (data.session && cached?.id === data.session.user.id) {
        setProfile(cached); setLoading(false) // open straight away…
        loadProfile(data.session)             // …and refresh quietly
      } else {
        await loadProfile(data.session)
        setLoading(false)
      }
    })
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s)
      if (e === 'INITIAL_SESSION' || e === 'TOKEN_REFRESHED') return // already handled / nothing changed
      if (e === 'SIGNED_IN' && s && sessionStorage.getItem('cf_logged') !== s.user.id) {
        sessionStorage.setItem('cf_logged', s.user.id)
        setTimeout(() => supabase.rpc('log_activity', { p_action: 'login', p_entity: 'user', p_entity_id: s.user.id, p_label: s.user.email ?? null, p_summary: 'Signed in' }), 0)
      }
      // defer to avoid calling supabase inside the auth callback
      setTimeout(() => loadProfile(s), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const hasJob = useCallback(
    (...jobs: Job[]) =>
      !!profile && profile.status === 'active' &&
      (profile.jobs.includes('admin') || jobs.some((j) => profile.jobs.includes(j))),
    [profile],
  )

  return (
    <Ctx.Provider
      value={{
        session, profile, loading, hasJob, myLocations, currentLocation, setCurrentLocationId, reloadLocations,
        refreshProfile: () => loadProfile(session),
        signOut: async () => {
          await supabase.rpc('log_activity', { p_action: 'logout', p_entity: 'user', p_entity_id: profile?.id ?? null, p_label: profile?.email ?? null, p_summary: 'Signed out' })
          sessionStorage.removeItem('cf_logged')
          await supabase.auth.signOut(); setProfile(null); write('cf_profile', null)
        },
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export const useAuth = () => useContext(Ctx)