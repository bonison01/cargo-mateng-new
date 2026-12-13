-- /home/claude/merge/supabase/027_razorpay_payment_links.sql
-- Razorpay payment links for bookings. The links are created and updated only by the Edge Functions
-- (razorpay-link, razorpay-webhook) with the service key; staff can see the links of bookings they can see.
-- When a link is paid, the webhook adds a normal payment (method "Razorpay"), so the booking turns Paid
-- and the money appears in Cash Flow through the existing triggers. Run after 026. Safe to re-run.

create table if not exists public.payment_links (
  id                  uuid primary key default gen_random_uuid(),
  shipment_id         uuid not null references public.shipments(id) on delete cascade,
  razorpay_link_id    text not null unique,          -- plink_…
  short_url           text not null,                 -- https://rzp.io/…
  amount              numeric(12,2) not null check (amount > 0),
  currency            text not null default 'INR',
  status              text not null default 'created' check (status in ('created','partially_paid','paid','cancelled','expired')),
  customer_name       text,
  customer_phone      text,
  customer_email      text,
  notify_sms          boolean not null default false,
  notify_email        boolean not null default false,
  amount_paid         numeric(12,2) not null default 0,
  razorpay_payment_id text,
  paid_at             timestamptz,
  created_by          uuid references public.profiles(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists payment_links_shipment_idx on public.payment_links (shipment_id, created_at desc);

alter table public.payment_links enable row level security;
drop policy if exists payment_links_select on public.payment_links;
create policy payment_links_select on public.payment_links for select
  using (exists (select 1 from public.shipments s where s.id = shipment_id));   -- same visibility as the booking
-- no insert / update / delete policies: only the Edge Functions (service key) write here

-- The same Razorpay payment can never be recorded twice (webhook retries, "Check status" clicks).
create unique index if not exists payments_razorpay_ref_key on public.payments (reference) where method = 'Razorpay';

-- Latest link per booking, for the shipments list and the invoice.
create or replace view public.latest_payment_link with (security_invoker = true) as
  select distinct on (shipment_id) *
    from public.payment_links
   order by shipment_id, created_at desc;
grant select on public.latest_payment_link to authenticated;