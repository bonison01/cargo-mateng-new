-- /home/claude/cargoflow/supabase/005_rates_bagmoves_activity.sql
-- Run AFTER 001–004. Safe to re-run.
-- Adds: PIN-code zones + rate cards + extra charge rules, bag movement statuses by warehouse
-- (synced to every booking in the bag), and an activity log.

-- ───────────────────────── Zones & rates ─────────────────────────
create table if not exists public.zones (
  id           uuid primary key default gen_random_uuid(),
  code         text unique not null,
  name         text not null,
  pin_prefixes text[] not null default '{}',   -- e.g. {11} for Delhi, {795} for Manipur, {110074} for one PIN
  states       text[] not null default '{}',   -- fallback when no prefix matches
  is_oda       boolean not null default false, -- out-of-delivery-area / extra-mile zone
  sort_order   int not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.rate_cards (
  id              uuid primary key default gen_random_uuid(),
  name            text,
  origin_zone_id  uuid references public.zones(id) on delete cascade,  -- null = any origin
  dest_zone_id    uuid references public.zones(id) on delete cascade,  -- null = any destination
  transport_mode  text,                                                -- null = any
  service_type    text,                                                -- null = any
  rate_per_kg     numeric(10,2) not null default 0,
  min_weight      numeric(10,3) not null default 0,   -- bill at least this many kg
  min_freight     numeric(12,2) not null default 0,   -- freight never below this
  docket_charge   numeric(12,2),                      -- null = business default
  fuel_pct        numeric(5,2),                       -- null = business default
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

-- Extra charges that apply automatically. New kinds of charges can be added here later without code changes.
create table if not exists public.charge_rules (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  target          text not null check (target in ('pickup_charge','handling_charge','extra_mile_charge','cod_charge','insurance_charge','other_charges','docket_charge')),
  calc            text not null check (calc in ('fixed','per_kg','per_box','pct_freight','pct_declared','pct_cod')),
  amount          numeric(12,2) not null default 0,
  min_amount      numeric(12,2) not null default 0,
  applies_when    text not null default 'always' check (applies_when in ('always','pickup','delivery','cod','fragile','dest_oda','origin_oda')),
  origin_zone_id  uuid references public.zones(id) on delete cascade,
  dest_zone_id    uuid references public.zones(id) on delete cascade,
  transport_mode  text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

alter table public.zones        enable row level security;
alter table public.rate_cards   enable row level security;
alter table public.charge_rules enable row level security;
do $$ declare t text; begin
  foreach t in array array['zones','rate_cards','charge_rules'] loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select using (auth.uid() is not null)', t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for all using (public.has_job(''admin'')) with check (public.has_job(''admin''))', t, t);
  end loop;
end $$;

-- ───────────────────────── Bag movements by warehouse ─────────────────────────
alter table public.bags drop constraint if exists bags_status_check;
alter table public.bags add constraint bags_status_check check (status in
  ('Open','Sealed','Dispatched','In Transit','Arrived at Warehouse','Out for Delivery','Received','Closed'));
alter table public.bags
  add column if not exists current_location_id uuid references public.locations(id) on delete set null,
  add column if not exists current_location    text;

create table if not exists public.bag_events (
  id           bigserial primary key,
  bag_id       uuid not null references public.bags(id) on delete cascade,
  status       text not null,
  location_id  uuid references public.locations(id) on delete set null,
  location     text,
  remarks      text,
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now()
);
create index if not exists bag_events_bag_idx on public.bag_events (bag_id, created_at desc);
alter table public.bag_events enable row level security;
drop policy if exists bag_events_select on public.bag_events;
create policy bag_events_select on public.bag_events for select using (exists (select 1 from public.bags b where b.id = bag_id));

-- Status changes now go through update_bag_status(), which writes the tracking event on every booking.
drop trigger if exists bags_au_status on public.bags;

create or replace function public.update_bag_status(p_bag uuid, p_status text, p_location_id uuid default null,
                                                    p_location text default null, p_remarks text default null)
returns json language plpgsql security definer set search_path = public as $$
declare b public.bags; loc text; ship_status text; n int := 0;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed'; end if;
  select * into b from public.bags where id = p_bag;
  if b.id is null or not public.can_see_location(b.location_id) then raise exception 'Bag not found'; end if;
  if p_status = 'Sealed' and not exists (select 1 from public.shipments where bag_id = p_bag) then
    raise exception 'Add at least one booking before sealing';
  end if;
  loc := coalesce(nullif(p_location, ''), (select name || coalesce(' (' || city || ')', '') from public.locations where id = p_location_id));

  update public.bags set status = p_status, current_location_id = p_location_id, current_location = loc where id = p_bag;
  insert into public.bag_events (bag_id, status, location_id, location, remarks) values (p_bag, p_status, p_location_id, loc, p_remarks);

  ship_status := case p_status
    when 'Dispatched' then 'In Transit' when 'In Transit' then 'In Transit'
    when 'Arrived at Warehouse' then 'In Transit' when 'Received' then 'In Transit'
    when 'Out for Delivery' then 'Out for Delivery'
    else null end;  -- Sealed/Open/Closed: logged on each booking, status unchanged

  if p_status not in ('Open','Closed') then
    insert into public.shipment_events (shipment_id, status, location, remarks)
    select s.id, coalesce(ship_status, s.status), loc,
           'Bag ' || b.bag_code || ': ' || p_status || coalesce(' — ' || nullif(p_remarks, ''), '')
      from public.shipments s
     where s.bag_id = p_bag and s.status not in ('Delivered','Cancelled','RTO');
    get diagnostics n = row_count;
  end if;
  return json_build_object('bag_code', b.bag_code, 'status', p_status, 'bookings_updated', n);
end $$;
grant execute on function public.update_bag_status(uuid, text, uuid, text, text) to authenticated;

-- bag_summary must be recreated to pick up the new columns
drop view if exists public.bag_summary;
create view public.bag_summary with (security_invoker = true) as
select b.*,
       count(s.id)                         as bookings,
       coalesce(sum(s.pieces), 0)          as pieces,
       coalesce(sum(s.actual_weight), 0)   as contents_weight
from public.bags b
left join public.shipments s on s.bag_id = b.id
group by b.id;

-- ───────────────────────── Activity log ─────────────────────────
create table if not exists public.activity_log (
  id           bigserial primary key,
  at           timestamptz not null default now(),
  user_id      uuid references public.profiles(id) on delete set null,
  user_name    text,
  action       text not null,          -- created | updated | deleted | login | logout | printed | …
  entity       text not null,          -- shipment, bag, customer, payment, user, …
  entity_id    text,
  entity_label text,                   -- AWB, bag code, customer code…
  summary      text,
  changes      jsonb,                  -- {"field": {"from": x, "to": y}}
  location_id  uuid
);
create index if not exists activity_at_idx on public.activity_log (at desc);
create index if not exists activity_user_idx on public.activity_log (user_id, at desc);
create index if not exists activity_entity_idx on public.activity_log (entity, entity_id);

alter table public.activity_log enable row level security;
drop policy if exists activity_select on public.activity_log;
create policy activity_select on public.activity_log for select
  using (public.has_job('admin') or public.has_job('audit') or user_id = auth.uid());
-- no insert/update/delete policies: rows are written only by triggers and log_activity(), and can't be edited.

create or replace function public.current_user_name()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(full_name, email) from public.profiles where id = auth.uid();
$$;

create or replace function public.log_activity(p_action text, p_entity text, p_entity_id text default null,
                                               p_label text default null, p_summary text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.activity_log (user_id, user_name, action, entity, entity_id, entity_label, summary)
  values (auth.uid(), public.current_user_name(), p_action, p_entity, p_entity_id, p_label, p_summary);
end $$;
grant execute on function public.log_activity(text, text, text, text, text) to authenticated;

-- Generic row trigger. Cascaded changes made by other triggers are skipped to keep the log readable.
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
      if k not in ('updated_at','created_at') and (o -> k) is distinct from (n -> k) then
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

do $$ declare d record; begin
  for d in select * from (values
      ('shipments','shipment','awb_number'), ('payments','payment','id'), ('customers','customer','customer_code'),
      ('bags','bag','bag_code'), ('profiles','user','email'), ('locations','location','name'),
      ('company_settings','settings','company_name'), ('shipment_events','shipment_event','status'),
      ('attendance','attendance','kind'), ('zones','zone','name'), ('rate_cards','rate_card','name'),
      ('charge_rules','charge_rule','name')) as v(tbl, ent, lbl)
  loop
    execute format('drop trigger if exists audit_%s on public.%I', d.tbl, d.tbl);
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function public.audit_row(%L, %L)',
                   d.tbl, d.tbl, d.ent, d.lbl);
  end loop;
end $$;