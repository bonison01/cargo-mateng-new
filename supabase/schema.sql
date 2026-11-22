-- /home/claude/cargoflow/supabase/schema.sql
-- CargoFlow logistics schema. Run once in Supabase → SQL Editor.
-- The FIRST user who signs up becomes an active admin automatically.


-- ───────────────────────── Profiles & jobs (roles) ─────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text,
  full_name   text,
  phone       text,
  branch      text,
  jobs        text[] not null default '{}',   -- admin | booking | operations | accounts | reports
  status      text not null default 'pending' check (status in ('pending','active','disabled')),
  created_at  timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from public.profiles) into first_user;
  insert into public.profiles (id, email, full_name, phone, jobs, status)
  values (
    new.id, new.email,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'phone',
    case when first_user then array['admin'] else '{}'::text[] end,
    case when first_user then 'active' else 'pending' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.has_job(j text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
      and ('admin' = any(jobs) or j = any(jobs))
  );
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active' and cardinality(jobs) > 0
  );
$$;

-- ───────────────────────── Company settings ─────────────────────────
create table if not exists public.company_settings (
  id                    int primary key default 1 check (id = 1),
  company_name          text not null default 'CargoFlow Logistics',
  address               text default '',
  city                  text default '',
  state                 text default '',
  pincode               text default '',
  phone                 text default '',
  email                 text default '',
  gstin                 text default '',
  pan                   text default '',
  sac_code              text default '996812',
  default_gst_pct       numeric(5,2) default 18,
  default_fuel_pct      numeric(5,2) default 10,
  default_docket_charge numeric(10,2) default 50,
  vol_divisor_air       int default 5000,
  vol_divisor_surface   int default 4000,
  invoice_terms         text default '1. Goods carried at owner''s risk unless insured.
2. Claims must be lodged within 7 days of delivery.
3. Subject to local jurisdiction.',
  updated_at            timestamptz default now()
);
insert into public.company_settings (id) values (1) on conflict do nothing;

-- ───────────────────────── Shipments ─────────────────────────
create sequence if not exists public.awb_seq start 1000001;
create sequence if not exists public.invoice_seq start 1;

create table if not exists public.shipments (
  id                 uuid primary key default gen_random_uuid(),
  awb_number         text unique,
  invoice_number     text unique,
  booking_date       date not null default (now() at time zone 'Asia/Kolkata')::date,
  status             text not null default 'Booked',

  sender_name text not null, sender_company text, sender_phone text not null, sender_email text,
  sender_address text not null, sender_city text not null, sender_state text not null,
  sender_pincode text not null, sender_gstin text,

  receiver_name text not null, receiver_company text, receiver_phone text not null, receiver_email text,
  receiver_address text not null, receiver_city text not null, receiver_state text not null,
  receiver_pincode text not null, receiver_gstin text,

  product_description text not null,
  product_category    text,
  content_type        text not null default 'Non-Document',
  hsn_code            text,
  declared_value      numeric(12,2) not null default 0,
  customer_invoice_no text,
  is_fragile          boolean not null default false,
  pieces              int not null default 1,
  actual_weight       numeric(10,3) not null default 0,
  volumetric_weight   numeric(10,3) not null default 0,
  chargeable_weight   numeric(10,3) not null default 0,

  transport_mode     text not null default 'Surface',   -- Air | Surface | Rail | Sea
  service_type       text not null default 'Standard',  -- Standard | Express | Priority | Same Day
  payment_mode       text not null default 'Prepaid',   -- Prepaid | To Pay | COD | Credit
  cod_amount         numeric(12,2) not null default 0,
  pickup_date        date,
  expected_delivery  date,
  delivered_at       timestamptz,

  rate_per_kg        numeric(10,2) not null default 0,
  freight_charge     numeric(12,2) not null default 0,
  fuel_surcharge_pct numeric(5,2)  not null default 0,
  fuel_surcharge     numeric(12,2) not null default 0,
  docket_charge      numeric(12,2) not null default 0,
  pickup_charge      numeric(12,2) not null default 0,
  cod_charge         numeric(12,2) not null default 0,
  insurance_charge   numeric(12,2) not null default 0,
  other_charges      numeric(12,2) not null default 0,
  discount           numeric(12,2) not null default 0,
  taxable_value      numeric(12,2) not null default 0,
  gst_pct            numeric(5,2)  not null default 18,
  cgst               numeric(12,2) not null default 0,
  sgst               numeric(12,2) not null default 0,
  igst               numeric(12,2) not null default 0,
  total_amount       numeric(12,2) not null default 0,

  notes       text,
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists shipments_booking_date_idx on public.shipments (booking_date desc);
create index if not exists shipments_status_idx on public.shipments (status);

-- AWB format: YY + 7-digit serial + mod-7 check digit  (e.g. 2610000011)
-- Invoice format: INV/26-27/000001 (Indian financial year)
create or replace function public.shipments_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare n bigint; d date := (now() at time zone 'Asia/Kolkata')::date; fy text;
begin
  n := nextval('public.awb_seq');
  new.awb_number := to_char(d, 'YY') || lpad(n::text, 7, '0') || (n % 7)::text;
  fy := case when extract(month from d) >= 4
             then to_char(d, 'YY') || '-' || to_char(d + interval '1 year', 'YY')
             else to_char(d - interval '1 year', 'YY') || '-' || to_char(d, 'YY') end;
  new.invoice_number := 'INV/' || fy || '/' || lpad(nextval('public.invoice_seq')::text, 6, '0');
  new.status := 'Booked';
  new.created_by := auth.uid();
  return new;
end $$;

drop trigger if exists shipments_bi on public.shipments;
create trigger shipments_bi before insert on public.shipments
  for each row execute function public.shipments_before_insert();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists shipments_bu on public.shipments;
create trigger shipments_bu before update on public.shipments
  for each row execute function public.touch_updated_at();

-- ───────────────────────── Parcels (one AWB per parcel) ─────────────────────────
create table if not exists public.parcels (
  id                uuid primary key default gen_random_uuid(),
  shipment_id       uuid not null references public.shipments on delete cascade,
  piece_no          int not null,
  awb_number        text unique,               -- master AWB + '-' + piece no, e.g. 2610000011-01
  description       text,
  length_cm         numeric(8,2) default 0,
  breadth_cm        numeric(8,2) default 0,
  height_cm         numeric(8,2) default 0,
  actual_weight     numeric(10,3) default 0,
  volumetric_weight numeric(10,3) default 0,
  unique (shipment_id, piece_no)
);

create or replace function public.parcels_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare master text;
begin
  select awb_number into master from public.shipments where id = new.shipment_id;
  new.awb_number := master || '-' || lpad(new.piece_no::text, 2, '0');
  return new;
end $$;

drop trigger if exists parcels_bi on public.parcels;
create trigger parcels_bi before insert on public.parcels
  for each row execute function public.parcels_before_insert();

-- ───────────────────────── Tracking events ─────────────────────────
create table if not exists public.shipment_events (
  id           bigserial primary key,
  shipment_id  uuid not null references public.shipments on delete cascade,
  status       text not null,
  location     text,
  remarks      text,
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now()
);
create index if not exists events_shipment_idx on public.shipment_events (shipment_id, created_at desc);

-- An event is the only way status changes, so every change is logged.
create or replace function public.events_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.shipments
     set status = new.status,
         delivered_at = case when new.status = 'Delivered' then new.created_at else delivered_at end
   where id = new.shipment_id;
  return new;
end $$;

drop trigger if exists events_ai on public.shipment_events;
create trigger events_ai after insert on public.shipment_events
  for each row execute function public.events_after_insert();

create or replace function public.shipments_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.shipment_events (shipment_id, status, location, remarks, created_by)
  values (new.id, 'Booked', new.sender_city, 'Shipment booked', new.created_by);
  return new;
end $$;

drop trigger if exists shipments_ai on public.shipments;
create trigger shipments_ai after insert on public.shipments
  for each row execute function public.shipments_after_insert();

-- Block direct status edits via UPDATE (must go through events), except from triggers.
create or replace function public.guard_status()
returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() = 1 and new.status is distinct from old.status then
    new.status := old.status;
  end if;
  return new;
end $$;

drop trigger if exists shipments_guard_status on public.shipments;
create trigger shipments_guard_status before update on public.shipments
  for each row execute function public.guard_status();

-- ───────────────────────── Row level security ─────────────────────────
alter table public.profiles         enable row level security;
alter table public.company_settings enable row level security;
alter table public.shipments        enable row level security;
alter table public.parcels          enable row level security;
alter table public.shipment_events  enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.has_job('admin'));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update
  using (public.has_job('admin')) with check (public.has_job('admin'));

drop policy if exists settings_select on public.company_settings;
create policy settings_select on public.company_settings for select using (auth.uid() is not null);
drop policy if exists settings_update on public.company_settings;
create policy settings_update on public.company_settings for update
  using (public.has_job('admin')) with check (public.has_job('admin'));

drop policy if exists shipments_select on public.shipments;
create policy shipments_select on public.shipments for select using (public.is_active_user());
drop policy if exists shipments_insert on public.shipments;
create policy shipments_insert on public.shipments for insert with check (public.has_job('booking'));
drop policy if exists shipments_update on public.shipments;
create policy shipments_update on public.shipments for update
  using (public.has_job('booking') or public.has_job('accounts'))
  with check (public.has_job('booking') or public.has_job('accounts'));
drop policy if exists shipments_delete on public.shipments;
create policy shipments_delete on public.shipments for delete using (public.has_job('admin'));

drop policy if exists parcels_select on public.parcels;
create policy parcels_select on public.parcels for select using (public.is_active_user());
drop policy if exists parcels_write on public.parcels;
create policy parcels_write on public.parcels for all
  using (public.has_job('booking')) with check (public.has_job('booking'));

drop policy if exists events_select on public.shipment_events;
create policy events_select on public.shipment_events for select using (public.is_active_user());
drop policy if exists events_insert on public.shipment_events;
create policy events_insert on public.shipment_events for insert with check (public.has_job('operations'));

-- ───────────────────────── RPCs ─────────────────────────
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

-- Public tracking (no login). Accepts a master or parcel AWB.
create or replace function public.track_shipment(p_awb text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'awb_number', s.awb_number, 'status', s.status,
    'origin', s.sender_city, 'destination', s.receiver_city,
    'booking_date', s.booking_date, 'expected_delivery', s.expected_delivery,
    'transport_mode', s.transport_mode, 'service_type', s.service_type, 'pieces', s.pieces,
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
grant execute on function public.dashboard_stats() to authenticated;
