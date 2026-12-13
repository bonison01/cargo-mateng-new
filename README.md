<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → paste and run `supabase/schema.sql`.
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.



<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → run, in order: `supabase/schema.sql`, `supabase/002_customers_billing.sql`, `supabase/003_locations_attendance_quick.sql`.
   (Already ran the earlier ones? Just run the newer file(s). Each is safe to re-run.)
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Booking flow (v2)

1. **Route first**: enter origin and destination PIN codes (default 110001 Delhi → 795001 Imphal, changeable in Settings).
   City and state fill in automatically from the India Post API; if that's unreachable, the state comes from the PIN prefix.
2. Sender and receiver details: pick from the customer list or type them in, with "Same as sender/receiver" copy buttons and a "Save as customer" option.
3. **Billing address** (same as sender, same as receiver, or another party/customer) and **shipping address** (same as receiver, or a different one).
4. Parcels: editable chargeable weight (reset to auto any time), optional photos (stored in the private `parcel-photos` bucket), optional third-party carrier tracking.
5. Modes: pickup required / door delivery required.
6. Charges now include handling and extra-mile delivery. GST is IGST or CGST+SGST depending on whether the bill-to state matches your company state (from Settings).
7. "Amount received now" records a payment at booking (defaults to the full amount for Prepaid).

## Locations, access & attendance (v3)

- **Business Settings → Company locations**: add each branch with its PIN code, address and GPS point plus an attendance radius ("Use my current position" fills in the GPS).
- **Users & Access**: for each user, the admin ticks page access (jobs: Booking, Quick Booking, Operations, Accounts, Reports, HR/Attendance, Admin) and **location access** (specific branches, or all). A user only sees shipments, parcels, tracking events and invoice dues for their locations. Shipments created before v3 have no location and stay visible to everyone.
- Users with more than one location pick their working location in the top bar.
- **Attendance**: Check in / Check out asks for the device location (required) and an optional selfie. The server matches the punch to the nearest assigned branch and marks it on-site or off-site. Admin and HR see a team report with first-in, last-out, hours, map links, photos and CSV export.

## Quick booking

- Asks only for receiver, product type, an optional photo, pickup/delivery required, an optional billing address and the estimated weight.
- The **sender PIN is the user's location PIN** (set per location in Business Settings; users with no location use the fallback PIN).
- An AWB / consignment number is generated immediately and the label can be printed right away.
- The booking is flagged **⚡ needs details**. In Shipments, filter on it and use **⚖ Weigh** to enter actual weight and dimensions, adjust chargeable weight and price it. Use **Edit** for full sender and other details.

## Customers & dues (B2B)

- **Customers & Dues** page: billed, paid, due and overdue per customer, credit limit and credit days.
- Customer page: invoice list with paid/balance/due date (Paid · Partial · Unpaid · Overdue), payments history, **Record payment** against an invoice or on account.
- Credit bookings must be billed to a customer, and the form warns when a booking takes a customer over their credit limit.
- Invoices show the amount received and the balance due.

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.




<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → run, in order: `supabase/schema.sql`, `supabase/002_customers_billing.sql`, `supabase/003_locations_attendance_quick.sql`, `supabase/004_finalize_bags.sql`.
   (Already ran the earlier ones? Just run the newer file(s). Each is safe to re-run.)
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Booking flow (v2)

1. **Route first**: enter origin and destination PIN codes (default 110001 Delhi → 795001 Imphal, changeable in Settings).
   City and state fill in automatically from the India Post API; if that's unreachable, the state comes from the PIN prefix.
2. Sender and receiver details: pick from the customer list or type them in, with "Same as sender/receiver" copy buttons and a "Save as customer" option.
3. **Billing address** (same as sender, same as receiver, or another party/customer) and **shipping address** (same as receiver, or a different one).
4. Parcels: editable chargeable weight (reset to auto any time), optional photos (stored in the private `parcel-photos` bucket), optional third-party carrier tracking.
5. Modes: pickup required / door delivery required.
6. Charges now include handling and extra-mile delivery. GST is IGST or CGST+SGST depending on whether the bill-to state matches your company state (from Settings).
7. "Amount received now" records a payment at booking (defaults to the full amount for Prepaid).

## Locations, access & attendance (v3)

- **Business Settings → Company locations**: add each branch with its PIN code, address and GPS point plus an attendance radius ("Use my current position" fills in the GPS).
- **Users & Access**: for each user, the admin ticks page access (jobs: Booking, Quick Booking, Operations, Accounts, Reports, HR/Attendance, Admin) and **location access** (specific branches, or all). A user only sees shipments, parcels, tracking events and invoice dues for their locations. Shipments created before v3 have no location and stay visible to everyone.
- Users with more than one location pick their working location in the top bar.
- **Attendance**: Check in / Check out asks for the device location (required) and an optional selfie. The server matches the punch to the nearest assigned branch and marks it on-site or off-site. Admin and HR see a team report with first-in, last-out, hours, map links, photos and CSV export.

## Quick booking

- Asks only for receiver, product type, an optional photo, pickup/delivery required, an optional billing address and the estimated weight.
- The **sender PIN is the user's location PIN** (set per location in Business Settings; users with no location use the fallback PIN).
- An AWB / consignment number is generated immediately and the label can be printed right away.
- The booking is flagged **⚡ needs details**. In Shipments, filter on it and use **⚖ Weigh** to enter actual weight and dimensions, adjust chargeable weight and price it. Use **Edit** for full sender and other details.

## Receipt → final invoice, edit popup, bags (v4)

- Every new booking first gets a **booking receipt** (🧾) showing only the *estimated* invoice value.
- **⚖ Finalize** (Shipments table or shipment page): enter actual weight and size, rates and charges, and the **final invoice value**. A typed final value is reached by adjusting "other charges" before GST, so the tax stays correct.
- Finalizing locks weight and charges. Only after that can the **tax invoice** be printed. Accounts can un-finalize.
- Bookings that existed before v4 (other than quick bookings) were marked finalized automatically.
- **Edit** in the table opens a popup (Sender / Receiver / Shipment tabs), including the bag code. "Open full form" is still there.
- **Bags** module: *New bag* generates a code like `BAG2611220001`. Scan or type AWBs (box AWBs work) to add bookings. Each booking's bag code shows in the Shipments table and on the shipment page.
- Bag status: Open → Sealed → Dispatched → Received → Closed. Dispatching or receiving a bag adds an "In Transit" tracking event to every booking in it. Bookings can only be added or removed while the bag is Open.
- Quick booking now asks for the **number of boxes**: each box gets its own AWB (`AWB-01`, `-02`…) and the estimated weight is split across them. There's also a **Clear** button.
- **Users & Access → Edit access**: popup to change status, permissions and locations, including the default location for any user. Disabled users can be re-enabled.

## Customers & dues (B2B)

- **Customers & Dues** page: billed, paid, due and overdue per customer, credit limit and credit days.
- Customer page: invoice list with paid/balance/due date (Paid · Partial · Unpaid · Overdue), payments history, **Record payment** against an invoice or on account.
- Credit bookings must be billed to a customer, and the form warns when a booking takes a customer over their credit limit.
- Invoices show the amount received and the balance due.

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.



<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → run, in order: `supabase/schema.sql`, `supabase/002_customers_billing.sql`, `supabase/003_locations_attendance_quick.sql`, `supabase/004_finalize_bags.sql`.
   (Already ran the earlier ones? Just run the newer file(s). Each is safe to re-run.)
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Booking flow (v2)

1. **Route first**: enter origin and destination PIN codes (default 110001 Delhi → 795001 Imphal, changeable in Settings).
   City and state fill in automatically from the India Post API; if that's unreachable, the state comes from the PIN prefix.
2. Sender and receiver details: pick from the customer list or type them in, with "Same as sender/receiver" copy buttons and a "Save as customer" option.
3. **Billing address** (same as sender, same as receiver, or another party/customer) and **shipping address** (same as receiver, or a different one).
4. Parcels: editable chargeable weight (reset to auto any time), optional photos (stored in the private `parcel-photos` bucket), optional third-party carrier tracking.
5. Modes: pickup required / door delivery required.
6. Charges now include handling and extra-mile delivery. GST is IGST or CGST+SGST depending on whether the bill-to state matches your company state (from Settings).
7. "Amount received now" records a payment at booking (defaults to the full amount for Prepaid).

## Locations, access & attendance (v3)

- **Business Settings → Company locations**: add each branch with its PIN code, address and GPS point plus an attendance radius ("Use my current position" fills in the GPS).
- **Users & Access**: for each user, the admin ticks page access (jobs: Booking, Quick Booking, Operations, Accounts, Reports, HR/Attendance, Admin) and **location access** (specific branches, or all). A user only sees shipments, parcels, tracking events and invoice dues for their locations. Shipments created before v3 have no location and stay visible to everyone.
- Users with more than one location pick their working location in the top bar.
- **Attendance**: Check in / Check out asks for the device location (required) and an optional selfie. The server matches the punch to the nearest assigned branch and marks it on-site or off-site. Admin and HR see a team report with first-in, last-out, hours, map links, photos and CSV export.

## Quick booking

- Asks only for receiver, product type, an optional photo, pickup/delivery required, an optional billing address and the estimated weight.
- The **sender PIN is the user's location PIN** (set per location in Business Settings; users with no location use the fallback PIN).
- An AWB / consignment number is generated immediately and the label can be printed right away.
- The booking is flagged **⚡ needs details**. In Shipments, filter on it and use **⚖ Weigh** to enter actual weight and dimensions, adjust chargeable weight and price it. Use **Edit** for full sender and other details.

## Receipt → final invoice, edit popup, bags (v4)

- Every new booking first gets a **booking receipt** (🧾) showing only the *estimated* invoice value.
- **⚖ Finalize** (Shipments table or shipment page): enter actual weight and size, rates and charges, and the **final invoice value**. A typed final value is reached by adjusting "other charges" before GST, so the tax stays correct.
- Finalizing locks weight and charges. Only after that can the **tax invoice** be printed. Accounts can un-finalize.
- Bookings that existed before v4 (other than quick bookings) were marked finalized automatically.
- **Edit** in the table opens a popup (Sender / Receiver / Shipment tabs), including the bag code. "Open full form" is still there.
- **Bags** module: *New bag* generates a code like `BAG2611220001`. Scan or type AWBs (box AWBs work) to add bookings. Each booking's bag code shows in the Shipments table and on the shipment page.
- Bag status: Open → Sealed → Dispatched → Received → Closed. Dispatching or receiving a bag adds an "In Transit" tracking event to every booking in it. Bookings can only be added or removed while the bag is Open.
- Quick booking now asks for the **number of boxes**: each box gets its own AWB (`AWB-01`, `-02`…) and the estimated weight is split across them. There's also a **Clear** button.
- **Users & Access → Edit access**: popup to change status, permissions and locations, including the default location for any user. Disabled users can be re-enabled.

## v5 UI updates (no database change)

- **Edit** popup now contains the complete booking form: route, parties, billing/shipping, product, parcels, photos, modes, charges, plus the bag code. When the invoice is finalized, parcels and charges are locked.
- Sidebar can be hidden (« button, ☰ to bring it back, or Ctrl/⌘ + B). The choice is remembered.
- Shipments table redesigned:
  - **Search** across AWB/box AWB, invoice, names, companies, phones, emails, cities, PINs, GSTINs, bag code and carrier tracking.
  - **Filters:** status tabs with counts, date presets (Today, 7/30 days, this or last month, custom), In a bag / No bag, Needs details, plus mode, payment, invoice state and location under More filters. Active filters show as removable chips.
  - **Bag ID** column.
  - **Bulk actions:** select rows → 🎒 Add to bag (existing or new bag).
- Bag page: **scan** with a USB/Bluetooth scanner or the device **camera** (Chrome/Android), or **choose from shipments without a bag** with checkboxes.

## Customers & dues (B2B)

- **Customers & Dues** page: billed, paid, due and overdue per customer, credit limit and credit days.
- Customer page: invoice list with paid/balance/due date (Paid · Partial · Unpaid · Overdue), payments history, **Record payment** against an invoice or on account.
- Credit bookings must be billed to a customer, and the form warns when a booking takes a customer over their credit limit.
- Invoices show the amount received and the balance due.

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.


<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → run, in order: `supabase/schema.sql`, `supabase/002_customers_billing.sql`, `supabase/003_locations_attendance_quick.sql`, `supabase/004_finalize_bags.sql`, `supabase/005_rates_bagmoves_activity.sql`, `supabase/006_bag_controls_status.sql`.
   (Already ran the earlier ones? Just run the newer file(s). Each is safe to re-run.)
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Booking flow (v2)

1. **Route first**: enter origin and destination PIN codes (default 110001 Delhi → 795001 Imphal, changeable in Settings).
   City and state fill in automatically from the India Post API; if that's unreachable, the state comes from the PIN prefix.
2. Sender and receiver details: pick from the customer list or type them in, with "Same as sender/receiver" copy buttons and a "Save as customer" option.
3. **Billing address** (same as sender, same as receiver, or another party/customer) and **shipping address** (same as receiver, or a different one).
4. Parcels: editable chargeable weight (reset to auto any time), optional photos (stored in the private `parcel-photos` bucket), optional third-party carrier tracking.
5. Modes: pickup required / door delivery required.
6. Charges now include handling and extra-mile delivery. GST is IGST or CGST+SGST depending on whether the bill-to state matches your company state (from Settings).
7. "Amount received now" records a payment at booking (defaults to the full amount for Prepaid).

## Locations, access & attendance (v3)

- **Business Settings → Company locations**: add each branch with its PIN code, address and GPS point plus an attendance radius ("Use my current position" fills in the GPS).
- **Users & Access**: for each user, the admin ticks page access (jobs: Booking, Quick Booking, Operations, Accounts, Reports, HR/Attendance, Admin) and **location access** (specific branches, or all). A user only sees shipments, parcels, tracking events and invoice dues for their locations. Shipments created before v3 have no location and stay visible to everyone.
- Users with more than one location pick their working location in the top bar.
- **Attendance**: Check in / Check out asks for the device location (required) and an optional selfie. The server matches the punch to the nearest assigned branch and marks it on-site or off-site. Admin and HR see a team report with first-in, last-out, hours, map links, photos and CSV export.

## Quick booking

- Asks only for receiver, product type, an optional photo, pickup/delivery required, an optional billing address and the estimated weight.
- The **sender PIN is the user's location PIN** (set per location in Business Settings; users with no location use the fallback PIN).
- An AWB / consignment number is generated immediately and the label can be printed right away.
- The booking is flagged **⚡ needs details**. In Shipments, filter on it and use **⚖ Weigh** to enter actual weight and dimensions, adjust chargeable weight and price it. Use **Edit** for full sender and other details.

## Receipt → final invoice, edit popup, bags (v4)

- Every new booking first gets a **booking receipt** (🧾) showing only the *estimated* invoice value.
- **⚖ Finalize** (Shipments table or shipment page): enter actual weight and size, rates and charges, and the **final invoice value**. A typed final value is reached by adjusting "other charges" before GST, so the tax stays correct.
- Finalizing locks weight and charges. Only after that can the **tax invoice** be printed. Accounts can un-finalize.
- Bookings that existed before v4 (other than quick bookings) were marked finalized automatically.
- **Edit** in the table opens a popup (Sender / Receiver / Shipment tabs), including the bag code. "Open full form" is still there.
- **Bags** module: *New bag* generates a code like `BAG2611220001`. Scan or type AWBs (box AWBs work) to add bookings. Each booking's bag code shows in the Shipments table and on the shipment page.
- Bag status: Open → Sealed → Dispatched → Received → Closed. Dispatching or receiving a bag adds an "In Transit" tracking event to every booking in it. Bookings can only be added or removed while the bag is Open.
- Quick booking now asks for the **number of boxes**: each box gets its own AWB (`AWB-01`, `-02`…) and the estimated weight is split across them. There's also a **Clear** button.
- **Users & Access → Edit access**: popup to change status, permissions and locations, including the default location for any user. Disabled users can be re-enabled.

## v5 UI updates (no database change)

- **Edit** popup now contains the complete booking form: route, parties, billing/shipping, product, parcels, photos, modes, charges, plus the bag code. When the invoice is finalized, parcels and charges are locked.
- Sidebar can be hidden (« button, ☰ to bring it back, or Ctrl/⌘ + B). The choice is remembered.
- Shipments table redesigned:
  - **Search** across AWB/box AWB, invoice, names, companies, phones, emails, cities, PINs, GSTINs, bag code and carrier tracking.
  - **Filters:** status tabs with counts, date presets (Today, 7/30 days, this or last month, custom), In a bag / No bag, Needs details, plus mode, payment, invoice state and location under More filters. Active filters show as removable chips.
  - **Bag ID** column.
  - **Bulk actions:** select rows → 🎒 Add to bag (existing or new bag).
- Bag page: **scan** with a USB/Bluetooth scanner or the device **camera** (Chrome/Android), or **choose from shipments without a bag** with checkboxes.

## v6: rate card, bag movements, activity log

- **Business Settings → Charges & rate card**:
  - **Zones** are PIN prefixes (e.g. `11` = Delhi, `795` = Manipur), with states as a fallback. Tick **Extra-mile zone** for ODA PINs; an extra-mile zone sits on top of the normal zone and only adds charges.
  - **Rate cards** (From zone → To zone, optional mode/service) set ₹/kg, minimum kg, minimum freight, docket and fuel %. The most specific match wins; add a catch-all card with From = Any and To = Any.
  - **Extra charges** are rules that fill a charge field (pickup, handling, extra-mile, COD, insurance, other) as fixed ₹, ₹/kg, ₹/box or a % of freight/declared value/COD amount. Each rule can apply always, or only for pickup, delivery, COD, fragile or extra-mile, and can be limited by zone or mode. New charge types can be added later as rules.
  - **Test a quote** shows exactly which zone, card and rules apply.
- New bookings, quick bookings (estimate) and **⚖ Finalize** price automatically from the rate card. Editing any amount switches that booking to manual; tick "Auto-price" to recalculate.
- **Bags**: click a bag's status (list or detail page) to set any status (Sealed, Dispatched, In Transit, Arrived at Warehouse, Out for Delivery, Received, Closed) plus the warehouse/hub. Every booking in the bag gets a tracking update with that location at the same time. The bag detail page shows the movement history.
- **Activity Log** (menu): every create, update and delete on bookings, status updates, payments, bags, customers, users, locations, settings, rates and attendance, plus sign-ins and prints, with who, when and the changed fields (before → after).
  - Admins and users with the new **Activity Log** permission see everyone's activity; other users see only their own.
  - Admins also see an Activity section on each shipment.
- Shipments table: 🏷 label icon on every row, and 👁 **Quick view** (or click the AWB) opens the full booking details in a side panel.
- Side menu collapses to icons (« at the bottom, ☰ in the top bar, or Ctrl/⌘ + B).

## Bag-controlled status (v7)

While a booking is in a bag that isn't yet **Received** at the destination warehouse, its status can only change by updating the bag (Bags → status). The database enforces this; in Shipments the status shows a lock and "via bag". After the bag is Received (or Closed), each booking's status (Out for Delivery, Delivered, RTO…) is updated individually. Bookings not in any bag can be updated directly as before.

## Customers & dues (B2B)

- **Customers & Dues** page: billed, paid, due and overdue per customer, credit limit and credit days.
- Customer page: invoice list with paid/balance/due date (Paid · Partial · Unpaid · Overdue), payments history, **Record payment** against an invoice or on account.
- Credit bookings must be billed to a customer, and the form warns when a booking takes a customer over their credit limit.
- Invoices show the amount received and the balance due.

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.# cargo-mateng



<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → run, in order: `supabase/schema.sql`, `supabase/002_customers_billing.sql`, `supabase/003_locations_attendance_quick.sql`, `supabase/004_finalize_bags.sql`, `supabase/005_rates_bagmoves_activity.sql`, `supabase/006_bag_controls_status.sql`, `supabase/007_cashflow_notes_dockets.sql`.
   (Already ran the earlier ones? Just run the newer file(s). Each is safe to re-run.)
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Booking flow (v2)

1. **Route first**: enter origin and destination PIN codes (default 110001 Delhi → 795001 Imphal, changeable in Settings).
   City and state fill in automatically from the India Post API; if that's unreachable, the state comes from the PIN prefix.
2. Sender and receiver details: pick from the customer list or type them in, with "Same as sender/receiver" copy buttons and a "Save as customer" option.
3. **Billing address** (same as sender, same as receiver, or another party/customer) and **shipping address** (same as receiver, or a different one).
4. Parcels: editable chargeable weight (reset to auto any time), optional photos (stored in the private `parcel-photos` bucket), optional third-party carrier tracking.
5. Modes: pickup required / door delivery required.
6. Charges now include handling and extra-mile delivery. GST is IGST or CGST+SGST depending on whether the bill-to state matches your company state (from Settings).
7. "Amount received now" records a payment at booking (defaults to the full amount for Prepaid).

## Locations, access & attendance (v3)

- **Business Settings → Company locations**: add each branch with its PIN code, address and GPS point plus an attendance radius ("Use my current position" fills in the GPS).
- **Users & Access**: for each user, the admin ticks page access (jobs: Booking, Quick Booking, Operations, Accounts, Reports, HR/Attendance, Admin) and **location access** (specific branches, or all). A user only sees shipments, parcels, tracking events and invoice dues for their locations. Shipments created before v3 have no location and stay visible to everyone.
- Users with more than one location pick their working location in the top bar.
- **Attendance**: Check in / Check out asks for the device location (required) and an optional selfie. The server matches the punch to the nearest assigned branch and marks it on-site or off-site. Admin and HR see a team report with first-in, last-out, hours, map links, photos and CSV export.

## Quick booking

- Asks only for receiver, product type, an optional photo, pickup/delivery required, an optional billing address and the estimated weight.
- The **sender PIN is the user's location PIN** (set per location in Business Settings; users with no location use the fallback PIN).
- An AWB / consignment number is generated immediately and the label can be printed right away.
- The booking is flagged **⚡ needs details**. In Shipments, filter on it and use **⚖ Weigh** to enter actual weight and dimensions, adjust chargeable weight and price it. Use **Edit** for full sender and other details.

## Receipt → final invoice, edit popup, bags (v4)

- Every new booking first gets a **booking receipt** (🧾) showing only the *estimated* invoice value.
- **⚖ Finalize** (Shipments table or shipment page): enter actual weight and size, rates and charges, and the **final invoice value**. A typed final value is reached by adjusting "other charges" before GST, so the tax stays correct.
- Finalizing locks weight and charges. Only after that can the **tax invoice** be printed. Accounts can un-finalize.
- Bookings that existed before v4 (other than quick bookings) were marked finalized automatically.
- **Edit** in the table opens a popup (Sender / Receiver / Shipment tabs), including the bag code. "Open full form" is still there.
- **Bags** module: *New bag* generates a code like `BAG2611220001`. Scan or type AWBs (box AWBs work) to add bookings. Each booking's bag code shows in the Shipments table and on the shipment page.
- Bag status: Open → Sealed → Dispatched → Received → Closed. Dispatching or receiving a bag adds an "In Transit" tracking event to every booking in it. Bookings can only be added or removed while the bag is Open.
- Quick booking now asks for the **number of boxes**: each box gets its own AWB (`AWB-01`, `-02`…) and the estimated weight is split across them. There's also a **Clear** button.
- **Users & Access → Edit access**: popup to change status, permissions and locations, including the default location for any user. Disabled users can be re-enabled.

## v5 UI updates (no database change)

- **Edit** popup now contains the complete booking form: route, parties, billing/shipping, product, parcels, photos, modes, charges, plus the bag code. When the invoice is finalized, parcels and charges are locked.
- Sidebar can be hidden (« button, ☰ to bring it back, or Ctrl/⌘ + B). The choice is remembered.
- Shipments table redesigned:
  - **Search** across AWB/box AWB, invoice, names, companies, phones, emails, cities, PINs, GSTINs, bag code and carrier tracking.
  - **Filters:** status tabs with counts, date presets (Today, 7/30 days, this or last month, custom), In a bag / No bag, Needs details, plus mode, payment, invoice state and location under More filters. Active filters show as removable chips.
  - **Bag ID** column.
  - **Bulk actions:** select rows → 🎒 Add to bag (existing or new bag).
- Bag page: **scan** with a USB/Bluetooth scanner or the device **camera** (Chrome/Android), or **choose from shipments without a bag** with checkboxes.

## v6: rate card, bag movements, activity log

- **Business Settings → Charges & rate card**:
  - **Zones** are PIN prefixes (e.g. `11` = Delhi, `795` = Manipur), with states as a fallback. Tick **Extra-mile zone** for ODA PINs; an extra-mile zone sits on top of the normal zone and only adds charges.
  - **Rate cards** (From zone → To zone, optional mode/service) set ₹/kg, minimum kg, minimum freight, docket and fuel %. The most specific match wins; add a catch-all card with From = Any and To = Any.
  - **Extra charges** are rules that fill a charge field (pickup, handling, extra-mile, COD, insurance, other) as fixed ₹, ₹/kg, ₹/box or a % of freight/declared value/COD amount. Each rule can apply always, or only for pickup, delivery, COD, fragile or extra-mile, and can be limited by zone or mode. New charge types can be added later as rules.
  - **Test a quote** shows exactly which zone, card and rules apply.
- New bookings, quick bookings (estimate) and **⚖ Finalize** price automatically from the rate card. Editing any amount switches that booking to manual; tick "Auto-price" to recalculate.
- **Bags**: click a bag's status (list or detail page) to set any status (Sealed, Dispatched, In Transit, Arrived at Warehouse, Out for Delivery, Received, Closed) plus the warehouse/hub. Every booking in the bag gets a tracking update with that location at the same time. The bag detail page shows the movement history.
- **Activity Log** (menu): every create, update and delete on bookings, status updates, payments, bags, customers, users, locations, settings, rates and attendance, plus sign-ins and prints, with who, when and the changed fields (before → after).
  - Admins and users with the new **Activity Log** permission see everyone's activity; other users see only their own.
  - Admins also see an Activity section on each shipment.
- Shipments table: 🏷 label icon on every row, and 👁 **Quick view** (or click the AWB) opens the full booking details in a side panel.
- Side menu collapses to icons (« at the bottom, ☰ in the top bar, or Ctrl/⌘ + B).

## Bag-controlled status (v7)

While a booking is in a bag that isn't yet **Received** at the destination warehouse, its status can only change by updating the bag (Bags → status). The database enforces this; in Shipments the status shows a lock and "via bag". After the bag is Received (or Closed), each booking's status (Out for Delivery, Delivered, RTO…) is updated individually. Bookings not in any bag can be updated directly as before.

## Cash flow, payment notes, dockets (v8)

- **Delivered → payment prompt**: marking a booking Delivered shows any amount still due (and COD to collect). Recording it creates a payment, which appears in Customers & Dues and Cash Flow. Operations users can record these.
- **Cash Flow** (Accounts / Reports): money in and out with period filters, net, daily chart, category breakdowns and CSV export.
  - Booking payments, approved payment notes and paid dockets are added **automatically**.
  - Accounts can add, edit and delete manual entries (rent, fuel, salary…).
- **Payment Notes** (everyone): request funds for an expense, a reimbursement or an advance, with an optional bill photo.
  - Users with the new **Approve Payment Notes** permission (or Accounts) verify or reject them. A verified note is added to Cash Flow as an expense.
  - Nobody can verify their own request (except an admin).
- **Dockets**: the air-cargo / carrier docket number for a group of bags, with carrier, flight, carrier invoice no. and **amount payable by us**.
  - Add bags from the docket or from the bag page. A bag can be **moved to another docket** at any time until the docket is paid.
  - Accounts uses **Mark paid**, which records the expense in Cash Flow.

## Customers & dues (B2B)

- **Customers & Dues** page: billed, paid, due and overdue per customer, credit limit and credit days.
- Customer page: invoice list with paid/balance/due date (Paid · Partial · Unpaid · Overdue), payments history, **Record payment** against an invoice or on account.
- Credit bookings must be billed to a customer, and the form warns when a booking takes a customer over their credit limit.
- Invoices show the amount received and the balance due.

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.



<!-- /home/claude/cargoflow/README.md -->
# CargoFlow — Logistics booking, tracking & invoicing

React + TypeScript + Vite + Tailwind, backed by Supabase (Auth + Postgres + RLS).

## Setup (≈5 minutes)

1. **Create a Supabase project** → SQL Editor → run, in order: `supabase/schema.sql`, `supabase/002_customers_billing.sql`, `supabase/003_locations_attendance_quick.sql`, `supabase/004_finalize_bags.sql`, `supabase/005_rates_bagmoves_activity.sql`, `supabase/006_bag_controls_status.sql`, `supabase/007_cashflow_notes_dockets.sql`, `supabase/008_permissions_data_window.sql`.
   (Already ran the earlier ones? Just run the newer file(s). Each is safe to re-run.)
2. **Env vars**: copy `.env.example` → `.env` and fill in the Project URL and anon key (Project Settings → API).
3. **Auth settings** (Authentication → URL Configuration): set Site URL to your app URL (e.g. `http://localhost:5173`).
   Turn off "Confirm email" during testing if you want instant sign-ups.
4. `npm install && npm run dev`
5. **Sign up first** — the very first account becomes an active **admin** automatically.
   Everyone after that lands on a "Waiting for approval" screen until an admin approves them in **Users & Access**.

## Access model (jobs)

An admin can give each user **one or more jobs**. RLS policies in the database enforce them, not just the UI.

| Job | Can do |
|---|---|
| Admin | Everything, plus approve/disable users, assign jobs, company settings, delete shipments |
| Booking | Create & edit shipments (parties, parcels, modes, charges), print labels |
| Operations | Update shipment status (every change is logged with location + remarks) |
| Accounts | Edit charges, print invoices, see revenue, export CSV |
| Reports | See revenue on the dashboard, export CSV |

All approved users can view shipments, the dashboard, invoices and labels.

## Numbering (generated in the database, collision-safe)

- **Master AWB**: `YY` + 7-digit serial + mod-7 check digit → e.g. `2610000012`
- **Parcel AWB**: master + piece no. → `2610000012-01`, `2610000012-02` …
- **Invoice no.**: `INV/26-27/000001` (Indian financial year, Apr–Mar)

To change the format, edit `shipments_before_insert()` in the SQL.

## Features

- Login, sign-up, forgot password, pending-approval screen
- Booking form: sender/receiver (with GSTIN, state, pincode), product details, multi-parcel with L×B×H
  volumetric weight, chargeable weight (rounded to 0.5 kg), transport mode / service / payment (COD amount),
  and charges: rate/kg, fuel %, docket, pickup, COD, insurance, other, discount, plus GST.
  CGST+SGST applies when sender and receiver are in the same state, otherwise IGST.
- Dashboard: today, awaiting pickup, in transit, delivered, exceptions, revenue, COD outstanding, 14-day chart, status/mode split
- Shipments table: search, filters (status, mode, payment, date range), pagination, status update modal, CSV export
- Shipment detail with barcode and a full tracking timeline
- Printable **GST tax invoice** (A4, amount in words) and **4×6" parcel labels** with Code128 barcodes. Use "Save as PDF" in the print dialog to get a PDF
- Public tracking page at `/track?awb=…` (no login, shows only route + status history)

## Booking flow (v2)

1. **Route first**: enter origin and destination PIN codes (default 110001 Delhi → 795001 Imphal, changeable in Settings).
   City and state fill in automatically from the India Post API; if that's unreachable, the state comes from the PIN prefix.
2. Sender and receiver details: pick from the customer list or type them in, with "Same as sender/receiver" copy buttons and a "Save as customer" option.
3. **Billing address** (same as sender, same as receiver, or another party/customer) and **shipping address** (same as receiver, or a different one).
4. Parcels: editable chargeable weight (reset to auto any time), optional photos (stored in the private `parcel-photos` bucket), optional third-party carrier tracking.
5. Modes: pickup required / door delivery required.
6. Charges now include handling and extra-mile delivery. GST is IGST or CGST+SGST depending on whether the bill-to state matches your company state (from Settings).
7. "Amount received now" records a payment at booking (defaults to the full amount for Prepaid).

## Locations, access & attendance (v3)

- **Business Settings → Company locations**: add each branch with its PIN code, address and GPS point plus an attendance radius ("Use my current position" fills in the GPS).
- **Users & Access**: for each user, the admin ticks page access (jobs: Booking, Quick Booking, Operations, Accounts, Reports, HR/Attendance, Admin) and **location access** (specific branches, or all). A user only sees shipments, parcels, tracking events and invoice dues for their locations. Shipments created before v3 have no location and stay visible to everyone.
- Users with more than one location pick their working location in the top bar.
- **Attendance**: Check in / Check out asks for the device location (required) and an optional selfie. The server matches the punch to the nearest assigned branch and marks it on-site or off-site. Admin and HR see a team report with first-in, last-out, hours, map links, photos and CSV export.

## Quick booking

- Asks only for receiver, product type, an optional photo, pickup/delivery required, an optional billing address and the estimated weight.
- The **sender PIN is the user's location PIN** (set per location in Business Settings; users with no location use the fallback PIN).
- An AWB / consignment number is generated immediately and the label can be printed right away.
- The booking is flagged **⚡ needs details**. In Shipments, filter on it and use **⚖ Weigh** to enter actual weight and dimensions, adjust chargeable weight and price it. Use **Edit** for full sender and other details.

## Receipt → final invoice, edit popup, bags (v4)

- Every new booking first gets a **booking receipt** (🧾) showing only the *estimated* invoice value.
- **⚖ Finalize** (Shipments table or shipment page): enter actual weight and size, rates and charges, and the **final invoice value**. A typed final value is reached by adjusting "other charges" before GST, so the tax stays correct.
- Finalizing locks weight and charges. Only after that can the **tax invoice** be printed. Accounts can un-finalize.
- Bookings that existed before v4 (other than quick bookings) were marked finalized automatically.
- **Edit** in the table opens a popup (Sender / Receiver / Shipment tabs), including the bag code. "Open full form" is still there.
- **Bags** module: *New bag* generates a code like `BAG2611220001`. Scan or type AWBs (box AWBs work) to add bookings. Each booking's bag code shows in the Shipments table and on the shipment page.
- Bag status: Open → Sealed → Dispatched → Received → Closed. Dispatching or receiving a bag adds an "In Transit" tracking event to every booking in it. Bookings can only be added or removed while the bag is Open.
- Quick booking now asks for the **number of boxes**: each box gets its own AWB (`AWB-01`, `-02`…) and the estimated weight is split across them. There's also a **Clear** button.
- **Users & Access → Edit access**: popup to change status, permissions and locations, including the default location for any user. Disabled users can be re-enabled.

## v5 UI updates (no database change)

- **Edit** popup now contains the complete booking form: route, parties, billing/shipping, product, parcels, photos, modes, charges, plus the bag code. When the invoice is finalized, parcels and charges are locked.
- Sidebar can be hidden (« button, ☰ to bring it back, or Ctrl/⌘ + B). The choice is remembered.
- Shipments table redesigned:
  - **Search** across AWB/box AWB, invoice, names, companies, phones, emails, cities, PINs, GSTINs, bag code and carrier tracking.
  - **Filters:** status tabs with counts, date presets (Today, 7/30 days, this or last month, custom), In a bag / No bag, Needs details, plus mode, payment, invoice state and location under More filters. Active filters show as removable chips.
  - **Bag ID** column.
  - **Bulk actions:** select rows → 🎒 Add to bag (existing or new bag).
- Bag page: **scan** with a USB/Bluetooth scanner or the device **camera** (Chrome/Android), or **choose from shipments without a bag** with checkboxes.

## v6: rate card, bag movements, activity log

- **Business Settings → Charges & rate card**:
  - **Zones** are PIN prefixes (e.g. `11` = Delhi, `795` = Manipur), with states as a fallback. Tick **Extra-mile zone** for ODA PINs; an extra-mile zone sits on top of the normal zone and only adds charges.
  - **Rate cards** (From zone → To zone, optional mode/service) set ₹/kg, minimum kg, minimum freight, docket and fuel %. The most specific match wins; add a catch-all card with From = Any and To = Any.
  - **Extra charges** are rules that fill a charge field (pickup, handling, extra-mile, COD, insurance, other) as fixed ₹, ₹/kg, ₹/box or a % of freight/declared value/COD amount. Each rule can apply always, or only for pickup, delivery, COD, fragile or extra-mile, and can be limited by zone or mode. New charge types can be added later as rules.
  - **Test a quote** shows exactly which zone, card and rules apply.
- New bookings, quick bookings (estimate) and **⚖ Finalize** price automatically from the rate card. Editing any amount switches that booking to manual; tick "Auto-price" to recalculate.
- **Bags**: click a bag's status (list or detail page) to set any status (Sealed, Dispatched, In Transit, Arrived at Warehouse, Out for Delivery, Received, Closed) plus the warehouse/hub. Every booking in the bag gets a tracking update with that location at the same time. The bag detail page shows the movement history.
- **Activity Log** (menu): every create, update and delete on bookings, status updates, payments, bags, customers, users, locations, settings, rates and attendance, plus sign-ins and prints, with who, when and the changed fields (before → after).
  - Admins and users with the new **Activity Log** permission see everyone's activity; other users see only their own.
  - Admins also see an Activity section on each shipment.
- Shipments table: 🏷 label icon on every row, and 👁 **Quick view** (or click the AWB) opens the full booking details in a side panel.
- Side menu collapses to icons (« at the bottom, ☰ in the top bar, or Ctrl/⌘ + B).

## Bag-controlled status (v7)

While a booking is in a bag that isn't yet **Received** at the destination warehouse, its status can only change by updating the bag (Bags → status). The database enforces this; in Shipments the status shows a lock and "via bag". After the bag is Received (or Closed), each booking's status (Out for Delivery, Delivered, RTO…) is updated individually. Bookings not in any bag can be updated directly as before.

## Cash flow, payment notes, dockets (v8)

- **Delivered → payment prompt**: marking a booking Delivered shows any amount still due (and COD to collect). Recording it creates a payment, which appears in Customers & Dues and Cash Flow. Operations users can record these.
- **Cash Flow** (Accounts / Reports): money in and out with period filters, net, daily chart, category breakdowns and CSV export.
  - Booking payments, approved payment notes and paid dockets are added **automatically**.
  - Accounts can add, edit and delete manual entries (rent, fuel, salary…).
- **Payment Notes** (everyone): request funds for an expense, a reimbursement or an advance, with an optional bill photo.
  - Users with the new **Approve Payment Notes** permission (or Accounts) verify or reject them. A verified note is added to Cash Flow as an expense.
  - Nobody can verify their own request (except an admin).
- **Dockets**: the air-cargo / carrier docket number for a group of bags, with carrier, flight, carrier invoice no. and **amount payable by us**.
  - Add bags from the docket or from the bag page. A bag can be **moved to another docket** at any time until the docket is paid.
  - Accounts uses **Mark paid**, which records the expense in Cash Flow.

## Permissions & data history (v9)

- New permissions in **Users & Access**:
  - **Cash Flow:** see cash flow and add/edit manual entries.
  - **Dockets:** see and manage dockets, and add or move bags between dockets.
  - Admins have both automatically. Marking a docket paid needs Dockets plus Accounts or Cash Flow.
- **Data history** per user: Full, Last 3 / 6 / 12 months (rolling), or From a date.
  - The database enforces it on shipments (and their parcels, tracking and payments), bags, dockets, cash flow, payment notes, attendance and the activity log. Dashboard figures and customer dues follow it too.
  - Admins always see everything. A limited user sees a "Data from …" badge in the top bar.

## Customers & dues (B2B)

- **Customers & Dues** page: billed, paid, due and overdue per customer, credit limit and credit days.
- Customer page: invoice list with paid/balance/due date (Paid · Partial · Unpaid · Overdue), payments history, **Record payment** against an invoice or on account.
- Credit bookings must be billed to a customer, and the form warns when a booking takes a customer over their credit limit.
- Invoices show the amount received and the balance due.

## Deploy

`npm run build` → deploy `dist/` to Vercel/Netlify. Add the two env vars there and an SPA rewrite
(`/* → /index.html`) so deep links like `/shipments/…/invoice` work.# cargo-mateng-new
