// /home/claude/cargoflow/src/main.tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import { AuthProvider } from './context/AuthContext'
import Layout, { RequireAuth } from './components/Layout'
import { Login, Pending, Signup } from './pages/Auth'
import Dashboard from './pages/Dashboard'
import ShipmentForm from './pages/ShipmentForm'
import Shipments from './pages/Shipments'
import ShipmentDetail from './pages/ShipmentDetail'
import { InvoicePrint, LabelPrint, ReceiptPrint } from './pages/Print'
import Bags from './pages/Bags'
import BagDetail from './pages/BagDetail'
import ActivityLog from './pages/ActivityLog'
import CashFlow from './pages/CashFlow'
import PaymentNotes from './pages/PaymentNotes'
import Dockets from './pages/Dockets'
import DocketDetail from './pages/DocketDetail'
import Users from './pages/Users'
import Settings from './pages/Settings'
import Track from './pages/Track'
import Customers from './pages/Customers'
import CustomerDetail from './pages/CustomerDetail'
import QuickBooking from './pages/QuickBooking'
import Attendance from './pages/Attendance'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/pending" element={<Pending />} />
          <Route path="/track" element={<Track />} />

          <Route path="/shipments/:id/invoice" element={<RequireAuth><InvoicePrint /></RequireAuth>} />
          <Route path="/shipments/:id/label" element={<RequireAuth><LabelPrint /></RequireAuth>} />
          <Route path="/shipments/:id/receipt" element={<RequireAuth><ReceiptPrint /></RequireAuth>} />

          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="/shipments" element={<Shipments />} />
            <Route path="/shipments/new" element={<RequireAuth jobs={['booking']}><ShipmentForm /></RequireAuth>} />
            <Route path="/shipments/:id" element={<ShipmentDetail />} />
            <Route path="/shipments/:id/edit" element={<RequireAuth jobs={['booking', 'accounts']}><ShipmentForm /></RequireAuth>} />
            <Route path="/quick-booking" element={<RequireAuth jobs={['booking', 'quick_booking']}><QuickBooking /></RequireAuth>} />
            <Route path="/attendance" element={<Attendance />} />
            <Route path="/bags" element={<Bags />} />
            <Route path="/activity" element={<ActivityLog />} />
            <Route path="/cashflow" element={<RequireAuth jobs={['accounts', 'reports', 'cashflow']}><CashFlow /></RequireAuth>} />
            <Route path="/payment-notes" element={<PaymentNotes />} />
            <Route path="/dockets" element={<RequireAuth jobs={['dockets']}><Dockets /></RequireAuth>} />
            <Route path="/dockets/:id" element={<RequireAuth jobs={['dockets']}><DocketDetail /></RequireAuth>} />
            <Route path="/bags/:id" element={<BagDetail />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/customers/:id" element={<CustomerDetail />} />
            <Route path="/users" element={<RequireAuth jobs={['admin']}><Users /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth jobs={['admin']}><Settings /></RequireAuth>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>,
)