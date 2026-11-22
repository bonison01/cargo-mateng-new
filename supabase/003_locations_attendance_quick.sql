-- /home/claude/cargoflow/supabase/003_locations_attendance_quick.sql
-- Run AFTER schema.sql and 002_customers_billing.sql. Safe to re-run.
-- Adds: company locations (branches), location-wise data access, attendance with GPS + photo,
-- quick booking flags.

-- ───────────────────────── Locations (branches / hubs) ─────────────────────────
create table if not exists public.locations (
  id           uuid primary key default gen_random_uuid(),
  code         text unique not null,
  name         text not null,
  address      text,
  city         text,
  state        text,
  pincode      text not null,            -- used as the sender PIN for quick bookings
  phone        text,
  gstin        text,
  latitude     double precision,
  longitude    double precision,
  geofence_m   int not null default 200,  -- attendance is "on site" within this radius
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

alter table public.profiles
  add column if not exists location_ids  uuid[]  not null default '{}',
  add column if not exists all_locations boolean not null default false;

-- Can the current user see data for this location? NULL = legacy rows, visible to everyone.
create or replace function public.can_see_location(loc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select loc is null or exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
      and ('admin' = any(jobs) or all_locations or loc = any(location_ids))
  );
$$;

-- ───────────────────────── Shipment additions ─────────────────────────
alter table public.shipments
  add column if not exists location_id  uuid references public.locations(id) on delete set null,
  add column if not exists is_quick     boolean not null default false,
  add column if not exists needs_review boolean not null default false;
create index if not exists shipments_location_idx on public.shipments (location_id);

-- Default the booking location to the user's first assigned location.
create or replace function public.shipments_default_location()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is null then
    select location_ids[1] into new.location_id from public.profiles where id = auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists shipments_bi_location on public.shipments;
create trigger shipments_bi_location before insert on public.shipments
  for each row execute function public.shipments_default_location();

-- ───────────────────────── Location-aware RLS ─────────────────────────
drop policy if exists shipments_select on public.shipments;
create policy shipments_select on public.shipments for select
  using (public.is_active_user() and public.can_see_location(location_id));
drop policy if exists shipments_insert on public.shipments;
create policy shipments_insert on public.shipments for insert
  with check ((public.has_job('booking') or public.has_job('quick_booking')) and public.can_see_location(location_id));
drop policy if exists shipments_update on public.shipments;
create policy shipments_update on public.shipments for update
  using ((public.has_job('booking') or public.has_job('accounts') or public.has_job('quick_booking')) and public.can_see_location(location_id))
  with check ((public.has_job('booking') or public.has_job('accounts') or public.has_job('quick_booking')) and public.can_see_location(location_id));

-- Child rows follow their shipment's visibility (the shipments policy applies inside the subquery).
drop policy if exists parcels_select on public.parcels;
create policy parcels_select on public.parcels for select
  using (exists (select 1 from public.shipments s where s.id = shipment_id));
drop policy if exists parcels_write on public.parcels;
create policy parcels_write on public.parcels for all
  using ((public.has_job('booking') or public.has_job('quick_booking')) and exists (select 1 from public.shipments s where s.id = shipment_id))
  with check ((public.has_job('booking') or public.has_job('quick_booking')) and exists (select 1 from public.shipments s where s.id = shipment_id));

drop policy if exists events_select on public.shipment_events;
create policy events_select on public.shipment_events for select
  using (exists (select 1 from public.shipments s where s.id = shipment_id));
drop policy if exists events_insert on public.shipment_events;
create policy events_insert on public.shipment_events for insert
  with check (public.has_job('operations') and exists (select 1 from public.shipments s where s.id = shipment_id));

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select
  using (public.is_active_user() and (shipment_id is null or exists (select 1 from public.shipments s where s.id = shipment_id)));

drop policy if exists customers_insert on public.customers;
create policy customers_insert on public.customers for insert
  with check (public.has_job('booking') or public.has_job('accounts') or public.has_job('quick_booking'));

drop policy if exists parcel_photos_insert on storage.objects;
create policy parcel_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'parcel-photos' and (public.has_job('booking') or public.has_job('quick_booking')));

alter table public.locations enable row level security;
drop policy if exists locations_select on public.locations;
create policy locations_select on public.locations for select using (auth.uid() is not null);
drop policy if exists locations_write on public.locations;
create policy locations_write on public.locations for all
  using (public.has_job('admin')) with check (public.has_job('admin'));

-- ───────────────────────── Attendance ─────────────────────────
create or replace function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

create table if not exists public.attendance (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  location_id     uuid references public.locations(id) on delete set null,
  kind            text not null check (kind in ('in','out')),
  at              timestamptz not null default now(),
  latitude        double precision not null,
  longitude       double precision not null,
  accuracy_m      double precision,
  distance_m      double precision,
  within_geofence boolean,
  photo_path      text,
  notes           text
);
create index if not exists attendance_user_at_idx on public.attendance (user_id, at desc);

-- Server sets who/when and matches the nearest of the user's locations, so it can't be faked from the browser.
create or replace function public.attendance_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare loc record;
begin
  new.user_id := auth.uid();
  new.at := now();
  select l.id, l.geofence_m, public.distance_m(new.latitude, new.longitude, l.latitude, l.longitude) as d
    into loc
    from public.locations l, public.profiles p
   where p.id = auth.uid() and l.is_active and l.latitude is not null and l.longitude is not null
     and ('admin' = any(p.jobs) or p.all_locations or l.id = any(p.location_ids))
   order by d asc limit 1;
  if loc.id is not null then
    new.location_id := loc.id;
    new.distance_m := round(loc.d::numeric, 1);
    new.within_geofence := loc.d <= loc.geofence_m;
  end if;
  return new;
end $$;
drop trigger if exists attendance_bi on public.attendance;
create trigger attendance_bi before insert on public.attendance
  for each row execute function public.attendance_before_insert();

alter table public.attendance enable row level security;
drop policy if exists attendance_select on public.attendance;
create policy attendance_select on public.attendance for select
  using (user_id = auth.uid() or public.has_job('admin') or public.has_job('hr'));
drop policy if exists attendance_insert on public.attendance;
create policy attendance_insert on public.attendance for insert
  with check (user_id = auth.uid() and exists (select 1 from public.profiles where id = auth.uid() and status = 'active'));
drop policy if exists attendance_delete on public.attendance;
create policy attendance_delete on public.attendance for delete using (public.has_job('admin'));

-- One row per user per day (IST).
create or replace view public.attendance_daily with (security_invoker = true) as
select
  a.user_id,
  (a.at at time zone 'Asia/Kolkata')::date as day,
  min(a.at) filter (where a.kind = 'in')  as first_in,
  max(a.at) filter (where a.kind = 'out') as last_out,
  count(*) as punches,
  bool_and(coalesce(a.within_geofence, false)) as all_on_site,
  (array_agg(a.location_id order by a.at))[1] as location_id
from public.attendance a
group by a.user_id, (a.at at time zone 'Asia/Kolkata')::date;

-- Admins / HR need to list user names for the report.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.has_job('admin') or public.has_job('hr'));

-- Attendance selfies: private bucket, each user writes only into their own folder.
insert into storage.buckets (id, name, public) values ('attendance-photos', 'attendance-photos', false)
on conflict (id) do nothing;
drop policy if exists attendance_photos_insert on storage.objects;
create policy attendance_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attendance-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists attendance_photos_read on storage.objects;
create policy attendance_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'attendance-photos' and ((storage.foldername(name))[1] = auth.uid()::text
         or public.has_job('admin') or public.has_job('hr')));