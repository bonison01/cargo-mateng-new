-- /home/claude/cargoflow/supabase/007_cashflow_notes_dockets.sql
-- Run AFTER 001–006. Safe to re-run.
-- Adds: cash flow (auto from booking payments + manual), payment notes (fund requests →
-- verified → cash flow), dockets (carrier docket holding many bags, amount payable), and lets
-- Operations record payments collected on delivery.

-- ───────────────────────── Cash flow ─────────────────────────
create table if not exists public.cash_entries (
  id           uuid primary key default gen_random_uuid(),
  entry_date   date not null default (now() at time zone 'Asia/Kolkata')::date,
  direction    text not null check (direction in ('in','out')),
  amount       numeric(12,2) not null check (amount > 0),
  category     text not null,
  method       text not null default 'Cash',
  reference    text,
  party        text,
  description  text,
  source       text not null default 'manual' check (source in ('manual','booking_payment','payment_note','docket')),
  source_id    uuid,
  shipment_id  uuid references public.shipments(id) on delete set null,
  location_id  uuid references public.locations(id) on delete set null,
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now()
);
create index if not exists cash_date_idx on public.cash_entries (entry_date desc);
create unique index if not exists cash_source_uq on public.cash_entries (source, source_id) where source_id is not null;

alter table public.cash_entries enable row level security;
drop policy if exists cash_select on public.cash_entries;
create policy cash_select on public.cash_entries for select
  using ((public.has_job('accounts') or public.has_job('reports')) and public.can_see_location(location_id));
drop policy if exists cash_insert on public.cash_entries;
create policy cash_insert on public.cash_entries for insert with check (public.has_job('accounts') and source = 'manual');
drop policy if exists cash_update on public.cash_entries;
create policy cash_update on public.cash_entries for update
  using (public.has_job('accounts') and source = 'manual') with check (public.has_job('accounts') and source = 'manual');
drop policy if exists cash_delete on public.cash_entries;
create policy cash_delete on public.cash_entries for delete using (public.has_job('accounts') and source = 'manual');

-- Every booking payment becomes a cash-in entry automatically (and disappears if the payment is deleted).
create or replace function public.payments_to_cash()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if tg_op = 'DELETE' then
    delete from public.cash_entries where source = 'booking_payment' and source_id = old.id;
    return old;
  end if;
  select awb_number, invoice_number, location_id, coalesce(billing_company, billing_name) as party
    into s from public.shipments where id = new.shipment_id;
  insert into public.cash_entries (entry_date, direction, amount, category, method, reference, party, description,
                                   source, source_id, shipment_id, location_id, created_by)
  values (new.paid_on, 'in', new.amount, 'Booking payment', new.method, new.reference,
          coalesce(s.party, (select coalesce(company, name) from public.customers where id = new.customer_id)),
          coalesce('AWB ' || s.awb_number || ' · ' || s.invoice_number, 'On-account payment') || coalesce(' — ' || new.notes, ''),
          'booking_payment', new.id, new.shipment_id, s.location_id, new.created_by)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists payments_cash_ai on public.payments;
create trigger payments_cash_ai after insert on public.payments for each row execute function public.payments_to_cash();
drop trigger if exists payments_cash_ad on public.payments;
create trigger payments_cash_ad after delete on public.payments for each row execute function public.payments_to_cash();

-- Backfill payments recorded before this migration.
insert into public.cash_entries (entry_date, direction, amount, category, method, reference, party, description, source, source_id, shipment_id, location_id, created_by)
select p.paid_on, 'in', p.amount, 'Booking payment', p.method, p.reference, coalesce(s.billing_company, s.billing_name),
       coalesce('AWB ' || s.awb_number || ' · ' || s.invoice_number, 'On-account payment'), 'booking_payment', p.id, p.shipment_id, s.location_id, p.created_by
  from public.payments p left join public.shipments s on s.id = p.shipment_id
on conflict do nothing;

-- Delivery staff (Operations) can record payment collected on delivery.
drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert
  with check (public.has_job('accounts') or public.has_job('booking') or public.has_job('operations'));

-- ───────────────────────── Payment notes (fund requests) ─────────────────────────
create sequence if not exists public.payment_note_seq start 1;
create table if not exists public.payment_notes (
  id            uuid primary key default gen_random_uuid(),
  note_no       text unique,
  kind          text not null default 'expense' check (kind in ('expense','reimbursement','advance')),
  title         text not null,
  category      text not null default 'Other',
  amount        numeric(12,2) not null check (amount > 0),
  needed_by     date,
  pay_to        text,
  description   text,
  bill_path     text,
  status        text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  requested_by  uuid not null default auth.uid() references public.profiles(id),
  requester_name text,
  location_id   uuid references public.locations(id) on delete set null,
  reviewed_by   uuid references public.profiles(id),
  reviewer_name text,
  reviewed_at   timestamptz,
  review_note   text,
  paid_method   text,
  paid_reference text,
  created_at    timestamptz not null default now()
);
create index if not exists notes_status_idx on public.payment_notes (status, created_at desc);

create or replace function public.payment_notes_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.note_no := 'PN-' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYMM') || '-' || lpad(nextval('public.payment_note_seq')::text, 4, '0');
  new.requested_by := auth.uid();
  new.requester_name := public.current_user_name();
  new.status := 'pending';
  if new.location_id is null then select location_ids[1] into new.location_id from public.profiles where id = auth.uid(); end if;
  return new;
end $$;
drop trigger if exists payment_notes_bi on public.payment_notes;
create trigger payment_notes_bi before insert on public.payment_notes for each row execute function public.payment_notes_before_insert();

alter table public.payment_notes enable row level security;
drop policy if exists notes_select on public.payment_notes;
create policy notes_select on public.payment_notes for select
  using (requested_by = auth.uid() or public.has_job('approver') or public.has_job('accounts'));
drop policy if exists notes_insert on public.payment_notes;
create policy notes_insert on public.payment_notes for insert
  with check (exists (select 1 from public.profiles where id = auth.uid() and status = 'active'));
-- requester may edit/cancel only while pending; reviews go through review_payment_note()
drop policy if exists notes_update on public.payment_notes;
create policy notes_update on public.payment_notes for update
  using (requested_by = auth.uid() and status = 'pending')
  with check (requested_by = auth.uid() and status in ('pending','cancelled'));

create or replace function public.review_payment_note(p_id uuid, p_approve boolean, p_note text default null,
                                                      p_method text default 'Cash', p_reference text default null)
returns json language plpgsql security definer set search_path = public as $$
declare n public.payment_notes;
begin
  if not (public.has_job('approver') or public.has_job('accounts')) then raise exception 'Only approvers can verify payment notes'; end if;
  select * into n from public.payment_notes where id = p_id for update;
  if n.id is null then raise exception 'Payment note not found'; end if;
  if n.status <> 'pending' then raise exception 'Payment note % is already %', n.note_no, n.status; end if;
  if n.requested_by = auth.uid() and not public.has_job('admin') then raise exception 'You cannot verify your own request'; end if;

  update public.payment_notes
     set status = case when p_approve then 'approved' else 'rejected' end,
         reviewed_by = auth.uid(), reviewer_name = public.current_user_name(), reviewed_at = now(),
         review_note = p_note, paid_method = case when p_approve then p_method end, paid_reference = case when p_approve then p_reference end
   where id = p_id;

  if p_approve then
    insert into public.cash_entries (direction, amount, category, method, reference, party, description, source, source_id, location_id, created_by)
    values ('out', n.amount, n.category, coalesce(p_method, 'Cash'), p_reference, coalesce(n.pay_to, n.requester_name),
            n.note_no || ' · ' || initcap(n.kind) || ': ' || n.title, 'payment_note', n.id, n.location_id, auth.uid())
    on conflict do nothing;
  end if;
  return json_build_object('note_no', n.note_no, 'status', case when p_approve then 'approved' else 'rejected' end);
end $$;
grant execute on function public.review_payment_note(uuid, boolean, text, text, text) to authenticated;

insert into storage.buckets (id, name, public) values ('payment-notes', 'payment-notes', false) on conflict (id) do nothing;
drop policy if exists pn_bills_insert on storage.objects;
create policy pn_bills_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-notes' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists pn_bills_read on storage.objects;
create policy pn_bills_read on storage.objects for select to authenticated
  using (bucket_id = 'payment-notes' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_job('approver') or public.has_job('accounts')));

-- ───────────────────────── Dockets (carrier docket → many bags) ─────────────────────────
create table if not exists public.dockets (
  id                 uuid primary key default gen_random_uuid(),
  docket_no          text not null unique,          -- the air-cargo / carrier docket number
  carrier            text not null,                 -- airline / cargo agent
  carrier_invoice_no text,
  docket_date        date not null default (now() at time zone 'Asia/Kolkata')::date,
  origin             text,
  destination        text,
  flight_no          text,
  charged_weight     numeric(10,3),
  amount_payable     numeric(12,2) not null default 0,  -- what we owe the carrier for this docket
  status             text not null default 'Open' check (status in ('Open','Billed','Paid','Cancelled')),
  paid_at            timestamptz,
  paid_method        text,
  paid_reference     text,
  notes              text,
  location_id        uuid references public.locations(id) on delete set null,
  created_by         uuid default auth.uid() references public.profiles(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
drop trigger if exists dockets_bu on public.dockets;
create trigger dockets_bu before update on public.dockets for each row execute function public.touch_updated_at();

create or replace function public.dockets_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is null then select location_ids[1] into new.location_id from public.profiles where id = auth.uid(); end if;
  return new;
end $$;
drop trigger if exists dockets_bi on public.dockets;
create trigger dockets_bi before insert on public.dockets for each row execute function public.dockets_before_insert();

alter table public.bags add column if not exists docket_id uuid references public.dockets(id) on delete set null;
create index if not exists bags_docket_idx on public.bags (docket_id);

alter table public.dockets enable row level security;
drop policy if exists dockets_select on public.dockets;
create policy dockets_select on public.dockets for select using (public.is_active_user() and public.can_see_location(location_id));
drop policy if exists dockets_write on public.dockets;
create policy dockets_write on public.dockets for all
  using ((public.has_job('operations') or public.has_job('booking') or public.has_job('accounts')) and public.can_see_location(location_id))
  with check ((public.has_job('operations') or public.has_job('booking') or public.has_job('accounts')) and public.can_see_location(location_id));

-- Put a bag under a docket (or move it from another docket). p_docket null = remove from docket.
create or replace function public.assign_bag_docket(p_bag uuid, p_docket uuid)
returns json language plpgsql security definer set search_path = public as $$
declare b public.bags; d public.dockets; prev text;
begin
  if not (public.has_job('operations') or public.has_job('booking') or public.has_job('accounts')) then raise exception 'Not allowed'; end if;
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
grant execute on function public.assign_bag_docket(uuid, uuid) to authenticated;

-- Pay a docket: marks it Paid and writes the cash-out entry.
create or replace function public.pay_docket(p_docket uuid, p_method text default 'Bank Transfer', p_reference text default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.dockets;
begin
  if not public.has_job('accounts') then raise exception 'Only Accounts can mark a docket paid'; end if;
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
grant execute on function public.pay_docket(uuid, text, text) to authenticated;

create or replace view public.docket_summary with (security_invoker = true) as
select d.*,
       count(b.id) as bag_count,
       coalesce(sum(b.weight_kg), 0) as bags_weight,
       coalesce(sum(x.bookings), 0) as booking_count
from public.dockets d
left join public.bags b on b.docket_id = d.id
left join lateral (select count(*) bookings from public.shipments s where s.bag_id = b.id) x on true
group by d.id;

drop view if exists public.bag_summary;
create view public.bag_summary with (security_invoker = true) as
select b.*,
       count(s.id)                         as bookings,
       coalesce(sum(s.pieces), 0)          as pieces,
       coalesce(sum(s.actual_weight), 0)   as contents_weight,
       (select docket_no from public.dockets d where d.id = b.docket_id) as docket_no
from public.bags b
left join public.shipments s on s.bag_id = b.id
group by b.id;

-- ───────────────────────── Activity log for the new tables ─────────────────────────
do $$ declare d record; begin
  for d in select * from (values ('cash_entries','cash_entry','category'), ('payment_notes','payment_note','note_no'), ('dockets','docket','docket_no')) as v(tbl, ent, lbl)
  loop
    execute format('drop trigger if exists audit_%s on public.%I', d.tbl, d.tbl);
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function public.audit_row(%L, %L)', d.tbl, d.tbl, d.ent, d.lbl);
  end loop;
end $$;