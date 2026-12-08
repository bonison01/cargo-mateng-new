// /home/claude/cargoflow/src/components/public/Header.tsx
import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'

/** Set to true if public/logo.png is a white/light logo: it is turned dark so it shows on the white header. */
const LOGO_IS_WHITE = false
const LOGO_SRC = `${import.meta.env.BASE_URL}logo1.png`
const BRAND = 'Mateng'

const linkCls = ({ isActive }: { isActive: boolean }) =>
  `text-sm transition ${isActive ? 'font-medium text-slate-900' : 'text-slate-500 hover:text-slate-900'}`

function BrandLogo() {
  const [failed, setFailed] = useState(false)
  if (failed) return <span className="text-2xl font-extrabold italic tracking-tight text-brand-600">{BRAND}</span>
  return (
    <img
      src={LOGO_SRC}
      alt={BRAND}
      onError={() => setFailed(true)}
      className={`h-9 w-auto ${LOGO_IS_WHITE ? 'brightness-0' : ''}`}
    />
  )
}

export default function Header() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  return (
    <header className="fixed inset-x-0 top-0 z-30 border-b border-slate-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
        <Link to="/" onClick={close} aria-label="Home" className="flex items-center">
          <BrandLogo />
        </Link>

        {/* desktop */}
        <nav className="hidden items-center gap-8 sm:flex">
          <NavLink to="/" end className={linkCls}>Track</NavLink>
          <NavLink to="/estimate" className={linkCls}>Estimate</NavLink>
          <Link to="/#contact" className="text-sm text-slate-500 transition hover:text-slate-900">Contact</Link>
          <Link to="/book" className="rounded-full bg-slate-900 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-600">
            Book a shipment
          </Link>
        </nav>

        {/* mobile toggle */}
        <button
          type="button" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}
          className="grid h-10 w-10 place-items-center rounded-full text-slate-700 hover:bg-slate-100 sm:hidden"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            {open ? <path d="M4 4l12 12M16 4L4 16" /> : <path d="M3 6h14M3 10h14M3 14h14" />}
          </svg>
        </button>
      </div>

      {/* mobile menu */}
      {open && (
        <nav className="space-y-1 border-t border-slate-100 bg-white px-6 py-4 sm:hidden">
          <NavLink to="/" end onClick={close} className={(s) => `block py-2 ${linkCls(s)}`}>Track</NavLink>
          <NavLink to="/estimate" onClick={close} className={(s) => `block py-2 ${linkCls(s)}`}>Estimate</NavLink>
          <Link to="/#contact" onClick={close} className="block py-2 text-sm text-slate-500">Contact</Link>
          <Link to="/book" onClick={close} className="mt-2 block rounded-full bg-slate-900 py-2.5 text-center text-sm font-medium text-white">
            Book a shipment
          </Link>
        </nav>
      )}
    </header>
  )
}