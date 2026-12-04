-- /home/claude/cargoflow/supabase/022_delete_shipments.sql
-- Delete several bookings at once (Shipments → select → Delete). Run after 021. Safe to re-run.
--  • Admins only.
--  • Never deletes a booking that is in a bag (take it out first) or already Delivered.
--  • A booking with payments is only deleted when p_with_payments = true; its payments (and their
--    Cash Flow entries) are removed with it.
--  • All or nothing: if any selected booking can't be deleted, none are.
create or replace function public.delete_shipments(p_ids uuid[], p_with_payments boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare r record; k integer := 0;
begin
  if not public.has_job('admin') then raise exception 'Only an admin can delete bookings'; end if;
  for r in
    select s.id, s.awb_number, s.status, s.bag_id, s.location_id,
           (select coalesce(sum(p.amount), 0) from public.payments p where p.shipment_id = s.id) as paid
      from public.shipments s where s.id = any(p_ids)
  loop
    if not public.can_see_location(r.location_id) then raise exception 'Booking % not found', r.awb_number; end if;
    if r.bag_id is not null then raise exception 'AWB % is in a bag. Remove it from the bag first.', r.awb_number; end if;
    if r.status = 'Delivered' then raise exception 'AWB % is already delivered and can''t be deleted.', r.awb_number; end if;
    if r.paid > 0 and not p_with_payments then
      raise exception 'AWB % has payments of ₹% recorded. Confirm deleting the payments too.', r.awb_number, r.paid;
    end if;
  end loop;
  delete from public.payments where shipment_id = any(p_ids);   -- their Cash Flow entries go via the payments trigger
  delete from public.shipments where id = any(p_ids);
  get diagnostics k = row_count;
  return k;
end $$;
grant execute on function public.delete_shipments(uuid[], boolean) to authenticated;