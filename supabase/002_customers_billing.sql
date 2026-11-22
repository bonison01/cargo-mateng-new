-- /home/claude/cargoflow/supabase/002_customers_billing.sql
-- Run AFTER schema.sql. Safe to re-run.
-- Adds: customers (B2B), payments & dues, billing/shipping addresses, pickup/delivery flags,
-- editable chargeable weight, handling + extra-mile charges, third-party tracking, parcel photos.

-- ───────────────────────── Customers ─────────────────────────
create sequence if not exists public.customer_seq start 1;

create table if not exists public.customers (
  id            uuid primary key default gen_random_uuid(),
  customer_code text unique,
  customer_type text not null default 'B2B' check (customer_type in ('B2B','B2C')),
  name          text not null,
  company       text,
  phone         text not null,
  email         text,
  address       text,
  city          text,
  state         text,
  pincode       text,
  gstin         text,
  credit_limit  numeric(12,2) not null default 0,
  credit_days   int not null default 30,
  notes         text,
  is_active     boolean not null default true,
  created_by    uuid default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now()
);
create index if not exists customers_phone_idx on public.customers (phone);
create index if not exists customers_name_idx on public.customers (lower(name));

create or replace function public.customers_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.customer_code := 'CUST' || lpad(nextval('public.customer_seq')::text, 5, '0');
  return new;
end $$;
drop trigger if exists customers_bi on public.customers;
create trigger customers_bi before insert on public.customers
  for each row execute function public.customers_before_insert();

-- ───────────────────────── New shipment columns ─────────────────────────
alter table public.shipments
  add column if not exists sender_customer_id   uuid references public.customers(id) on delete set null,
  add column if not exists receiver_customer_id uuid references public.customers(id) on delete set null,
  add column if not exists billed_customer_id   uuid references public.customers(id) on delete set null,
  add column if not exists bill_to text not null default 'sender',
  add column if not exists billing_name text, add column if not exists billing_company text,
  add column if not exists billing_phone text, add column if not exists billing_email text,
  add column if not exists billing_address text, add column if not exists billing_city text,
  add column if not exists billing_state text, add column if not exists billing_pincode text,
  add column if not exists billing_gstin text,
  add column if not exists shipping_same_as_receiver boolean not null default true,
  add column if not exists shipping_name text, add column if not exists shipping_company text,
  add column if not exists shipping_phone text, add column if not exists shipping_email text,
  add column if not exists shipping_address text, add column if not exists shipping_city text,
  add column if not exists shipping_state text, add column if not exists shipping_pincode text,
  add column if not exists shipping_gstin text,
  add column if not exists pickup_required   boolean not null default false,
  add column if not exists delivery_required boolean not null default true,
  add column if not exists chargeable_weight_manual boolean not null default false,
  add column if not exists handling_charge   numeric(12,2) not null default 0,
  add column if not exists extra_mile_charge numeric(12,2) not null default 0,
  add column if not exists third_party_carrier text,
  add column if not exists third_party_awb     text,
  add column if not exists third_party_url     text,
  add column if not exists photos text[] not null default '{}';

do $$ begin
  alter table public.shipments add constraint shipments_bill_to_chk check (bill_to in ('sender','receiver','other'));
exception when duplicate_object then null; end $$;

create index if not exists shipments_billed_customer_idx on public.shipments (billed_customer_id);

alter table public.company_settings
  add column if not exists default_origin_pincode      text default '110001',
  add column if not exists default_destination_pincode text default '795001';

-- ───────────────────────── Payments ─────────────────────────
create table if not exists public.payments (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid references public.customers(id) on delete set null,
  shipment_id  uuid references public.shipments(id) on delete cascade,
  amount       numeric(12,2) not null check (amount > 0),
  paid_on      date not null default (now() at time zone 'Asia/Kolkata')::date,
  method       text not null default 'Cash',      -- Cash | UPI | Bank Transfer | Cheque | Card
  reference    text,
  notes        text,
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  check (customer_id is not null or shipment_id is not null)
);
create index if not exists payments_customer_idx on public.payments (customer_id);
create index if not exists payments_shipment_idx on public.payments (shipment_id);

-- A payment against an invoice is credited to whoever that invoice is billed to.
create or replace function public.payments_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.shipment_id is not null then
    select billed_customer_id into new.customer_id from public.shipments where id = new.shipment_id;
  end if;
  return new;
end $$;
drop trigger if exists payments_bi on public.payments;
create trigger payments_bi before insert on public.payments
  for each row execute function public.payments_before_insert();

-- Keep payments pointing at the right customer if an invoice's bill-to customer changes.
create or replace function public.shipments_billed_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.billed_customer_id is distinct from old.billed_customer_id then
    update public.payments set customer_id = new.billed_customer_id where shipment_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists shipments_billed_au on public.shipments;
create trigger shipments_billed_au after update of billed_customer_id on public.shipments
  for each row execute function public.shipments_billed_changed();

-- ───────────────────────── Balance views (RLS of the caller applies) ─────────────────────────
create or replace view public.invoice_balances with (security_invoker = true) as
select
  s.id as shipment_id, s.invoice_number, s.awb_number, s.booking_date, s.status, s.payment_mode,
  s.billed_customer_id as customer_id, s.billing_name, s.billing_company,
  s.sender_city, s.receiver_city, s.total_amount,
  coalesce(p.paid, 0)                   as paid,
  s.total_amount - coalesce(p.paid, 0)  as balance,
  s.booking_date + coalesce(c.credit_days, 0) as due_date
from public.shipments s
left join (select shipment_id, sum(amount) paid from public.payments
           where shipment_id is not null group by shipment_id) p on p.shipment_id = s.id
left join public.customers c on c.id = s.billed_customer_id
where s.status <> 'Cancelled';

create or replace view public.customer_balances with (security_invoker = true) as
select
  c.*,
  coalesce(b.invoices, 0)  as invoice_count,
  coalesce(b.billed, 0)    as billed,
  coalesce(pay.paid, 0)    as paid,
  coalesce(b.billed, 0) - coalesce(pay.paid, 0) as due,
  greatest(0, least(coalesce(b.overdue, 0), coalesce(b.billed, 0) - coalesce(pay.paid, 0))) as overdue
from public.customers c
left join (
  select customer_id, count(*) invoices, sum(total_amount) billed,
         sum(case when balance > 0 and due_date < (now() at time zone 'Asia/Kolkata')::date then balance else 0 end) overdue
  from public.invoice_balances where customer_id is not null group by customer_id
) b on b.customer_id = c.id
left join (select customer_id, sum(amount) paid from public.payments
           where customer_id is not null group by customer_id) pay on pay.customer_id = c.id;

-- ───────────────────────── RLS ─────────────────────────
alter table public.customers enable row level security;
alter table public.payments  enable row level security;

drop policy if exists customers_select on public.customers;
create policy customers_select on public.customers for select using (public.is_active_user());
drop policy if exists customers_insert on public.customers;
create policy customers_insert on public.customers for insert
  with check (public.has_job('booking') or public.has_job('accounts'));
drop policy if exists customers_update on public.customers;
create policy customers_update on public.customers for update
  using (public.has_job('booking') or public.has_job('accounts'))
  with check (public.has_job('booking') or public.has_job('accounts'));
drop policy if exists customers_delete on public.customers;
create policy customers_delete on public.customers for delete using (public.has_job('admin'));

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select using (public.is_active_user());
drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert
  with check (public.has_job('accounts') or public.has_job('booking'));
drop policy if exists payments_delete on public.payments;
create policy payments_delete on public.payments for delete using (public.has_job('accounts'));

-- ───────────────────────── Parcel photos (private storage bucket) ─────────────────────────
insert into storage.buckets (id, name, public) values ('parcel-photos', 'parcel-photos', false)
on conflict (id) do nothing;

drop policy if exists parcel_photos_read on storage.objects;
create policy parcel_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'parcel-photos' and public.is_active_user());
drop policy if exists parcel_photos_insert on storage.objects;
create policy parcel_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'parcel-photos' and public.has_job('booking'));
drop policy if exists parcel_photos_delete on storage.objects;
create policy parcel_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'parcel-photos' and public.has_job('booking'));

-- ───────────────────────── Updated RPCs ─────────────────────────
create or replace function public.dashboard_stats()
returns json language sql stable security invoker set search_path = public as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as d)
  select json_build_object(
    'total',        (select count(*) from shipments),
    'today',        (select count(*) from shipments, today where booking_date = today.d),
    'in_transit',   (select count(*) from shipments where status in ('Picked Up','In Transit','Out for Delivery')),
    'delivered',    (select count(*) from shipments where status = 'Delivered'),
    'pending_pickup', (select count(*) from shipments where status = 'Booked'),
    'exceptions',   (select count(*) from shipments where status in ('On Hold','RTO')),
    'month_revenue',(select coalesce(sum(total_amount),0) from shipments, today
                      where date_trunc('month', booking_date) = date_trunc('month', today.d)
                        and status <> 'Cancelled'),
    'cod_pending',  (select coalesce(sum(cod_amount),0) from shipments
                      where payment_mode = 'COD' and status not in ('Delivered','Cancelled','RTO')),
    'outstanding',  (select coalesce(sum(greatest(due,0)),0) from customer_balances)
                  + (select coalesce(sum(balance),0) from invoice_balances where customer_id is null and balance > 0),
    'overdue',      (select coalesce(sum(overdue),0) from customer_balances),
    'by_status',    (select coalesce(json_object_agg(status, c), '{}'::json)
                      from (select status, count(*) c from shipments group by status) x),
    'by_mode',      (select coalesce(json_object_agg(transport_mode, c), '{}'::json)
                      from (select transport_mode, count(*) c from shipments group by transport_mode) x),
    'daily',        (select json_agg(json_build_object(
                        'day', g::date,
                        'count', (select count(*) from shipments where booking_date = g::date),
                        'revenue', (select coalesce(sum(total_amount),0) from shipments
                                     where booking_date = g::date and status <> 'Cancelled')
                      ) order by g)
                      from today, generate_series(today.d - 13, today.d, interval '1 day') g)
  );
$$;

create or replace function public.track_shipment(p_awb text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'awb_number', s.awb_number, 'status', s.status,
    'origin', s.sender_city, 'destination', coalesce(s.shipping_city, s.receiver_city),
    'booking_date', s.booking_date, 'expected_delivery', s.expected_delivery,
    'transport_mode', s.transport_mode, 'service_type', s.service_type, 'pieces', s.pieces,
    'third_party_carrier', s.third_party_carrier, 'third_party_awb', s.third_party_awb,
    'third_party_url', s.third_party_url,
    'events', coalesce((
      select json_agg(json_build_object('status', e.status, 'location', e.location,
                                        'remarks', e.remarks, 'at', e.created_at)
                      order by e.created_at desc)
      from shipment_events e where e.shipment_id = s.id), '[]'::json)
  )
  from shipments s
  where s.awb_number = split_part(trim(p_awb), '-', 1)
  limit 1;
$$;
grant execute on function public.track_shipment(text) to anon, authenticated;