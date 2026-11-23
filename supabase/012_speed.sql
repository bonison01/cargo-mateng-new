-- /home/claude/cargoflow/supabase/012_speed.sql
-- Run AFTER 011. Safe to re-run. Faster lists:
--  • Read rules check "who am I / which locations / which date window" once per query, not once per row.
--  • Indexes for the shipments and bags lists.
--  • shipment_tab_counts / bag_tab_counts: all tab counts in one call.

-- ───────── helpers (evaluated once per query when wrapped in (select …)) ─────────
create or replace function public.my_all_locations()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select 'admin' = any(jobs) or all_locations from public.profiles where id = auth.uid() and status = 'active'), false);
$$;
create or replace function public.my_location_ids()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce((select location_ids from public.profiles where id = auth.uid() and status = 'active'), '{}');
$$;
grant execute on function public.my_all_locations(), public.my_location_ids() to authenticated;

-- ───────── read rules (same meaning as 008, evaluated once per query) ─────────
drop policy if exists shipments_select on public.shipments;
create policy shipments_select on public.shipments for select using (
  (select public.is_active_user())
  and (location_id is null or (select public.my_all_locations()) or location_id = any((select public.my_location_ids())::uuid[]))
  and ((select public.my_data_start()) is null or booking_date >= (select public.my_data_start()))
);

drop policy if exists bags_select on public.bags;
create policy bags_select on public.bags for select using (
  (select public.is_active_user())
  and (location_id is null or (select public.my_all_locations()) or location_id = any((select public.my_location_ids())::uuid[]))
  and ((select public.my_data_start()) is null or created_at::date >= (select public.my_data_start()))
);

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select using (
  (select public.is_active_user())
  and ((select public.my_data_start()) is null or paid_on >= (select public.my_data_start()))
  and (shipment_id is null or exists (select 1 from public.shipments s where s.id = shipment_id))
);

drop policy if exists cash_select on public.cash_entries;
create policy cash_select on public.cash_entries for select using (
  ((select public.has_job('accounts')) or (select public.has_job('reports')) or (select public.has_job('cashflow')))
  and (location_id is null or (select public.my_all_locations()) or location_id = any((select public.my_location_ids())::uuid[]))
  and ((select public.my_data_start()) is null or entry_date >= (select public.my_data_start()))
);

drop policy if exists dockets_select on public.dockets;
create policy dockets_select on public.dockets for select using (
  (select public.has_job('dockets'))
  and (location_id is null or (select public.my_all_locations()) or location_id = any((select public.my_location_ids())::uuid[]))
  and ((select public.my_data_start()) is null or docket_date >= (select public.my_data_start()))
);

drop policy if exists activity_select on public.activity_log;
create policy activity_select on public.activity_log for select using (
  ((select public.has_job('admin')) or (select public.has_job('audit')) or user_id = (select auth.uid()))
  and ((select public.my_data_start()) is null or at::date >= (select public.my_data_start()))
);

drop policy if exists customers_select on public.customers;
create policy customers_select on public.customers for select using ((select public.is_active_user()));

-- ───────── indexes ─────────
create index if not exists shipments_created_idx on public.shipments (created_at desc);
create index if not exists shipments_review_idx on public.shipments (created_at desc) where needs_review;
create index if not exists shipments_due_idx on public.shipments (created_at desc) where balance_due > 0;
create index if not exists payments_shipment_idx on public.payments (shipment_id);
create index if not exists parcels_shipment_idx on public.parcels (shipment_id, piece_no);
create index if not exists events_shipment_idx on public.shipment_events (shipment_id, created_at);
create index if not exists bags_created_idx on public.bags (created_at desc);
create index if not exists bags_status_idx on public.bags (status);

-- ───────── all shipment tab counts in one call (respects the read rules above) ─────────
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
    'nobag',     count(*) filter (where bag_id is null and status not in ('Delivered','Cancelled','RTO')),
    'transit',   count(*) filter (where bag_id is not null and bag_status not in ('Received','Closed')),
    'ready',     count(*) filter (where bag_status in ('Received','Closed') and status not in ('Delivered','Cancelled','RTO')),
    'review',    count(*) filter (where needs_review),
    'due',       count(*) filter (where balance_due > 0 and status <> 'Cancelled'),
    'delivered', count(*) filter (where status = 'Delivered'))
  from base;
$$;
grant execute on function public.shipment_tab_counts(text, date, date, text, text, text, boolean, uuid) to authenticated;

create or replace function public.bag_tab_counts(p_search text default null, p_loc uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
    select status, count(*) n from public.bags
     where (coalesce(p_search, '') = '' or concat_ws(' ', bag_code, destination, seal_no, current_location) ilike '%' || p_search || '%')
       and (p_loc is null or location_id = p_loc)
     group by status) x;
$$;
grant execute on function public.bag_tab_counts(text, uuid) to authenticated;

-- ───────── bag_summary: totals worked out only for the bags actually shown ─────────
-- (the old GROUP BY version added up every bag before filtering / paging)
drop view if exists public.bag_summary;
create view public.bag_summary with (security_invoker = true) as
select b.*,
       x.bookings,
       x.pieces,
       x.contents_weight,
       (select docket_no from public.dockets d where d.id = b.docket_id) as docket_no
from public.bags b
cross join lateral (
  select count(s.id)::bigint                     as bookings,
         coalesce(sum(s.pieces), 0)::bigint      as pieces,
         coalesce(sum(s.actual_weight), 0)       as contents_weight
    from public.shipments s where s.bag_id = b.id
) x;
grant select on public.bag_summary to authenticated;