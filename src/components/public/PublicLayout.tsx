// /home/claude/cargoflow/src/components/public/PublicLayout.tsx
import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Header from './Header'
import CtaBanner from './CtaBanner'
import Footer from './Footer'

/** Shell for every public page: header on top, page content, "Ready to ship?" section, footer. */
export default function PublicLayout() {
  const { pathname, hash } = useLocation()

  // scroll to #section links (e.g. /#contact), otherwise to the top on page change
  useEffect(() => {
    if (hash) {
      const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
      return () => clearTimeout(t)
    }
    window.scrollTo(0, 0)
  }, [pathname, hash])

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900 antialiased">
      <Header />
      <main className="flex-1 pt-16"><Outlet /></main>
      <CtaBanner />
      <Footer />
    </div>
  )
}