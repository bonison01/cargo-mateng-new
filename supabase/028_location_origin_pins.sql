-- /home/claude/merge/supabase/028_location_origin_pins.sql
-- Shipments are listed per origin: each location sees the bookings whose SENDER PIN is its own PIN
-- or one of the extra PINs set on it (Business Settings → Locations → "Also show bookings sent from").
-- Safe to run more than once.

-- 1) extra sender PINs per location
alter table public.locations add column if not exists origin_pincodes text[] not null default '{}';

create or replace function public.locations_clean_pins()
returns trigger language plpgsql as $$
begin
  -- keep only 6-digit PINs, no duplicates, and not the location's own PIN (that one is always included)
  new.origin_pincodes := coalesce(array(
    select distinct p from unnest(coalesce(new.origin_pincodes, '{}')) p
     where p ~ '^[0-9]{6}$' and p is distinct from new.pincode order by p), '{}');
  return new;
end $$;
drop trigger if exists locations_clean_pins on public.locations;
create trigger locations_clean_pins before insert or update of origin_pincodes, pincode on public.locations
  for each row execute function public.locations_clean_pins();

-- 2) tab counts take the same origin filter as the list
drop function if exists public.shipment_tab_counts(text, date, date, text, text, text, boolean, uuid, boolean, text);
create or replace function public.shipment_tab_counts(
  p_search text default null, p_from date default null, p_to date default null, p_status text default null,
  p_mode text default null, p_pay text default null, p_final boolean default null, p_loc uuid default null,
  p_third_party boolean default null, p_carrier text default null,
  p_pins text[] default null, p_not_pins text[] default null)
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
       and (p_pins is null or s.sender_pincode = any(p_pins))                                   -- origin: this location's PINs
       and (p_not_pins is null or not (s.sender_pincode = any(p_not_pins)))                     -- origin: PINs no location covers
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
grant execute on function public.shipment_tab_counts(text, date, date, text, text, text, boolean, uuid, boolean, text, text[], text[]) to authenticated;

create index if not exists shipments_sender_pincode_idx on public.shipments (sender_pincode);