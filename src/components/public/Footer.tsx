// /home/claude/cargoflow/src/components/public/Footer.tsx
// Public site footer: brand, customer links, "More from Mateng", legal links and contact.
import { Link } from 'react-router-dom'
import { Clock, ExternalLink, Heart, Phone } from 'lucide-react'
import { Logo } from '../Layout'

const SUPPORT_PHONE = '6009709928'
const SUPPORT_HOURS = '9 AM – 5 PM'

type FooterLink = { label: string; to?: string; href?: string }

const CUSTOMER_LINKS: FooterLink[] = [
  { label: 'Track a parcel', to: '/track' },
  { label: 'Book a shipment', to: '/book' },
  { label: 'Estimate cost', to: '/estimate' },
  { label: 'Contact', to: '/#contact' },
]

// Other Mateng services
const MATENG_LINKS: FooterLink[] = [
  { label: 'Mateng Delivery', href: 'https://matengdelivery.com' },
  { label: 'Events & Discovery', href: 'https://justmateng.com' },
]

const LEGAL_LINKS: FooterLink[] = [
  { label: 'Privacy Policy', to: '/privacy' },
  { label: 'Terms of Service', to: '/terms' },
  { label: 'Shipping & Refund Policy', to: '/refund-policy' },
  { label: 'Prohibited Items', to: '/prohibited-items' },
]

const linkCls =
  'inline-flex min-h-[32px] items-center gap-1.5 text-sm text-white/75 transition hover:text-white hover:underline underline-offset-4'

const heading = 'text-xs font-semibold uppercase tracking-widest text-white/50'

function FooterItem({ l }: { l: FooterLink }) {
  if (l.to) return <Link to={l.to} className={linkCls}>{l.label}</Link>
  return (
    <a href={l.href} target="_blank" rel="noreferrer" className={linkCls}>
      {l.label} <ExternalLink className="h-3 w-3 opacity-70" />
    </a>
  )
}

export default function Footer() {
  return (
    <footer className="bg-brand-600 text-white">
      <div className="mx-auto w-full max-w-6xl px-6">
        {/* Columns */}
        <div className="grid gap-x-8 gap-y-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1.2fr]">
          {/* Brand */}
          <div className="sm:col-span-2 lg:col-span-1">
            <Logo place="tracking" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/70">
              Reliable cargo and delivery for businesses and people across India, tracked every step of the way.
            </p>
          </div>

          {/* Customers */}
          <nav aria-label="Customers">
            <p className={heading}>Customers</p>
            <ul className="mt-3">
              {CUSTOMER_LINKS.map((l) => <li key={l.label}><FooterItem l={l} /></li>)}
            </ul>
          </nav>

          {/* More from Mateng */}
          <nav aria-label="More from Mateng">
            <p className={heading}>More from Mateng</p>
            <ul className="mt-3">
              {MATENG_LINKS.map((l) => <li key={l.label}><FooterItem l={l} /></li>)}
            </ul>
          </nav>

          {/* Legal */}
          <nav aria-label="Legal">
            <p className={heading}>Legal</p>
            <ul className="mt-3">
              {LEGAL_LINKS.map((l) => <li key={l.label}><FooterItem l={l} /></li>)}
            </ul>
          </nav>

          {/* Contact */}
          <div>
            <p className={heading}>Cargo support</p>
            <div className="mt-3 space-y-3 text-sm">
              <a href={`tel:${SUPPORT_PHONE}`} className="flex items-center gap-2.5 text-lg font-semibold transition hover:text-white/80">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10"><Phone className="h-4 w-4" /></span>
                {SUPPORT_PHONE}
              </a>
              <div className="flex items-center gap-2.5 text-white/75">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10"><Clock className="h-4 w-4" /></span>
                {SUPPORT_HOURS}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom bar */}
      <div className="border-t border-white/10 bg-black/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-5 text-xs text-white/60">
          <span>© {new Date().getFullYear()} Mateng Delivery Cargo. All rights reserved.</span>
          <span className="inline-flex items-center gap-1">
            Made with <Heart className="h-3 w-3 fill-red-400 text-red-400" aria-label="love" /> in India
          </span>
          <Link to="/login" className="transition hover:text-white">Staff sign in</Link>
        </div>
      </div>
      <div className="h-[env(safe-area-inset-bottom)] bg-black/10" />
    </footer>
  )
}