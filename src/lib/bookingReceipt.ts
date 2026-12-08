// /home/claude/cargoflow/src/lib/bookingReceipt.ts
// Printable "estimate receipt" for a public booking. Opens a clean page in a new tab and starts the
// print dialog, so the customer can print it or choose "Save as PDF" (like the receipts on the Shipments page).

export interface BookingReceipt {
  awb: string | null
  ref: string
  originPin: string
  originPlace: string
  destPin: string
  destPlace: string
  senderName: string
  senderPhone: string
  senderAddress: string
  receiverName: string
  receiverPhone: string
  receiverAddress: string
  goods: string
  boxes: number
  restricted: number
  weight: number
  service: string
  pickup: boolean
  estimate: number | null
}

const SUPPORT_PHONE = '6009709928'
const SUPPORT_HOURS = '9 AM – 5 PM'

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const money = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 })

function html(r: BookingReceipt) {
  const date = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  const id = r.awb ?? r.ref
  const idLabel = r.awb ? 'AWB number' : 'Reference number'
  const route = `${[r.originPlace, r.originPin].filter(Boolean).join(' · ')} → ${[r.destPlace, r.destPin].filter(Boolean).join(' · ')}`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Estimate ${esc(id)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 13px; line-height: 1.45; }
  .sheet { max-width: 760px; margin: 0 auto; padding: 24px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1f4e14; padding-bottom: 14px; }
  .brand { font-size: 28px; font-weight: 800; letter-spacing: -0.5px; color: #1f4e14; }
  .brand small { display: block; font-size: 11px; font-weight: 500; letter-spacing: 0; color: #64748b; }
  .doc { text-align: right; }
  .doc h1 { margin: 0; font-size: 16px; text-transform: uppercase; letter-spacing: 1.5px; }
  .doc div { color: #64748b; margin-top: 2px; }
  .idbox { margin: 18px 0; padding: 14px 18px; border: 1px solid #cfe3c8; background: #f1f8ee; border-radius: 10px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .idbox .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 1.2px; color: #475569; }
  .idbox .val { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 26px; font-weight: 700; letter-spacing: 1px; color: #1f4e14; }
  .route { text-align: right; font-weight: 600; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
  .card h2 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.2px; color: #64748b; }
  .card .name { font-weight: 700; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e2e8f0; }
  th { width: 38%; color: #64748b; font-weight: 500; }
  .total { margin-top: 16px; display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-radius: 10px; background: #0f172a; color: #fff; }
  .total .amt { font-size: 24px; font-weight: 700; }
  .total .sub { font-size: 11px; opacity: .7; }
  .note { margin-top: 14px; padding: 10px 14px; border-radius: 10px; background: #fffbeb; border: 1px solid #fde68a; color: #78350f; font-size: 12px; }
  .foot { margin-top: 22px; padding-top: 12px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 12px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .actions { margin-bottom: 16px; display: flex; gap: 10px; align-items: center; }
  .actions button { background: #1f4e14; color: #fff; border: 0; border-radius: 999px; padding: 10px 18px; font-size: 13px; font-weight: 600; cursor: pointer; }
  .actions span { color: #64748b; font-size: 12px; }
  @media print { .actions { display: none; } .sheet { padding: 0; } }
</style>
</head>
<body>
<div class="sheet">
  <div class="actions">
    <button onclick="window.print()">Print / Save as PDF</button>
    <span>In the print window, choose “Save as PDF” as the destination to download this receipt.</span>
  </div>

  <div class="top">
    <div class="brand">mateng<small>Mateng Delivery Cargo</small></div>
    <div class="doc"><h1>Estimate receipt</h1><div>Date: ${esc(date)}</div></div>
  </div>

  <div class="idbox">
    <div><div class="lbl">${idLabel}</div><div class="val">${esc(id)}</div></div>
    <div class="route">${esc(route)}</div>
  </div>

  <div class="grid">
    <div class="card">
      <h2>Sender</h2>
      <div class="name">${esc(r.senderName)}</div>
      <div>${esc(r.senderPhone)}</div>
      <div>${esc(r.senderAddress)}</div>
    </div>
    <div class="card">
      <h2>Receiver</h2>
      <div class="name">${esc(r.receiverName)}</div>
      <div>${esc(r.receiverPhone)}</div>
      <div>${esc(r.receiverAddress)}</div>
    </div>
  </div>

  <table>
    <tr><th>Contents</th><td>${esc(r.goods)}</td></tr>
    <tr><th>Boxes</th><td>${esc(r.boxes)}${r.restricted > 0 ? ` (${esc(r.restricted)} with battery, cosmetic, powder or liquid)` : ''}</td></tr>
    <tr><th>Approx. weight</th><td>${esc(r.weight)} kg</td></tr>
    <tr><th>Service</th><td>${esc(r.service)}</td></tr>
    <tr><th>Pickup from sender</th><td>${r.pickup ? 'Yes' : 'No (drop-off at our office)'}</td></tr>
    ${r.awb ? `<tr><th>Reference</th><td>${esc(r.ref)}</td></tr>` : ''}
  </table>

  ${r.estimate != null ? `<div class="total"><div><div>Estimated freight</div><div class="sub">excluding GST</div></div><div class="amt">${money(r.estimate)}</div></div>` : ''}

  <div class="note">
    This is an <b>estimate</b>, not a tax invoice. The final charges are confirmed after the parcel is weighed, and GST is added to the final invoice.
  </div>

  <div class="foot">
    <span>Track your parcel on our website with the number above.</span>
    <span>Support: <b>${SUPPORT_PHONE}</b> (${SUPPORT_HOURS})</span>
  </div>
</div>
<script>window.addEventListener('load', function () { setTimeout(function () { window.print() }, 350) })</script>
</body>
</html>`
}

/** Open the receipt in a new tab and start printing. */
export function openBookingReceipt(r: BookingReceipt) {
  const w = window.open('', '_blank')
  if (!w) { alert('Please allow pop-ups for this site to download the receipt.'); return }
  w.document.open()
  w.document.write(html(r))
  w.document.close()
}