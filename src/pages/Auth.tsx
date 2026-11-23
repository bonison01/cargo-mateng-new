// /home/claude/cargoflow/src/pages/Auth.tsx
import { Ic } from '../components/icons'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-ink p-12 text-white md:flex">
        <div className="flex items-center gap-2 text-xl font-bold">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-500"><Ic.Plane /> </span> CargoFlow
        </div>
        <div>
          <h1 className="text-4xl font-bold leading-tight">Book, track and bill<br />every parcel in one place.</h1>
          <p className="mt-4 max-w-md text-slate-400">AWB generation, live status updates, GST invoices and labels — with role-based access for your whole team.</p>
        </div>
        <Link to="/track" className="text-sm text-slate-400 hover:text-white">Track a shipment →</Link>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold">{title}</h2>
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
    <Shell title="Sign in" subtitle="Welcome back. Sign in to your workspace.">
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="label">Email</span>
          <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block"><span className="label">Password</span>
          <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="flex justify-between text-sm">
          <button type="button" onClick={forgot} className="text-slate-500 hover:text-ink">Forgot password?</button>
          <Link to="/signup" className="font-medium text-brand-600">Create account</Link>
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
      <Shell title="Account created" subtitle="One more step.">
        <div className="card space-y-3 p-5 text-sm text-slate-600">
          <p>If email confirmation is on, check your inbox and confirm your address.</p>
          <p>An administrator then needs to <b>approve your account and assign your job(s)</b> before you can use the app.</p>
          <Link to="/login" className="btn-primary w-full">Go to sign in</Link>
        </div>
      </Shell>
    )
  }

  return (
    <Shell title="Create account" subtitle="Your account will be active once an admin approves it.">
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
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creating…' : 'Sign up'}</button>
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