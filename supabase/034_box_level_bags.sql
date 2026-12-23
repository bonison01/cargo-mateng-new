-- /home/claude/cargoflow/supabase/034_box_level_bags.sql
-- Boxes of one booking can now go into different bags (box 1 in bag A, box 2 in bag B).
-- Run after 033 in the CARGO project's SQL editor. Safe to re-run.
--
-- How it works
--  • Each box (parcels row) has its own bag_id. That's the real "where is this box".
--  • shipments.bag_id stays, as the booking's LEAD bag: the bag of its slowest box.
--      - every box in a bag → lead = the bag that is furthest behind (Open < Sealed < Dispatched …)
--      - some boxes not in any bag yet → lead = null (the booking stays in "To bag")
--    Because everything else (status guard, bag status → booking status, tab counts) already reads
--    shipments.bag_id, the booking's status now follows its slowest box with no other changes.
--  • Old code that sets shipments.bag_id directly still works: the boxes follow it.

-- ───────── 1. Column ─────────
alter table public.parcels add column if not exists bag_id uuid references public.bags(id) on delete set null;
create index if not exists parcels_bag_idx on public.parcels (bag_id) where bag_id is not null;

-- ───────── 2. Helpers ─────────
-- How far along a bag is. Lower = further behind.
create or replace function public.bag_rank(p_status text)
returns int language sql immutable as $$
  select case p_status
    when 'Open' then 0 when 'Sealed' then 1 when 'Dispatched' then 2
    when 'In Transit' then 3 when 'Offloaded / Backlog' then 3
    when 'Arrived at Warehouse' then 5 when 'Received' then 5
    when 'Closed' then 6 else 2 end
$$;

-- Bookings saved without box rows get one row per box (1..pieces).
create or replace function public.ensure_parcels(p_shipment uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.parcels where shipment_id = p_shipment) then return; end if;
  insert into public.parcels (shipment_id, piece_no)
  select s.id, g from public.shipments s, generate_series(1, greatest(coalesce(s.pieces, 1), 1)) g
   where s.id = p_shipment
  on conflict (shipment_id, piece_no) do nothing;
end $$;

-- Work out the booking's lead bag from its boxes and save it.
create or replace function public.sync_lead_bag(p_shipment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare cur uuid; lead uuid; n_all int; n_bagged int; prev text;
begin
  select bag_id into cur from public.shipments where id = p_shipment;
  if not found then return; end if;
  select count(*), count(bag_id) into n_all, n_bagged from public.parcels where shipment_id = p_shipment;
  if n_all = 0 then return; end if;              -- no box rows: leave the old whole-booking value alone
  if n_bagged < n_all then
    lead := null;                                 -- some boxes still need a bag
  else
    select p.bag_id into lead
      from public.parcels p join public.bags b on b.id = p.bag_id
     where p.shipment_id = p_shipment
     order by public.bag_rank(b.status), coalesce(p.bag_id = cur, false) desc, b.bag_code
     limit 1;
  end if;
  if lead is distinct from cur then
    prev := coalesce(current_setting('cargoflow.lead_sync', true), '');
    perform set_config('cargoflow.lead_sync', '1', true);
    update public.shipments set bag_id = lead where id = p_shipment;
    perform set_config('cargoflow.lead_sync', prev, true);
  end if;
end $$;

-- ───────── 3. Backfill: boxes of bagged bookings go into that bag ─────────
do $$ declare r record; begin
  for r in select s.id from public.shipments s
            where s.bag_id is not null and not exists (select 1 from public.parcels p where p.shipment_id = s.id)
  loop perform public.ensure_parcels(r.id); end loop;
end $$;
update public.parcels p set bag_id = s.bag_id
  from public.shipments s
 where s.id = p.shipment_id and s.bag_id is not null and p.bag_id is null;

-- ───────── 4. Triggers that keep boxes and the lead bag in step ─────────
-- A box added to a booking that is wholly in one bag goes into that bag too (same as before).
create or replace function public.parcels_inherit_bag()
returns trigger language plpgsql security definer set search_path = public as $$
declare sb uuid;
begin
  if new.bag_id is not null then return new; end if;
  select bag_id into sb from public.shipments where id = new.shipment_id;
  if sb is not null and not exists (select 1 from public.parcels where shipment_id = new.shipment_id and bag_id is distinct from sb) then
    new.bag_id := sb;
  end if;
  return new;
end $$;
drop trigger if exists parcels_bi_bag on public.parcels;
create trigger parcels_bi_bag before insert on public.parcels
  for each row execute function public.parcels_inherit_bag();

create or replace function public.parcels_sync_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform public.sync_lead_bag(old.shipment_id); return old; end if;
  if tg_op = 'UPDATE' and new.bag_id is not distinct from old.bag_id then return new; end if;
  perform public.sync_lead_bag(new.shipment_id);
  return new;
end $$;
drop trigger if exists parcels_aiud_lead on public.parcels;
create trigger parcels_aiud_lead after insert or delete or update of bag_id on public.parcels
  for each row execute function public.parcels_sync_lead();

-- Old code setting shipments.bag_id directly: the boxes that were in the old bag (or in no bag) follow.
create or replace function public.shipments_bag_to_boxes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('cargoflow.lead_sync', true), '') = '1' then return new; end if;
  if new.bag_id is not distinct from old.bag_id then return new; end if;
  if new.bag_id is not null then perform public.ensure_parcels(new.id); end if;
  update public.parcels set bag_id = new.bag_id
   where shipment_id = new.id
     and (bag_id is not distinct from old.bag_id or (old.bag_id is not null and new.bag_id is not null and bag_id is null));
  return new;
end $$;
drop trigger if exists shipments_au_bag_boxes on public.shipments;
create trigger shipments_au_bag_boxes after update of bag_id on public.shipments
  for each row execute function public.shipments_bag_to_boxes();

-- A bag moving on can change which bag is "slowest". Named so it runs before other bag triggers,
-- i.e. before update_bag_status() writes booking events for the bag's lead bookings.
create or replace function public.bags_sync_lead()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status is not distinct from old.status then return new; end if;
  for r in select distinct shipment_id from public.parcels where bag_id = new.id loop
    perform public.sync_lead_bag(r.shipment_id);
  end loop;
  return new;
end $$;
drop trigger if exists bags_au_a_lead_bag on public.bags;
create trigger bags_au_a_lead_bag after update of status on public.bags
  for each row execute function public.bags_sync_lead();

-- ───────── 5. Adding / removing boxes ─────────
-- Add some or all boxes of one booking to a bag. p_pieces = box numbers (null = all boxes).
create or replace function public.add_boxes_to_bag(p_bag uuid, p_shipment uuid, p_pieces int[] default null, p_move boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare b public.bags; s public.shipments; want int[]; bad int; clash record; n int; total int;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed'; end if;
  select * into b from public.bags where id = p_bag;
  if b.id is null or not public.can_see_location(b.location_id) then raise exception 'Bag not found'; end if;
  if b.status <> 'Open' then raise exception 'Bag % is % — reopen it to add bookings', b.bag_code, b.status; end if;
  select * into s from public.shipments where id = p_shipment;
  if s.id is null or not public.can_see_location(s.location_id) then raise exception 'Booking not found'; end if;
  if s.status in ('Delivered','Cancelled') then raise exception 'AWB % is %', s.awb_number, s.status; end if;

  perform public.ensure_parcels(s.id);
  select count(*) into total from public.parcels where shipment_id = s.id;
  if (p_pieces is null or cardinality(p_pieces) = 0) and not p_move
     and exists (select 1 from public.parcels where shipment_id = s.id and bag_id is null) then
    -- whole booking, no "move": just the boxes that aren't in a bag yet (the rest stay where they are)
    select array_agg(piece_no order by piece_no) into want from public.parcels where shipment_id = s.id and bag_id is null;
  elsif p_pieces is null or cardinality(p_pieces) = 0 then
    select array_agg(piece_no order by piece_no) into want from public.parcels where shipment_id = s.id;
  else
    want := p_pieces;
    select x into bad from unnest(p_pieces) x
     where not exists (select 1 from public.parcels where shipment_id = s.id and piece_no = x) limit 1;
    if bad is not null then raise exception 'AWB % has no box %', s.awb_number, bad; end if;
  end if;

  if not exists (select 1 from public.parcels where shipment_id = s.id and piece_no = any(want) and bag_id is distinct from p_bag) then
    raise exception 'AWB % % already in this bag', s.awb_number, case when cardinality(want) = total then 'is' else '(box ' || array_to_string(want, ', ') || ') is' end;
  end if;

  select p.piece_no, bg.bag_code, bg.status into clash
    from public.parcels p join public.bags bg on bg.id = p.bag_id
   where p.shipment_id = s.id and p.piece_no = any(want) and p.bag_id <> p_bag
   order by (bg.status <> 'Open') desc limit 1;
  if clash.bag_code is not null then
    if clash.status <> 'Open' then
      raise exception 'Box % of AWB % is in bag %, which is % — reopen that bag first', clash.piece_no, s.awb_number, clash.bag_code, clash.status;
    end if;
    if not p_move then
      raise exception 'AWB % % already in bag % — tick "move" to move it', s.awb_number,
        case when total > 1 then '(box ' || clash.piece_no || ') is' else 'is' end, clash.bag_code;
    end if;
  end if;

  update public.parcels set bag_id = p_bag
   where shipment_id = s.id and piece_no = any(want) and bag_id is distinct from p_bag;
  get diagnostics n = row_count;
  return json_build_object('awb_number', s.awb_number, 'receiver', s.receiver_name, 'city', s.receiver_city,
                           'pieces', n, 'total_pieces', total,
                           'boxes', (select array_agg(piece_no order by piece_no) from public.parcels where shipment_id = s.id and bag_id = p_bag));
end $$;
grant execute on function public.add_boxes_to_bag(uuid, uuid, int[], boolean) to authenticated;

-- Scan / type an AWB. "2610000011" adds every box; a box label "2610000011-02" adds just that box.
create or replace function public.add_to_bag(p_bag uuid, p_awb text, p_move boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare s public.shipments; code text := upper(trim(p_awb)); box text;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed'; end if;
  select * into s from public.shipments where awb_number = split_part(code, '-', 1);
  if s.id is null or not public.can_see_location(s.location_id) then raise exception 'No booking with AWB %', p_awb; end if;
  box := split_part(code, '-', 2);
  if box ~ '^\d+$' and coalesce(s.pieces, 1) > 1 then
    return public.add_boxes_to_bag(p_bag, s.id, array[box::int], p_move);
  end if;
  return public.add_boxes_to_bag(p_bag, s.id, null, p_move);
end $$;
grant execute on function public.add_to_bag(uuid, text, boolean) to authenticated;

-- Take a booking's boxes out of one bag (p_bag), or out of every bag (p_bag null).
create or replace function public.remove_boxes_from_bag(p_shipment uuid, p_bag uuid default null, p_pieces int[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare st record; n int;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.shipments where id = p_shipment and public.can_see_location(location_id)) then
    raise exception 'Booking not found';
  end if;
  perform public.ensure_parcels(p_shipment);
  select bg.bag_code, bg.status into st
    from public.parcels p join public.bags bg on bg.id = p.bag_id
   where p.shipment_id = p_shipment and (p_bag is null or p.bag_id = p_bag)
     and (p_pieces is null or p.piece_no = any(p_pieces)) and bg.status <> 'Open'
   limit 1;
  if st.bag_code is not null then raise exception 'Bag % is % — reopen it to remove bookings', st.bag_code, st.status; end if;
  update public.parcels set bag_id = null
   where shipment_id = p_shipment and bag_id is not null
     and (p_bag is null or bag_id = p_bag) and (p_pieces is null or piece_no = any(p_pieces));
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.remove_boxes_from_bag(uuid, uuid, int[]) to authenticated;

-- Old call (Shipment form "no bag"): every box out of every bag.
create or replace function public.remove_from_bag(p_shipment uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.remove_boxes_from_bag(p_shipment, null, null);
end $$;
grant execute on function public.remove_from_bag(uuid) to authenticated;

-- ───────── 6. What's in each bag (per booking, with box numbers) ─────────
create or replace view public.bag_contents with (security_invoker = true) as
select p.bag_id, p.shipment_id, bg.bag_code, bg.status as bag_status,
       count(*)::int as boxes,
       array_agg(p.piece_no order by p.piece_no) as piece_nos,
       (select count(*) from public.parcels q where q.shipment_id = p.shipment_id)::int as total_boxes,
       coalesce(sum(p.actual_weight), 0) as box_weight
  from public.parcels p join public.bags bg on bg.id = p.bag_id
 group by p.bag_id, p.shipment_id, bg.bag_code, bg.status
union all
select s.bag_id, s.id, bg.bag_code, bg.status, coalesce(s.pieces, 1), null, coalesce(s.pieces, 1), s.actual_weight
  from public.shipments s join public.bags bg on bg.id = s.bag_id
 where not exists (select 1 from public.parcels p where p.shipment_id = s.id);
grant select on public.bag_contents to authenticated;

-- Bag list totals now count boxes, so a split booking counts in each of its bags.
drop view if exists public.bag_summary;
create view public.bag_summary with (security_invoker = true) as
select b.*,
       x.bookings,
       x.pieces,
       x.contents_weight,
       (select docket_no from public.dockets d where d.id = b.docket_id) as docket_no
from public.bags b
cross join lateral (
  select count(*)::bigint                    as bookings,
         coalesce(sum(c.boxes), 0)::bigint   as pieces,
         coalesce(sum(case when c.boxes >= c.total_boxes or c.box_weight = 0
                           then s.actual_weight * c.boxes / greatest(c.total_boxes, 1)
                           else c.box_weight end), 0)::numeric(12,3) as contents_weight
    from public.bag_contents c join public.shipments s on s.id = c.shipment_id
   where c.bag_id = b.id
) x;
grant select on public.bag_summary to authenticated;

-- ───────── 7. Patch the live bag functions to look at boxes too ─────────
do $$
declare r record; def text; nd text;
begin
  -- "Add at least one booking before sealing" — a bag holding only box 2 of a booking is not empty.
  for r in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'update_bag_status' loop
    if r.def ilike '%public.parcels where bag_id = p_bag%' then continue; end if;
    nd := regexp_replace(r.def,
      'not\s+exists\s*\(\s*select\s+1\s+from\s+public\.shipments\s+where\s+bag_id\s*=\s*p_bag\s*\)',
      '(not exists (select 1 from public.parcels where bag_id = p_bag) and not exists (select 1 from public.shipments where bag_id = p_bag))', 'gi');
    if nd = r.def then raise notice 'update_bag_status: sealing check not found, left as is';
    else execute nd; raise notice 'update_bag_status patched'; end if;
  end loop;

  -- delete_bags: count bookings by their boxes.
  for r in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'delete_bags' loop
    if r.def ilike '%public.parcels p where p.bag_id = bg.id%' then continue; end if;
    nd := regexp_replace(r.def,
      '\(\s*select\s+count\(\*\)\s+from\s+public\.shipments\s+s\s+where\s+s\.bag_id\s*=\s*bg\.id\s*\)',
      '((select count(distinct p.shipment_id) from public.parcels p where p.bag_id = bg.id) + (select count(*) from public.shipments s where s.bag_id = bg.id and not exists (select 1 from public.parcels q where q.shipment_id = s.id)))', 'gi');
    if nd = r.def then raise notice 'delete_bags: count not found, left as is';
    else execute nd; raise notice 'delete_bags patched'; end if;
  end loop;
end $$;

-- ───────── 8. Check ─────────
-- Bookings whose boxes are split over more than one bag (empty until you split one):
-- select s.awb_number, array_agg(distinct c.bag_code) from public.bag_contents c join public.shipments s on s.id = c.shipment_id
--  group by s.awb_number having count(*) > 1;