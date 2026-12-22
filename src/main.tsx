// /home/claude/cargoflow/src/main.tsx
import React, { Suspense, lazy, useEffect, useState } from 'react'
import ErrorBoundary from './components/ErrorBoundary'
import { installErrorReporting } from './lib/errorReporter'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './index.css'
import { AuthProvider } from './context/AuthContext'
import Layout, { RequireAuth } from './components/Layout'
import PublicLayout from './components/public/PublicLayout'
import { Spinner } from './components/ui'
import { supabase } from './lib/supabase'

installErrorReporting() // crashes, uncaught errors and server errors → Activity Log → Errors

// Each page is downloaded only when it is first opened, so the app starts faster.
const Home = lazy(() => import('./pages/Home'))
const Book = lazy(() => import('./pages/Book'))
const Estimate = lazy(() => import('./pages/Estimate'))
const PayPage = lazy(() => import('./pages/public/PayPage'))
const PrivacyPolicy = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.PrivacyPolicy })))
const TermsOfService = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.TermsOfService })))
const ShippingRefundPolicy = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.ShippingRefundPolicy })))
const ProhibitedItems = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.ProhibitedItems })))
const Login = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Login })))
const Pending = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Pending })))
const Signup = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Signup })))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const ShipmentForm = lazy(() => import('./pages/ShipmentForm'))
const Shipments = lazy(() => import('./pages/Shipments'))
const ShipmentDetail = lazy(() => import('./pages/ShipmentDetail'))
const InvoicePrint = lazy(() => import('./pages/Print').then((m) => ({ default: m.InvoicePrint })))
const LabelPrint = lazy(() => import('./pages/Print').then((m) => ({ default: m.LabelPrint })))
const ReceiptPrint = lazy(() => import('./pages/Print').then((m) => ({ default: m.ReceiptPrint })))
const PublicInvoice = lazy(() => import('./pages/Print').then((m) => ({ default: m.PublicInvoice })))
const BagsPrint = lazy(() => import('./pages/BagsPrint'))
const BulkPrint = lazy(() => import('./pages/BulkPrint'))
const Bags = lazy(() => import('./pages/Bags'))
const BagDetail = lazy(() => import('./pages/BagDetail'))
const ActivityLog = lazy(() => import('./pages/ActivityLog'))
const CashFlow = lazy(() => import('./pages/CashFlow'))
const PaymentNotes = lazy(() => import('./pages/PaymentNotes'))
const ExpenseNotes = lazy(() => import('./pages/ExpenseNotes'))
const Dockets = lazy(() => import('./pages/Dockets'))
const DocketDetail = lazy(() => import('./pages/DocketDetail'))
const Users = lazy(() => import('./pages/Users'))
const Settings = lazy(() => import('./pages/Settings'))
const Customers = lazy(() => import('./pages/Customers'))
const CustomerDetail = lazy(() => import('./pages/CustomerDetail'))
const QuickBooking = lazy(() => import('./pages/QuickBooking'))
const BulkUpload = lazy(() => import('./pages/BulkUpload'))
const Attendance = lazy(() => import('./pages/Attendance'))

/** "/" → public home for visitors, dashboard for signed-in staff. */
function RootGate() {
  const [state, setState] = useState<'loading' | 'in' | 'out'>('loading')
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState(data.session ? 'in' : 'out'))
  }, [])
  if (state === 'loading') return <Spinner />
  return state === 'in' ? <Navigate to="/dashboard" replace /> : <Home />
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ErrorBoundary>
        <Suspense fallback={<Spinner />}>
        <Routes>
          {/* ── public site (no sign-in) ── */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<RootGate />} />
            <Route path="/track" element={<Home />} />
            <Route path="/book" element={<Book />} />
            <Route path="/estimate" element={<Estimate />} />
            <Route path="/pay/:id" element={<PayPage />} />
            {/* legal pages (linked from the footer) */}
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/refund-policy" element={<ShippingRefundPolicy />} />
            <Route path="/prohibited-items" element={<ProhibitedItems />} />
          </Route>

          {/* customer's invoice from the payment message: no sign-in, one invoice per random link */}
          <Route path="/invoice/:token" element={<PublicInvoice />} />

          {/* ── staff only ── */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/pending" element={<Pending />} />

          <Route path="/shipments/:id/invoice" element={<RequireAuth><InvoicePrint /></RequireAuth>} />
          <Route path="/shipments/:id/label" element={<RequireAuth><LabelPrint /></RequireAuth>} />
          <Route path="/shipments/:id/receipt" element={<RequireAuth><ReceiptPrint /></RequireAuth>} />
          <Route path="/bags/print" element={<RequireAuth><BagsPrint /></RequireAuth>} />
          <Route path="/shipments/print" element={<RequireAuth><BulkPrint /></RequireAuth>} />

          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/shipments" element={<Shipments />} />
            <Route path="/shipments/new" element={<RequireAuth jobs={['booking']}><ShipmentForm /></RequireAuth>} />
            <Route path="/shipments/:id" element={<ShipmentDetail />} />
            <Route path="/shipments/:id/edit" element={<RequireAuth jobs={['booking', 'accounts']}><ShipmentForm /></RequireAuth>} />
            <Route path="/quick-booking" element={<RequireAuth jobs={['booking', 'quick_booking']}><QuickBooking /></RequireAuth>} />
            <Route path="/bulk-upload" element={<RequireAuth jobs={['booking', 'quick_booking']}><BulkUpload /></RequireAuth>} />
            <Route path="/attendance" element={<Attendance />} />
            <Route path="/bags" element={<Bags />} />
            <Route path="/activity" element={<ActivityLog />} />
            <Route path="/cashflow" element={<RequireAuth jobs={['accounts', 'reports', 'cashflow']}><CashFlow /></RequireAuth>} />
            <Route path="/payment-notes" element={<PaymentNotes />} />
            <Route path="/expense-notes" element={<ExpenseNotes />} />
            <Route path="/dockets" element={<RequireAuth jobs={['dockets']}><Dockets /></RequireAuth>} />
            <Route path="/dockets/:id" element={<RequireAuth jobs={['dockets']}><DocketDetail /></RequireAuth>} />
            <Route path="/bags/:id" element={<BagDetail />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/customers/:id" element={<CustomerDetail />} />
            <Route path="/users" element={<RequireAuth jobs={['admin']}><Users /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth jobs={['admin']}><Settings /></RequireAuth>} />
          </Route>
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>,
)