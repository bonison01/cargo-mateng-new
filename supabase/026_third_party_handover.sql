-- /home/claude/merge/supabase/026_third_party_handover.sql
-- Third-party bookings: our job ends once the parcel is booked with the carrier (India Post etc.).
--  • Entering the carrier's tracking ID moves the booking to "Booked with Carrier" (logged in its history).
--  • After that the carrier updates the status on its own site; staff can only put it On Hold or Cancel it.
--  • The tracking page shows our steps and then sends the customer to the carrier with the tracking ID.
--  • Tabs and Dashboard treat "Booked with Carrier" as done on our side.
-- Run after 025. Safe to re-run.

-- ── 1) Tracking ID in → Booked with Carrier ──
create or replace function public.shipment_tp_handover()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  had text := case when tg_op = 'UPDATE' then coalesce(old.third_party_awb, '') else '' end;
  now_no text := coalesce(new.third_party_awb, '');
  carrier text := coalesce(nullif(new.third_party_carrier, ''), 'the carrier');
begin
  if not new.is_third_party or new.status in ('Delivered', 'Cancelled', 'RTO') or had = now_no then return null; end if;
  if now_no <> '' and had = '' then
    insert into public.shipment_events (shipment_id, status, location, remarks)
    values (new.id, 'Booked with Carrier', carrier, 'Booked with ' || carrier || ' · tracking ID ' || now_no);
  elsif now_no <> '' then
    insert into public.shipment_events (shipment_id, status, location, remarks)
    values (new.id, 'Booked with Carrier', carrier, 'Tracking ID changed to ' || now_no);
  elsif new.status = 'Booked with Carrier' then
    insert into public.shipment_events (shipment_id, status, location, remarks)
    values (new.id, 'Booked', null, 'Carrier tracking ID removed');
  end if;
  return null;
end $$;
-- named after shipments_ai so the first "Booked" event of a new booking comes before this one
drop trigger if exists shipments_tp_handover on public.shipments;
create trigger shipments_tp_handover after insert or update of third_party_awb on public.shipments
  for each row execute function public.shipment_tp_handover();

-- Bookings that already have a tracking ID move over now.
insert into public.shipment_events (shipment_id, status, location, remarks)
select s.id, 'Booked with Carrier', coalesce(s.third_party_carrier, 'the carrier'),
       'Booked with ' || coalesce(s.third_party_carrier, 'the carrier') || ' · tracking ID ' || s.third_party_awb
  from public.shipments s
 where s.is_third_party and coalesce(s.third_party_awb, '') <> ''
   and s.status not in ('Booked with Carrier', 'Delivered', 'Cancelled', 'RTO');

-- ── 2) Staff status changes on third-party bookings ──
-- Booked / On Hold / Cancelled, and Booked with Carrier only once the tracking ID is in (e.g. back from
-- On Hold). Transit and delivery statuses belong to the carrier.
create or replace function public.guard_tp_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare tp boolean; no text;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  select is_third_party, coalesce(third_party_awb, '') into tp, no from public.shipments where id = new.shipment_id;
  if not coalesce(tp, false) then return new; end if;
  if new.status in ('Booked', 'On Hold', 'Cancelled') then return new; end if;
  if new.status = 'Booked with Carrier' then
    if no <> '' then return new; end if;  -- e.g. back from On Hold
    raise exception 'Enter the carrier''s tracking ID instead: that marks the booking as Booked with Carrier.';
  end if;
  raise exception 'Third-party bookings are tracked by the carrier once booked with them. You can only put it On Hold or Cancel it here.';
end $$;
drop trigger if exists events_bi_tp_guard on public.shipment_events;
create trigger events_bi_tp_guard before insert on public.shipment_events
  for each row execute function public.guard_tp_status();

-- ── 3) Public tracking tells the page it is a third-party booking ──
create or replace function public.track_shipment(p_awb text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'awb_number', s.awb_number, 'status', s.status,
    'origin', s.sender_city, 'destination', coalesce(s.shipping_city, s.receiver_city),
    'booking_date', s.booking_date, 'expected_delivery', s.expected_delivery,
    'transport_mode', s.transport_mode, 'service_type', s.service_type, 'pieces', s.pieces,
    'third_party_carrier', s.third_party_carrier, 'third_party_awb', s.third_party_awb,
    'third_party_url', s.third_party_url, 'is_third_party', s.is_third_party,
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

-- ── 4) Tab counts: "Booked with Carrier" is done on our side ──
create or replace function public.shipment_tab_counts(
  p_search text default null, p_from date default null, p_to date default null, p_status text default null,
  p_mode text default null, p_pay text default null, p_final boolean default null, p_loc uuid default null,
  p_third_party boolean default null, p_carrier text default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with base as (
    select s.status, s.bag_id, s.needs_review, s.balance_due, s.third_party_awb, s.is_third_party, b.status as bag_status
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
    -- a third-party booking is done on our side once it is booked with the carrier
    'open',      count(*) filter (where (status <> 'Delivered' and not (is_third_party and status in ('Booked with Carrier','Cancelled'))) or balance_due > 0 or needs_review),
    'nobag',     count(*) filter (where bag_id is null and status not in ('Delivered','Cancelled','RTO')),
    'transit',   count(*) filter (where bag_id is not null and bag_status <> 'Arrived at Warehouse'),
    'ready',     count(*) filter (where bag_status = 'Arrived at Warehouse' and status not in ('Delivered','Cancelled','RTO')),
    'review',    count(*) filter (where needs_review),
    'due',       count(*) filter (where balance_due > 0 and status <> 'Cancelled'),
    'delivered', count(*) filter (where status = 'Delivered'),
    -- third-party tabs
    'notrack',   count(*) filter (where is_third_party and status not in ('Booked with Carrier','Delivered','Cancelled','RTO')),
    'tptransit', count(*) filter (where is_third_party and status = 'Booked with Carrier'),
    'cancelled', count(*) filter (where status = 'Cancelled'))
  from base;
$$;
grant execute on function public.shipment_tab_counts(text, date, date, text, text, text, boolean, uuid, boolean, text) to authenticated;

-- ── 5) Dashboard: same rule ──
create or replace function public.dashboard_stats(p_third_party boolean default null)
returns json language plpgsql stable security invoker set search_path = public as $$
declare
  me public.profiles;
  c text[];
  d date := (now() at time zone 'Asia/Kolkata')::date;
  o jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.status <> 'active' then return '{}'::json; end if;
  c := public.dashboard_cards_for(me);
  o := jsonb_build_object('cards', to_jsonb(c));

  if 'today' = any(c) then o := o || jsonb_build_object(
      'today', (select count(*) from public.dash_shipments(p_third_party) shipments where booking_date = d),
      'total', (select count(*) from public.dash_shipments(p_third_party) shipments)); end if;
  if 'pending' = any(c) or 'pending_list' = any(c) then o := o || jsonb_build_object(
      'pending', (select count(*) from public.dash_shipments(p_third_party) s left join bags b on b.id = s.bag_id
                   where s.status not in ('Delivered','Cancelled','RTO','Booked with Carrier') and (b.id is null or b.status <> 'Arrived at Warehouse')),
      'pending_split', (select jsonb_build_object(
                          'not_bagged', count(*) filter (where b.id is null),
                          'at_origin',  count(*) filter (where b.status in ('Open','Sealed')),
                          'on_the_way', count(*) filter (where b.status in ('Dispatched','In Transit','Offloaded / Backlog')),
                          'no_tracking', count(*) filter (where s.is_third_party),
                          'with_carrier', (select count(*) from public.dash_shipments(p_third_party) x where x.is_third_party and x.status = 'Booked with Carrier'))
                        from public.dash_shipments(p_third_party) s left join bags b on b.id = s.bag_id
                        where s.status not in ('Delivered','Cancelled','RTO','Booked with Carrier') and (b.id is null or b.status <> 'Arrived at Warehouse'))); end if;
  if 'pending_list' = any(c) then o := o || jsonb_build_object('pending_list', coalesce((
      select jsonb_agg(x order by x.booking_date, x.awb_number) from (
        select s.id, s.awb_number, s.booking_date, s.status, s.sender_city, s.receiver_city, s.receiver_name, s.pieces,
               b.bag_code, b.status as bag_status, (d - s.booking_date) as days,
               s.is_third_party, s.third_party_carrier, s.third_party_awb
          from public.dash_shipments(p_third_party) s left join bags b on b.id = s.bag_id
         where s.status not in ('Delivered','Cancelled','RTO','Booked with Carrier') and (b.id is null or b.status <> 'Arrived at Warehouse')
         order by s.booking_date, s.awb_number limit 12) x), '[]'::jsonb)); end if;
  if 'pickup' = any(c) then o := o || jsonb_build_object('pending_pickup', (select count(*) from public.dash_shipments(p_third_party) shipments where pickup_required and status = 'Booked')); end if;
  if 'transit' = any(c) then o := o || jsonb_build_object('in_transit', (select count(*) from public.dash_shipments(p_third_party) shipments where status in ('Picked Up','In Transit','Out for Delivery','Booked with Carrier'))); end if;
  if 'delivered' = any(c) then o := o || jsonb_build_object('delivered', (select count(*) from public.dash_shipments(p_third_party) shipments where status = 'Delivered')); end if;
  if 'exceptions' = any(c) then o := o || jsonb_build_object('exceptions', (select count(*) from public.dash_shipments(p_third_party) shipments where status in ('On Hold','RTO'))); end if;
  if 'revenue' = any(c) then o := o || jsonb_build_object('month_revenue', (select coalesce(sum(total_amount),0) from public.dash_shipments(p_third_party) shipments
      where date_trunc('month', booking_date) = date_trunc('month', d) and status <> 'Cancelled')); end if;
  if 'cod' = any(c) then o := o || jsonb_build_object('cod_pending', (select coalesce(sum(cod_amount),0) from public.dash_shipments(p_third_party) shipments
      where payment_mode = 'COD' and status not in ('Delivered','Cancelled','RTO'))); end if;
  if 'dues' = any(c) then o := o || jsonb_build_object(
      'outstanding', (select coalesce(sum(greatest(balance_due,0)),0) from public.dash_shipments(p_third_party) shipments where status <> 'Cancelled'),
      'overdue', case when coalesce(p_third_party, false) then null else (select coalesce(sum(overdue),0) from customer_balances) end); end if;
  if 'status' = any(c) then o := o || jsonb_build_object(
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.dash_shipments(p_third_party) shipments group by status) x),
      'by_mode', (select coalesce(jsonb_object_agg(transport_mode, n), '{}'::jsonb) from (select transport_mode, count(*) n from public.dash_shipments(p_third_party) shipments group by transport_mode) x)); end if;
  if 'chart' = any(c) then o := o || jsonb_build_object('daily', (select jsonb_agg(jsonb_build_object(
      'day', g::date,
      'count', (select count(*) from public.dash_shipments(p_third_party) shipments where booking_date = g::date),
      'revenue', case when 'revenue' = any(c) then (select coalesce(sum(total_amount),0) from public.dash_shipments(p_third_party) shipments where booking_date = g::date and status <> 'Cancelled') end
    ) order by g) from generate_series(d - 13, d, interval '1 day') g)); end if;
  return o::json;
end $$;
grant execute on function public.dashboard_stats(boolean) to authenticated;