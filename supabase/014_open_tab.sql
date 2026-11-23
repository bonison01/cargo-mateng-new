-- /home/claude/cargoflow/supabase/014_open_tab.sql
-- Adds the "Active" count to shipment_tab_counts. Active (the default Shipments tab) = not delivered,
-- plus delivered bookings that still have payment due or need details. Run after 012. Safe to re-run.
create or replace function public.shipment_tab_counts(
  p_search text default null, p_from date default null, p_to date default null, p_status text default null,
  p_mode text default null, p_pay text default null, p_final boolean default null, p_loc uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with base as (
    select s.status, s.bag_id, s.needs_review, s.balance_due, b.status as bag_status
      from public.shipments s
      left join public.bags b on b.id = s.bag_id
     where (p_from is null or s.booking_date >= p_from)
       and (p_to is null or s.booking_date <= p_to)
       and (p_status is null or s.status = p_status)
       and (p_mode is null or s.transport_mode = p_mode)
       and (p_pay is null or s.payment_mode = p_pay)
       and (p_final is null or s.invoice_finalized = p_final)
       and (p_loc is null or s.location_id = p_loc)
       and (coalesce(p_search, '') = '' or concat_ws(' ', s.awb_number, s.invoice_number, s.sender_name, s.sender_company, s.sender_phone,
              s.sender_city, s.sender_pincode, s.sender_gstin, s.receiver_name, s.receiver_company, s.receiver_phone, s.receiver_city,
              s.receiver_pincode, s.receiver_gstin, s.billing_name, s.billing_company, s.billing_phone, s.product_description,
              s.customer_invoice_no, s.third_party_awb, b.bag_code) ilike '%' || p_search || '%')
  )
  select jsonb_build_object(
    'all',       count(*),
    'open',      count(*) filter (where status <> 'Delivered' or balance_due > 0 or needs_review),
    'nobag',     count(*) filter (where bag_id is null and status not in ('Delivered','Cancelled','RTO')),
    'transit',   count(*) filter (where bag_id is not null and bag_status not in ('Received','Closed')),
    'ready',     count(*) filter (where bag_status in ('Received','Closed') and status not in ('Delivered','Cancelled','RTO')),
    'review',    count(*) filter (where needs_review),
    'due',       count(*) filter (where balance_due > 0 and status <> 'Cancelled'),
    'delivered', count(*) filter (where status = 'Delivered'))
  from base;
$$;