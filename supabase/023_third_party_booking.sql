-- /home/claude/cargoflow/supabase/023_third_party_booking.sql
-- Third-party bookings: shipments we book through another carrier (India Post, DTDC…).
-- They live in the same tables as our own bookings and are told apart by is_third_party.
-- The carrier name / tracking no. / tracking link reuse third_party_carrier / third_party_awb /
-- third_party_url (added in 002). Run after 022 / 013_delete_shipments. Safe to re-run.
-- Bag rule as in your 012_arrived_releases_bookings: a bag that has Arrived at Warehouse releases its bookings.

-- ── Shipments ──
alter table public.shipments add column if not exists is_third_party boolean not null default false;
alter table public.shipments add column if not exists carrier_cost numeric(12,2) not null default 0;   -- what we pay the carrier
alter table public.shipments add column if not exists carrier_booked_on date;                         -- date handed to the carrier
create index if not exists shipments_tp_created_idx on public.shipments (is_third_party, created_at desc);
create index if not exists shipments_tp_awb_idx on public.shipments (third_party_awb) where third_party_awb is not null;

-- ── Cash flow: each entry belongs to one side (own network / third party) ──
alter table public.cash_entries add column if not exists is_third_party boolean not null default false;
create index if not exists cash_entries_tp_idx on public.cash_entries (is_third_party, entry_date desc);

-- Entries linked to a booking always follow that booking.
create or replace function public.cash_entry_side()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.shipment_id is not null then
    select s.is_third_party into new.is_third_party from public.shipments s where s.id = new.shipment_id;
    new.is_third_party := coalesce(new.is_third_party, false);
  end if;
  return new;
end $$;
drop trigger if exists cash_entries_side on public.cash_entries;
create trigger cash_entries_side before insert or update of shipment_id on public.cash_entries
  for each row execute function public.cash_entry_side();

-- If a booking is switched between own / third party, its cash entries move with it.
create or replace function public.shipment_side_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.cash_entries set is_third_party = new.is_third_party where shipment_id = new.id;
  return null;
end $$;
drop trigger if exists shipments_side_sync on public.shipments;
create trigger shipments_side_sync after update of is_third_party on public.shipments
  for each row when (old.is_third_party is distinct from new.is_third_party)
  execute function public.shipment_side_sync();

update public.cash_entries c set is_third_party = s.is_third_party
  from public.shipments s where s.id = c.shipment_id and c.is_third_party <> s.is_third_party;

-- ── Status rule: third-party bookings never go into our bags, so their status is free ──
create or replace function public.guard_bagged_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if coalesce(current_setting('cargoflow.via_bag', true), '') = '1' then return new; end if;
  if pg_trigger_depth() > 1 then return new; end if;

  select s.bag_id, s.is_third_party, bg.bag_code, bg.status into b
    from public.shipments s left join public.bags bg on bg.id = s.bag_id
   where s.id = new.shipment_id;

  if b.is_third_party and b.bag_id is null then return new; end if;  -- carrier moves it, we just record the status
  if b.bag_id is null then
    if new.status in ('Picked Up', 'On Hold', 'Cancelled') then return new; end if;
    raise exception 'Add this booking to a bag first. Before bagging it can only be marked Picked Up, On Hold or Cancelled.';
  end if;
  if b.status not in ('Arrived at Warehouse', 'Closed') then
    raise exception 'This booking is in bag % (status: %). Its status moves with the bag until the bag has Arrived at the destination warehouse.', b.bag_code, b.status;
  end if;
  return new;
end $$;

-- ── Tab counts, now per side (p_third_party) with two extra third-party tabs ──
drop function if exists public.shipment_tab_counts(text, date, date, text, text, text, boolean, uuid);
create or replace function public.shipment_tab_counts(
  p_search text default null, p_from date default null, p_to date default null, p_status text default null,
  p_mode text default null, p_pay text default null, p_final boolean default null, p_loc uuid default null,
  p_third_party boolean default null, p_carrier text default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with base as (
    select s.status, s.bag_id, s.needs_review, s.balance_due, s.third_party_awb, b.status as bag_status
      from public.shipments s
      left join public.bags b on b.id = s.bag_id
     where (p_from is null or s.booking_date >= p_from)
       and (p_to is null or s.booking_date <= p_to)
       and (p_status is null or s.status = p_status)
       and (p_mode is null or s.transport_mode = p_mode)
       and (p_pay is null or s.payment_mode = p_pay)
       and (p_final is null or s.invoice_finalized = p_final)
       and (p_loc is null or s.location_id = p_loc)
       and (p_third_party is null or s.is_third_party = p_third_party)
       and (p_carrier is null or s.third_party_carrier = p_carrier)
       and (coalesce(p_search, '') = '' or concat_ws(' ', s.awb_number, s.invoice_number, s.sender_name, s.sender_company, s.sender_phone,
              s.sender_city, s.sender_pincode, s.sender_gstin, s.receiver_name, s.receiver_company, s.receiver_phone, s.receiver_city,
              s.receiver_pincode, s.receiver_gstin, s.billing_name, s.billing_company, s.billing_phone, s.product_description,
              s.customer_invoice_no, s.third_party_carrier, s.third_party_awb, b.bag_code) ilike '%' || p_search || '%')
  )
  select jsonb_build_object(
    'all',       count(*),
    'open',      count(*) filter (where status <> 'Delivered' or balance_due > 0 or needs_review),
    'nobag',     count(*) filter (where bag_id is null and status not in ('Delivered','Cancelled','RTO')),
    'transit',   count(*) filter (where bag_id is not null and bag_status <> 'Arrived at Warehouse'),
    'ready',     count(*) filter (where bag_status = 'Arrived at Warehouse' and status not in ('Delivered','Cancelled','RTO')),
    'review',    count(*) filter (where needs_review),
    'due',       count(*) filter (where balance_due > 0 and status <> 'Cancelled'),
    'delivered', count(*) filter (where status = 'Delivered'),
    -- third-party tabs
    'notrack',   count(*) filter (where coalesce(third_party_awb, '') = '' and status not in ('Delivered','Cancelled','RTO')),
    'tptransit', count(*) filter (where coalesce(third_party_awb, '') <> '' and status not in ('Delivered','Cancelled','RTO')))
  from base;
$$;
grant execute on function public.shipment_tab_counts(text, date, date, text, text, text, boolean, uuid, boolean, text) to authenticated;

-- ── Public tracking also works with the carrier's tracking no. ──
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
     or (s.third_party_awb is not null and upper(s.third_party_awb) = upper(trim(p_awb)))
  order by (s.awb_number = split_part(trim(p_awb), '-', 1)) desc
  limit 1;
$$;
grant execute on function public.track_shipment(text) to anon, authenticated;

-- ── Default carrier for new third-party bookings (Business Settings) ──
alter table public.company_settings add column if not exists default_carrier text default 'India Post';