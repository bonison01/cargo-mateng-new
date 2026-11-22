-- /home/claude/cargoflow/supabase/004_finalize_bags.sql
-- Run AFTER 001–003. Safe to re-run.
-- Adds: booking receipt → finalized invoice workflow, bags (bag codes) holding many bookings.

-- ───────────────────────── Invoice finalization ─────────────────────────
alter table public.shipments
  add column if not exists invoice_finalized boolean not null default false,
  add column if not exists finalized_at      timestamptz,
  add column if not exists finalized_by      uuid references public.profiles(id);

-- Bookings that existed before this migration and are not quick bookings keep printing invoices.
do $$ begin
  if not exists (select 1 from pg_catalog.pg_description d join pg_catalog.pg_class c on c.oid = d.objoid
                 where c.relname = 'shipments' and d.description = 'cf:004-backfilled') then
    update public.shipments set invoice_finalized = true, finalized_at = coalesce(finalized_at, created_at)
     where not is_quick and not needs_review;
    comment on table public.shipments is 'cf:004-backfilled';
  end if;
end $$;

-- Once finalized, charges are locked. Only Accounts/Admin may un-finalize.
create or replace function public.guard_finalized()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.invoice_finalized and not old.invoice_finalized then
    new.finalized_at := now();
    new.finalized_by := auth.uid();
  elsif old.invoice_finalized and not new.invoice_finalized then
    if not public.has_job('accounts') then
      raise exception 'Only Accounts can un-finalize an invoice';
    end if;
    new.finalized_at := null; new.finalized_by := null;
  elsif old.invoice_finalized and new.invoice_finalized and (
        new.total_amount is distinct from old.total_amount or new.taxable_value is distinct from old.taxable_value
     or new.chargeable_weight is distinct from old.chargeable_weight or new.rate_per_kg is distinct from old.rate_per_kg) then
    raise exception 'Invoice % is finalized — un-finalize it (Accounts) before changing weight or charges', old.invoice_number;
  end if;
  return new;
end $$;
drop trigger if exists shipments_guard_finalized on public.shipments;
create trigger shipments_guard_finalized before update on public.shipments
  for each row execute function public.guard_finalized();

-- ───────────────────────── Bags ─────────────────────────
create sequence if not exists public.bag_seq start 1;

create table if not exists public.bags (
  id               uuid primary key default gen_random_uuid(),
  bag_code         text unique,
  location_id      uuid references public.locations(id) on delete set null,   -- origin hub
  destination      text,                                                        -- hub / city / PIN
  status           text not null default 'Open' check (status in ('Open','Sealed','Dispatched','Received','Closed')),
  seal_no          text,
  vehicle_no       text,
  weight_kg        numeric(10,3),
  notes            text,
  created_by       uuid default auth.uid() references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- BAG + YYMMDD + 4-digit serial, e.g. BAG2611220001
create or replace function public.bags_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.bag_code := 'BAG' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYMMDD') || lpad(nextval('public.bag_seq')::text, 4, '0');
  if new.location_id is null then
    select location_ids[1] into new.location_id from public.profiles where id = auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists bags_bi on public.bags;
create trigger bags_bi before insert on public.bags for each row execute function public.bags_before_insert();
drop trigger if exists bags_bu on public.bags;
create trigger bags_bu before update on public.bags for each row execute function public.touch_updated_at();

alter table public.shipments add column if not exists bag_id uuid references public.bags(id) on delete set null;
create index if not exists shipments_bag_idx on public.shipments (bag_id);

-- Bag movements update every booking inside it, so tracking stays in sync.
create or replace function public.bags_status_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare st text; loc text;
begin
  if new.status is not distinct from old.status then return new; end if;
  st := case new.status when 'Dispatched' then 'In Transit' when 'Received' then 'In Transit' else null end;
  if st is null then return new; end if;
  select coalesce(l.name, '') into loc from public.locations l where l.id = new.location_id;
  insert into public.shipment_events (shipment_id, status, location, remarks)
  select s.id, st,
         case when new.status = 'Received' then coalesce(new.destination, '') else loc end,
         'Bag ' || new.bag_code || ' ' || lower(new.status)
    from public.shipments s
   where s.bag_id = new.id and s.status not in ('Delivered','Cancelled','RTO');
  return new;
end $$;
drop trigger if exists bags_au_status on public.bags;
create trigger bags_au_status after update of status on public.bags
  for each row execute function public.bags_status_events();

alter table public.bags enable row level security;
drop policy if exists bags_select on public.bags;
create policy bags_select on public.bags for select using (public.is_active_user() and public.can_see_location(location_id));
drop policy if exists bags_insert on public.bags;
create policy bags_insert on public.bags for insert
  with check ((public.has_job('operations') or public.has_job('booking')) and public.can_see_location(location_id));
drop policy if exists bags_update on public.bags;
create policy bags_update on public.bags for update
  using ((public.has_job('operations') or public.has_job('booking')) and public.can_see_location(location_id))
  with check ((public.has_job('operations') or public.has_job('booking')) and public.can_see_location(location_id));
drop policy if exists bags_delete on public.bags;
create policy bags_delete on public.bags for delete using (public.has_job('admin'));

-- Add a booking (master or parcel AWB) to a bag. Operations/Booking only, bag must be Open.
create or replace function public.add_to_bag(p_bag uuid, p_awb text, p_move boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare b public.bags; s public.shipments; other text;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed'; end if;
  select * into b from public.bags where id = p_bag;
  if b.id is null or not public.can_see_location(b.location_id) then raise exception 'Bag not found'; end if;
  if b.status <> 'Open' then raise exception 'Bag % is % — reopen it to add bookings', b.bag_code, b.status; end if;
  select * into s from public.shipments where awb_number = split_part(trim(p_awb), '-', 1);
  if s.id is null or not public.can_see_location(s.location_id) then raise exception 'No booking with AWB %', p_awb; end if;
  if s.status in ('Delivered','Cancelled') then raise exception 'AWB % is %', s.awb_number, s.status; end if;
  if s.bag_id = b.id then raise exception 'AWB % is already in this bag', s.awb_number; end if;
  if s.bag_id is not null and not p_move then
    select bag_code into other from public.bags where id = s.bag_id;
    raise exception 'AWB % is already in bag % — tick "move" to move it', s.awb_number, other;
  end if;
  update public.shipments set bag_id = b.id where id = s.id;
  return json_build_object('awb_number', s.awb_number, 'receiver', s.receiver_name, 'city', s.receiver_city, 'pieces', s.pieces);
end $$;

create or replace function public.remove_from_bag(p_shipment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed'; end if;
  select b.status into st from public.shipments s join public.bags b on b.id = s.bag_id where s.id = p_shipment;
  if st is not null and st <> 'Open' then raise exception 'Bag is % — reopen it to remove bookings', st; end if;
  update public.shipments set bag_id = null where id = p_shipment and public.can_see_location(location_id);
end $$;

grant execute on function public.add_to_bag(uuid, text, boolean) to authenticated;
grant execute on function public.remove_from_bag(uuid) to authenticated;

-- Bag list with counts.
create or replace view public.bag_summary with (security_invoker = true) as
select b.*,
       count(s.id)                         as bookings,
       coalesce(sum(s.pieces), 0)          as pieces,
       coalesce(sum(s.actual_weight), 0)   as contents_weight
from public.bags b
left join public.shipments s on s.bag_id = b.id
group by b.id;

-- Invoice balances: expose finalization (column appended so existing view can be replaced).
create or replace view public.invoice_balances with (security_invoker = true) as
select
  s.id as shipment_id, s.invoice_number, s.awb_number, s.booking_date, s.status, s.payment_mode,
  s.billed_customer_id as customer_id, s.billing_name, s.billing_company,
  s.sender_city, s.receiver_city, s.total_amount,
  coalesce(p.paid, 0)                   as paid,
  s.total_amount - coalesce(p.paid, 0)  as balance,
  s.booking_date + coalesce(c.credit_days, 0) as due_date,
  s.invoice_finalized
from public.shipments s
left join (select shipment_id, sum(amount) paid from public.payments
           where shipment_id is not null group by shipment_id) p on p.shipment_id = s.id
left join public.customers c on c.id = s.billed_customer_id
where s.status <> 'Cancelled';