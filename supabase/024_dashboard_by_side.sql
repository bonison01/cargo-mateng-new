-- /home/claude/cargoflow/supabase/024_dashboard_by_side.sql
-- Dashboard follows the header switch: own network or third-party bookings (p_third_party).
-- null = everything (old behaviour). Run after 023. Safe to re-run.
-- Pending = not yet Arrived at Warehouse (your bag rule from 012_arrived_releases_bookings).

-- Bookings of one side (inlined by Postgres, row-level security still applies).
create or replace function public.dash_shipments(p_third_party boolean)
returns setof public.shipments language sql stable security invoker set search_path = public as $$
  select * from public.shipments where p_third_party is null or is_third_party = p_third_party
$$;
grant execute on function public.dash_shipments(boolean) to authenticated;

drop function if exists public.dashboard_stats();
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
                   where s.status not in ('Delivered','Cancelled','RTO') and (b.id is null or b.status <> 'Arrived at Warehouse')),
      'pending_split', (select jsonb_build_object(
                          'not_bagged', count(*) filter (where b.id is null),
                          'at_origin',  count(*) filter (where b.status in ('Open','Sealed')),
                          'on_the_way', count(*) filter (where b.status in ('Dispatched','In Transit','Offloaded / Backlog')),
                          'no_tracking', count(*) filter (where s.is_third_party and coalesce(s.third_party_awb, '') = ''),
                          'with_carrier', count(*) filter (where s.is_third_party and coalesce(s.third_party_awb, '') <> ''))
                        from public.dash_shipments(p_third_party) s left join bags b on b.id = s.bag_id
                        where s.status not in ('Delivered','Cancelled','RTO') and (b.id is null or b.status <> 'Arrived at Warehouse'))); end if;
  if 'pending_list' = any(c) then o := o || jsonb_build_object('pending_list', coalesce((
      select jsonb_agg(x order by x.booking_date, x.awb_number) from (
        select s.id, s.awb_number, s.booking_date, s.status, s.sender_city, s.receiver_city, s.receiver_name, s.pieces,
               b.bag_code, b.status as bag_status, (d - s.booking_date) as days,
               s.is_third_party, s.third_party_carrier, s.third_party_awb
          from public.dash_shipments(p_third_party) s left join bags b on b.id = s.bag_id
         where s.status not in ('Delivered','Cancelled','RTO') and (b.id is null or b.status <> 'Arrived at Warehouse')
         order by s.booking_date, s.awb_number limit 12) x), '[]'::jsonb)); end if;
  if 'pickup' = any(c) then o := o || jsonb_build_object('pending_pickup', (select count(*) from public.dash_shipments(p_third_party) shipments where pickup_required and status = 'Booked')); end if;
  if 'transit' = any(c) then o := o || jsonb_build_object('in_transit', (select count(*) from public.dash_shipments(p_third_party) shipments where status in ('Picked Up','In Transit','Out for Delivery'))); end if;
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