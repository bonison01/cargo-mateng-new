-- /home/claude/cargoflow/supabase/016_logo_dashboard.sql
-- Run AFTER 015. Safe to re-run.
--  1) Logo upload from Business Settings (public "branding" storage folder).
--  2) Dashboard cards chosen per user by the admin; money figures only for those allowed.
--  3) "Pending" = not yet received at the destination warehouse, with a list of the oldest.

-- ───────── 1) Logo ─────────
alter table public.company_settings
  add column if not exists logo_dark_url  text,          -- logo for the green menu / sign-in (usually white)
  add column if not exists logo_light_url text,          -- logo for white paper: invoices, labels (usually coloured)
  add column if not exists logo_scale     int not null default 100 check (logo_scale between 40 and 300);

insert into storage.buckets (id, name, public) values ('branding', 'branding', true) on conflict (id) do update set public = true;
drop policy if exists branding_read on storage.objects;
create policy branding_read on storage.objects for select using (bucket_id = 'branding');
drop policy if exists branding_write on storage.objects;
create policy branding_write on storage.objects for insert to authenticated with check (bucket_id = 'branding' and public.has_job('admin'));
drop policy if exists branding_update on storage.objects;
create policy branding_update on storage.objects for update to authenticated using (bucket_id = 'branding' and public.has_job('admin'));
drop policy if exists branding_delete on storage.objects;
create policy branding_delete on storage.objects for delete to authenticated using (bucket_id = 'branding' and public.has_job('admin'));

-- The sign-in page needs the logo before anyone signs in: expose only the logo fields.
create or replace function public.public_branding()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('company_name', company_name, 'logo_dark_url', logo_dark_url,
                           'logo_light_url', logo_light_url, 'logo_scale', logo_scale)
    from public.company_settings where id = 1;
$$;
grant execute on function public.public_branding() to anon, authenticated;

-- ───────── 2) Dashboard cards per user ─────────
-- null = the default set for the user's jobs; otherwise exactly these cards.
alter table public.profiles add column if not exists dashboard_cards text[];

create or replace function public.dashboard_cards_for(p public.profiles)
returns text[] language sql immutable as $$
  select case
    when 'admin' = any(p.jobs) then array['today','pending','pickup','transit','delivered','exceptions','revenue','cod','dues','chart','status','pending_list','recent']
    when p.dashboard_cards is not null then p.dashboard_cards
    when p.jobs && array['accounts','reports'] then array['today','pending','pickup','transit','delivered','exceptions','revenue','cod','dues','chart','status','pending_list','recent']
    else array['today','pending','pickup','transit','delivered','exceptions','chart','status','pending_list','recent']
  end;
$$;

-- Same name as before, so the app keeps working; now returns only the cards this user may see.
create or replace function public.dashboard_stats()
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
      'today', (select count(*) from shipments where booking_date = d),
      'total', (select count(*) from shipments)); end if;
  if 'pending' = any(c) or 'pending_list' = any(c) then o := o || jsonb_build_object(
      'pending', (select count(*) from shipments s left join bags b on b.id = s.bag_id
                   where s.status not in ('Delivered','Cancelled','RTO') and (b.id is null or b.status not in ('Received','Closed'))),
      'pending_split', (select jsonb_build_object(
                          'not_bagged', count(*) filter (where b.id is null),
                          'at_origin',  count(*) filter (where b.status in ('Open','Sealed')),
                          'on_the_way', count(*) filter (where b.status in ('Dispatched','In Transit','Arrived at Warehouse','Out for Delivery')))
                        from shipments s left join bags b on b.id = s.bag_id
                        where s.status not in ('Delivered','Cancelled','RTO') and (b.id is null or b.status not in ('Received','Closed')))); end if;
  if 'pending_list' = any(c) then o := o || jsonb_build_object('pending_list', coalesce((
      select jsonb_agg(x order by x.booking_date, x.awb_number) from (
        select s.id, s.awb_number, s.booking_date, s.status, s.sender_city, s.receiver_city, s.receiver_name, s.pieces,
               b.bag_code, b.status as bag_status, (d - s.booking_date) as days
          from shipments s left join bags b on b.id = s.bag_id
         where s.status not in ('Delivered','Cancelled','RTO') and (b.id is null or b.status not in ('Received','Closed'))
         order by s.booking_date, s.awb_number limit 12) x), '[]'::jsonb)); end if;
  if 'pickup' = any(c) then o := o || jsonb_build_object('pending_pickup', (select count(*) from shipments where pickup_required and status = 'Booked')); end if;
  if 'transit' = any(c) then o := o || jsonb_build_object('in_transit', (select count(*) from shipments where status in ('Picked Up','In Transit','Out for Delivery'))); end if;
  if 'delivered' = any(c) then o := o || jsonb_build_object('delivered', (select count(*) from shipments where status = 'Delivered')); end if;
  if 'exceptions' = any(c) then o := o || jsonb_build_object('exceptions', (select count(*) from shipments where status in ('On Hold','RTO'))); end if;
  if 'revenue' = any(c) then o := o || jsonb_build_object('month_revenue', (select coalesce(sum(total_amount),0) from shipments
      where date_trunc('month', booking_date) = date_trunc('month', d) and status <> 'Cancelled')); end if;
  if 'cod' = any(c) then o := o || jsonb_build_object('cod_pending', (select coalesce(sum(cod_amount),0) from shipments
      where payment_mode = 'COD' and status not in ('Delivered','Cancelled','RTO'))); end if;
  if 'dues' = any(c) then o := o || jsonb_build_object(
      'outstanding', (select coalesce(sum(greatest(balance_due,0)),0) from shipments where status <> 'Cancelled'),
      'overdue', (select coalesce(sum(overdue),0) from customer_balances)); end if;
  if 'status' = any(c) then o := o || jsonb_build_object(
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from shipments group by status) x),
      'by_mode', (select coalesce(jsonb_object_agg(transport_mode, n), '{}'::jsonb) from (select transport_mode, count(*) n from shipments group by transport_mode) x)); end if;
  if 'chart' = any(c) then o := o || jsonb_build_object('daily', (select jsonb_agg(jsonb_build_object(
      'day', g::date,
      'count', (select count(*) from shipments where booking_date = g::date),
      'revenue', case when 'revenue' = any(c) then (select coalesce(sum(total_amount),0) from shipments where booking_date = g::date and status <> 'Cancelled') end
    ) order by g) from generate_series(d - 13, d, interval '1 day') g)); end if;
  return o::json;
end $$;
grant execute on function public.dashboard_stats() to authenticated;