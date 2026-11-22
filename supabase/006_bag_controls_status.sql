-- /home/claude/cargoflow/supabase/006_bag_controls_status.sql
-- Run AFTER 001–005. Safe to re-run.
-- While a booking is in a bag that hasn't reached its destination warehouse ("Received"),
-- its status can only change through the bag. After the bag is Received (or Closed),
-- each booking's status is updated individually (Out for Delivery, Delivered, …).

create or replace function public.guard_bagged_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  -- update_bag_status() marks its own inserts so they pass.
  if coalesce(current_setting('cargoflow.via_bag', true), '') = '1' then return new; end if;
  select bg.bag_code, bg.status into b
    from public.shipments s join public.bags bg on bg.id = s.bag_id
   where s.id = new.shipment_id;
  if b.bag_code is not null and b.status not in ('Received', 'Closed') then
    raise exception 'This booking is in bag % (status: %). Update the bag''s status in Bags until it is Received at the destination warehouse.', b.bag_code, b.status;
  end if;
  return new;
end $$;

drop trigger if exists events_bi_bag_guard on public.shipment_events;
create trigger events_bi_bag_guard before insert on public.shipment_events
  for each row execute function public.guard_bagged_status();

-- Same as in 005, plus the marker so the guard lets bag-driven updates through.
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
    else null end;

  if p_status not in ('Open','Closed') then
    perform set_config('cargoflow.via_bag', '1', true);
    insert into public.shipment_events (shipment_id, status, location, remarks)
    select s.id, coalesce(ship_status, s.status), loc,
           'Bag ' || b.bag_code || ': ' || p_status || coalesce(' — ' || nullif(p_remarks, ''), '')
      from public.shipments s
     where s.bag_id = p_bag and s.status not in ('Delivered','Cancelled','RTO');
    get diagnostics n = row_count;
    perform set_config('cargoflow.via_bag', '', true);
  end if;
  return json_build_object('bag_code', b.bag_code, 'status', p_status, 'bookings_updated', n);
end $$;
grant execute on function public.update_bag_status(uuid, text, uuid, text, text) to authenticated;