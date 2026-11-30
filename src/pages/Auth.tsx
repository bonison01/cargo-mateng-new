// /home/claude/cargoflow/src/pages/Auth.tsx
import { Logo } from '../components/Layout'
import { Lock } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#f5f7f4] lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* brand panel: full height on desktop, a band on phones */}
      <div className="relative overflow-hidden bg-brand-600 px-6 pb-16 pt-10 text-white lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/[0.06]" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-white/[0.04]" />
        <span className="relative block">
          {/* one logo per screen size: the wrappers do the hiding, so the logo's own layout can't override it */}
          <span className="hidden lg:block"><Logo place="signIn" /></span>
          <span className="block lg:hidden"><Logo place="signInPhone" /></span>
        </span>
        <div className="relative mt-8 lg:mt-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/85 ring-1 ring-white/15"><Lock size={12} /> Internal system</span>
          <h1 className="mt-4 text-3xl font-bold leading-tight text-white lg:text-[44px] lg:leading-[1.1]">Mateng staff portal</h1>
          <p className="mt-3 max-w-md text-white/70">For Mateng employees only. Bookings, bags, dockets, invoices and cash flow for our branches.</p>
        </div>
        <Link to="/track" className="relative mt-6 inline-flex items-center gap-2 text-sm text-white/75 hover:text-white lg:mt-0">Customer? Track your parcel here →</Link>
      </div>
      {/* form */}
      <div className="relative z-10 -mt-8 flex flex-1 items-start justify-center px-4 pb-10 lg:mt-0 lg:items-center lg:p-10">
        <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl shadow-brand-900/5 ring-1 ring-slate-200/70 sm:p-8 lg:shadow-none lg:ring-0 lg:bg-transparent lg:p-0">
          <h2 className="text-2xl font-semibold">{title}</h2>
          <p className="mb-6 mt-1 text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  )
}

export function Login() {
  const { session, profile } = useAuth()
  const nav = useNavigate()
  const loc = useLocation() as { state?: { from?: string } }
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (session && profile) return <Navigate to={profile.status === 'active' ? '/' : '/pending'} replace />

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setBusy(false)
    if (error) return setError(error.message)
    nav(loc.state?.from ?? '/', { replace: true })
  }

  async function forgot() {
    if (!email) return setError('Enter your email first, then click “Forgot password”.')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/login' })
    setError(error ? error.message : 'Password reset link sent — check your inbox.')
  }

  return (
    <Shell title="Staff sign in" subtitle="Use your Mateng work account.">
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="label">Email</span>
          <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block"><span className="label">Password</span>
          <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="flex justify-between text-sm">
          <button type="button" onClick={forgot} className="text-slate-500 hover:text-ink">Forgot password?</button>
          <Link to="/signup" className="font-medium text-brand-600">New staff? Request access</Link>
        </div>
      </form>
    </Shell>
  )
}

export function Signup() {
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.auth.signUp({
      email: form.email, password: form.password,
      options: { data: { full_name: form.full_name, phone: form.phone }, emailRedirectTo: window.location.origin + '/login' },
    })
    setBusy(false)
    if (error) return setError(error.message)
    setDone(true)
  }

  if (done) {
    return (
      <Shell title="Request sent" subtitle="One more step.">
        <div className="card space-y-3 p-5 text-sm text-slate-600">
          <p>If email confirmation is on, check your inbox and confirm your address.</p>
          <p>An administrator then needs to <b>approve your account and assign your job(s)</b> before you can use the app.</p>
          <Link to="/login" className="btn-primary w-full">Go to sign in</Link>
        </div>
      </Shell>
    )
  }

  return (
    <Shell title="Request staff access" subtitle="For Mateng employees only. An admin must approve your account before you can sign in.">
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="label">Full name</span>
          <input className="input" required value={form.full_name} onChange={set('full_name')} /></label>
        <label className="block"><span className="label">Phone</span>
          <input className="input" {...phoneAttrs} value={cleanPhone(form.phone)} onChange={onPhone(set('phone'))} /></label>
        <label className="block"><span className="label">Email</span>
          <input className="input" type="email" required value={form.email} onChange={set('email')} /></label>
        <label className="block"><span className="label">Password</span>
          <input className="input" type="password" minLength={6} required value={form.password} onChange={set('password')} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Request access'}</button>
        <p className="text-center text-sm text-slate-500">Have an account? <Link to="/login" className="font-medium text-brand-600">Sign in</Link></p>
      </form>
    </Shell>
  )
}

export function Pending() {
  const { session, profile, refreshProfile, signOut } = useAuth()
  if (!session) return <Navigate to="/login" replace />
  if (profile?.status === 'active' && profile.jobs.length) return <Navigate to="/" replace />
  const disabled = profile?.status === 'disabled'
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card max-w-md space-y-4 p-8 text-center">
        <div className="text-4xl">{disabled ? '' : ''}</div>
        <h2 className="text-xl font-bold">{disabled ? 'Account disabled' : 'Waiting for approval'}</h2>
        <p className="text-sm text-slate-500">
          {disabled
            ? 'Your access has been disabled. Contact your administrator.'
            : `Hi ${profile?.full_name ?? ''}, an administrator needs to approve your account and assign your job(s).`}
        </p>
        <div className="flex justify-center gap-2">
          <button className="btn-ghost" onClick={refreshProfile}>Check again</button>
          <button className="btn-primary" onClick={signOut}>Sign out</button>
        </div>
      </div>
    </div>
  )
}