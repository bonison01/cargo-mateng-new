// /home/claude/cargoflow/src/components/icons.tsx
// One simple outline icon set (Lucide) used everywhere instead of emoji.
import type { ComponentType } from 'react'
import {
  ArrowLeftRight, ArrowUpDown, Ban, Boxes, Building2, Calculator, Calendar, Camera, Clock, Copy, Download, Eye, Flag,
  History, Hourglass, House, Inbox, LayoutDashboard, Lock, MapPin, Menu, Navigation, Package, PackageSearch, Pencil,
  Phone, Plane, Plus, Printer, Receipt, RotateCcw, Scale, Search, Settings, SlidersHorizontal, StickyNote, Tag,
  TriangleAlert, Truck, User, Users, Zap, FilePlus2, type LucideProps,
} from 'lucide-react'

const mk = (C: ComponentType<LucideProps>, size = 17) => {
  const Icon = (p: LucideProps) => <C size={size} strokeWidth={2} aria-hidden {...p} className={`inline-block shrink-0 align-[-3px] ${p.className ?? ''}`} />
  return Icon
}

export const Ic = {
  Print: mk(Printer), Pin: mk(MapPin), Quick: mk(Zap), Phone: mk(Phone), Bag: mk(Package), Weigh: mk(Scale),
  Receipt: mk(Receipt), Camera: mk(Camera), Label: mk(Tag), Warn: mk(TriangleAlert), Plane: mk(Plane), Menu: mk(Menu),
  Download: mk(Download), Swap: mk(ArrowLeftRight), SwapV: mk(ArrowUpDown), Truck: mk(Truck), Search: mk(Search),
  Eye: mk(Eye), Home: mk(House), Edit: mk(Pencil), Filters: mk(SlidersHorizontal), Calc: mk(Calculator), Clock: mk(Clock),
  Lock: mk(Lock), Inbox: mk(Inbox), Note: mk(StickyNote), History: mk(History), Copy: mk(Copy), Users: mk(Users),
  User: mk(User), Building: mk(Building2), Ban: mk(Ban), Flag: mk(Flag), Dashboard: mk(LayoutDashboard),
  Hourglass: mk(Hourglass), Track: mk(Navigation), Plus: mk(Plus), Reset: mk(RotateCcw), Settings: mk(Settings),
  Boxes: mk(Boxes), Shipments: mk(PackageSearch), NewBooking: mk(FilePlus2), Calendar: mk(Calendar),
}
export type IconName = keyof typeof Ic

/** Red PDF file icon for "Tax invoice" buttons. Grey when the invoice isn't final yet. */
export function PdfIcon({ size = 18, muted = false, className = '' }: { size?: number; muted?: boolean; className?: string }) {
  const c = muted ? '#cbd5e1' : '#dc2626'
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={`inline-block shrink-0 align-[-3px] ${className}`}>
      <path d="M6 2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill={muted ? '#f1f5f9' : '#fef2f2'} stroke={c} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M14.5 2v5.5H20" fill="none" stroke={c} strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="1.5" y="11" width="15" height="8" rx="1.6" fill={c} />
      <text x="9" y="17.3" textAnchor="middle" fontSize="6.2" fontWeight="800" fontFamily="ui-sans-serif, system-ui, Arial" fill="#fff" letterSpacing=".2">PDF</text>
    </svg>
  )
}