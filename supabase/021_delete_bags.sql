-- /home/claude/cargoflow/supabase/021_delete_bags.sql
-- Delete several bags at once (Bags page → select → Delete). Run after 020. Safe to re-run.
--  • Operations / Booking staff can delete bags that are empty.
--  • Admins can also delete Open or Sealed bags that still have bookings; those bookings simply go
--    back to "To bag" (their status doesn't change).
--  • A bag that has left (Dispatched or later) and still has bookings is never deleted, so no booking
--    loses track of where it went. Close it instead.
create or replace function public.delete_bags(p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare b record; k integer := 0;
begin
  if not (public.has_job('operations') or public.has_job('booking')) then raise exception 'Not allowed to delete bags'; end if;
  for b in
    select bg.id, bg.bag_code, bg.status, bg.location_id,
           (select count(*) from public.shipments s where s.bag_id = bg.id) as n
      from public.bags bg where bg.id = any(p_ids)
  loop
    if not public.can_see_location(b.location_id) then raise exception 'Bag % not found', b.bag_code; end if;
    if b.n > 0 and b.status not in ('Open','Sealed') then
      raise exception 'Bag % can''t be deleted: it is already % with % booking(s) in it. Set it to Closed instead.', b.bag_code, b.status, b.n;
    end if;
    if b.n > 0 and not public.has_job('admin') then
      raise exception 'Bag % still has % booking(s). Only an admin can delete a bag with bookings in it.', b.bag_code, b.n;
    end if;
  end loop;
  -- Checked everything first, so either all selected bags go or none do.
  update public.shipments set bag_id = null where bag_id = any(p_ids);
  delete from public.bags where id = any(p_ids);
  get diagnostics k = row_count;
  return k;
end $$;
grant execute on function public.delete_bags(uuid[]) to authenticated;