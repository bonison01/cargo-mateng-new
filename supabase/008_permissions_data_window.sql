-- /home/claude/cargoflow/supabase/008_permissions_data_window.sql
-- Run AFTER 001–007. Safe to re-run.
-- 1) New permissions: 'cashflow' (view + manage cash flow) and 'dockets' (view + manage dockets).
-- 2) Per-user data history window set by the admin: full, last 3/6/12 months, or from a custom date.
--    Enforced in the database for every dated table the user reads.

-- ───────────────────────── Data window ─────────────────────────
alter table public.profiles
  add column if not exists data_window text not null default 'full',
  add column if not exists data_from   date;
do $$ begin
  alter table public.profiles add constraint profiles_data_window_chk check (data_window in ('full','3m','6m','12m','custom'));
exception when duplicate_object then null; end $$;

-- First date the current user may see (null = everything). Admins always see everything.
create or replace function public.my_data_start()
returns date language sql stable security definer set search_path = public as $$
  select case
    when p.id is null or 'admin' = any(p.jobs) then null
    when p.data_window = '3m'  then ((now() at time zone 'Asia/Kolkata')::date - interval '3 months')::date
    when p.data_window = '6m'  then ((now() at time zone 'Asia/Kolkata')::date - interval '6 months')::date
    when p.data_window = '12m' then ((now() at time zone 'Asia/Kolkata')::date - interval '12 months')::date
    when p.data_window = 'custom' then p.data_from
    else null end
  from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.in_window(d date)
returns boolean language sql stable security definer set search_path = public as $$
  select d is null or public.my_data_start() is null or d >= public.my_data_start();
$$;
grant execute on function public.my_data_start() to authenticated;

-- ───────────────────────── Re-create read policies with the window ─────────────────────────
drop policy if exists shipments_select on public.shipments;
create policy shipments_select on public.shipments for select
  using (public.is_active_user() and public.can_see_location(location_id) and public.in_window(booking_date));
-- parcels, shipment_events, bag-linked payments already follow shipments visibility.

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select
  using (public.is_active_user() and public.in_window(paid_on)
         and (shipment_id is null or exists (select 1 from public.shipments s where s.id = shipment_id)));

drop policy if exists bags_select on public.bags;
create policy bags_select on public.bags for select
  using (public.is_active_user() and public.can_see_location(location_id) and public.in_window(created_at::date));

drop policy if exists attendance_select on public.attendance;
create policy attendance_select on public.attendance for select
  using ((user_id = auth.uid() or public.has_job('admin') or public.has_job('hr')) and public.in_window(at::date));

drop policy if exists activity_select on public.activity_log;
create policy activity_select on public.activity_log for select
  using ((public.has_job('admin') or public.has_job('audit') or user_id = auth.uid()) and public.in_window(at::date));

drop policy if exists notes_select on public.payment_notes;
create policy notes_select on public.payment_notes for select
  using ((requested_by = auth.uid() or public.has_job('approver') or public.has_job('accounts') or public.has_job('cashflow'))
         and public.in_window(created_at::date));

-- ───────────────────────── Cash flow permission ─────────────────────────
drop policy if exists cash_select on public.cash_entries;
create policy cash_select on public.cash_entries for select
  using ((public.has_job('accounts') or public.has_job('reports') or public.has_job('cashflow'))
         and public.can_see_location(location_id) and public.in_window(entry_date));
drop policy if exists cash_insert on public.cash_entries;
create policy cash_insert on public.cash_entries for insert
  with check ((public.has_job('accounts') or public.has_job('cashflow')) and source = 'manual');
drop policy if exists cash_update on public.cash_entries;
create policy cash_update on public.cash_entries for update
  using ((public.has_job('accounts') or public.has_job('cashflow')) and source = 'manual')
  with check ((public.has_job('accounts') or public.has_job('cashflow')) and source = 'manual');
drop policy if exists cash_delete on public.cash_entries;
create policy cash_delete on public.cash_entries for delete
  using ((public.has_job('accounts') or public.has_job('cashflow')) and source = 'manual');

-- ───────────────────────── Dockets permission ─────────────────────────
drop policy if exists dockets_select on public.dockets;
create policy dockets_select on public.dockets for select
  using (public.has_job('dockets') and public.can_see_location(location_id) and public.in_window(docket_date));
drop policy if exists dockets_write on public.dockets;
create policy dockets_write on public.dockets for all
  using (public.has_job('dockets') and public.can_see_location(location_id))
  with check (public.has_job('dockets') and public.can_see_location(location_id));

create or replace function public.assign_bag_docket(p_bag uuid, p_docket uuid)
returns json language plpgsql security definer set search_path = public as $$
declare b public.bags; d public.dockets; prev text;
begin
  if not public.has_job('dockets') then raise exception 'You need the Dockets permission'; end if;
  select * into b from public.bags where id = p_bag;
  if b.id is null or not public.can_see_location(b.location_id) then raise exception 'Bag not found'; end if;
  if p_docket is not null then
    select * into d from public.dockets where id = p_docket;
    if d.id is null then raise exception 'Docket not found'; end if;
    if d.status in ('Paid','Cancelled') then raise exception 'Docket % is %; bags can''t be added', d.docket_no, d.status; end if;
  end if;
  select docket_no into prev from public.dockets where id = b.docket_id;
  update public.bags set docket_id = p_docket where id = p_bag;
  return json_build_object('bag_code', b.bag_code, 'from', prev, 'to', d.docket_no);
end $$;

-- Paying a docket moves money, so it needs Accounts or Cash Flow (plus access to dockets).
create or replace function public.pay_docket(p_docket uuid, p_method text default 'Bank Transfer', p_reference text default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.dockets;
begin
  if not (public.has_job('dockets') and (public.has_job('accounts') or public.has_job('cashflow'))) then
    raise exception 'Marking a docket paid needs the Dockets permission plus Accounts or Cash Flow';
  end if;
  select * into d from public.dockets where id = p_docket for update;
  if d.id is null then raise exception 'Docket not found'; end if;
  if d.status = 'Paid' then raise exception 'Docket % is already paid', d.docket_no; end if;
  if d.amount_payable <= 0 then raise exception 'Enter the amount payable first'; end if;
  update public.dockets set status = 'Paid', paid_at = now(), paid_method = p_method, paid_reference = p_reference where id = p_docket;
  insert into public.cash_entries (direction, amount, category, method, reference, party, description, source, source_id, location_id, created_by)
  values ('out', d.amount_payable, 'Air cargo / carrier', p_method, coalesce(p_reference, d.carrier_invoice_no), d.carrier,
          'Docket ' || d.docket_no || coalesce(' · invoice ' || d.carrier_invoice_no, ''), 'docket', d.id, d.location_id, auth.uid())
  on conflict do nothing;
end $$;