-- /home/claude/cargoflow/supabase/011_shipments_rules_payments.sql
-- Run AFTER 001–010. Safe to re-run.
-- 1) Status rule: a booking's own status changes only after its bag is Received at the
--    destination warehouse (or Closed). Before it is bagged, only Picked Up / On Hold / Cancelled.
-- 2) Payment status on every booking: paid_amount + balance_due kept in sync with payments,
--    so the shipments table can filter Paid / Partly paid / Due.
-- 3) A finalized invoice always clears "needs details".

-- ───────── 1) Status rule ─────────
create or replace function public.guard_bagged_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  -- Bag moves (update_bag_status) and the automatic "Booked" event on creation pass.
  if coalesce(current_setting('cargoflow.via_bag', true), '') = '1' then return new; end if;
  if pg_trigger_depth() > 1 then return new; end if;

  select s.bag_id, bg.bag_code, bg.status into b
    from public.shipments s left join public.bags bg on bg.id = s.bag_id
   where s.id = new.shipment_id;

  if b.bag_id is null then
    if new.status in ('Picked Up', 'On Hold', 'Cancelled') then return new; end if;
    raise exception 'Add this booking to a bag first. Before bagging it can only be marked Picked Up, On Hold or Cancelled.';
  end if;
  if b.status not in ('Received', 'Closed') then
    raise exception 'This booking is in bag % (status: %). Its status moves with the bag until the bag is Received at the destination warehouse.', b.bag_code, b.status;
  end if;
  return new;
end $$;

drop trigger if exists events_bi_bag_guard on public.shipment_events;
create trigger events_bi_bag_guard before insert on public.shipment_events
  for each row execute function public.guard_bagged_status();

-- ───────── 2) Payment status ─────────
alter table public.shipments add column if not exists paid_amount numeric(12,2) not null default 0;
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'shipments' and column_name = 'balance_due') then
    alter table public.shipments add column balance_due numeric(12,2) generated always as (total_amount - paid_amount) stored;
  end if;
end $$;
create index if not exists shipments_balance_due_idx on public.shipments (balance_due);

create or replace function public.sync_paid_amount()
returns trigger language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  ids := array_remove(array[
    case when tg_op <> 'INSERT' then old.shipment_id end,
    case when tg_op <> 'DELETE' then new.shipment_id end], null);
  update public.shipments s
     set paid_amount = coalesce((select sum(amount) from public.payments p where p.shipment_id = s.id), 0)
   where s.id = any(ids);
  return null;
end $$;
drop trigger if exists payments_sync_paid on public.payments;
create trigger payments_sync_paid after insert or update or delete on public.payments
  for each row execute function public.sync_paid_amount();

-- Accounts may correct a payment (amount, method, date, reference).
drop policy if exists payments_update on public.payments;
create policy payments_update on public.payments for update
  using (public.has_job('accounts')) with check (public.has_job('accounts'));

-- Keep the cash-flow entry in step when a payment is corrected.
create or replace function public.payments_cash_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.cash_entries
     set amount = new.amount, method = new.method, reference = new.reference, entry_date = new.paid_on
   where source = 'booking_payment' and source_id = new.id;
  return null;
end $$;
drop trigger if exists payments_cash_au on public.payments;
create trigger payments_cash_au after update on public.payments
  for each row execute function public.payments_cash_update();

-- The activity log already records each payment; don't log the derived columns as booking edits.
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  ent text := tg_argv[0];
  label_col text := tg_argv[1];
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  diff jsonb := '{}'::jsonb;
  k text;
  act text := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  lbl text;
  summ text;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if k not in ('updated_at','created_at','paid_amount','balance_due') and (o -> k) is distinct from (n -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return null; end if;
  end if;
  lbl := r ->> label_col;
  summ := case
    when ent = 'shipment_event' then 'Status → ' || (r ->> 'status') || coalesce(' at ' || nullif(r ->> 'location', ''), '')
    when ent = 'payment' then 'Payment ₹' || (r ->> 'amount') || ' via ' || (r ->> 'method')
    when ent = 'attendance' then 'Check-' || (r ->> 'kind')
    when tg_op = 'UPDATE' then 'Changed ' || (select string_agg(x, ', ') from jsonb_object_keys(diff) x)
    else initcap(act) || ' ' || replace(ent, '_', ' ') end;
  if ent = 'shipment_event' or ent = 'payment' then
    select awb_number into lbl from public.shipments where id = (r ->> 'shipment_id')::uuid;
  end if;
  insert into public.activity_log (user_id, user_name, action, entity, entity_id, entity_label, summary, changes, location_id)
  values (auth.uid(), coalesce(public.current_user_name(), 'system'), act, ent, coalesce(r ->> 'shipment_id', r ->> 'id'),
          lbl, summ, case when tg_op = 'UPDATE' then diff when tg_op = 'DELETE' then o end,
          nullif(r ->> 'location_id', '')::uuid);
  return null;
end $$;

-- Backfill what has already been paid.
update public.shipments s
   set paid_amount = p.paid
  from (select shipment_id, sum(amount) paid from public.payments where shipment_id is not null group by shipment_id) p
 where p.shipment_id = s.id and s.paid_amount is distinct from p.paid;

-- ───────── 3) Final invoice clears "needs details" ─────────
create or replace function public.clear_review_when_final()
returns trigger language plpgsql as $$
begin
  if new.invoice_finalized then new.needs_review := false; end if;
  return new;
end $$;
drop trigger if exists shipments_clear_review on public.shipments;
create trigger shipments_clear_review before insert or update on public.shipments
  for each row execute function public.clear_review_when_final();

update public.shipments set needs_review = false where invoice_finalized and needs_review;