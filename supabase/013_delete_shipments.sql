-- 013: delete_shipments(p_ids, p_with_payments)
-- Called by the Shipments page (admin "Delete" button).
-- Returns how many bookings were deleted.
-- Raises '... has payments ...' when a booking has payments and p_with_payments is false;
-- the page uses that text to ask "Delete these bookings AND their payments?".

drop function if exists public.delete_shipments(uuid[], boolean);

create or replace function public.delete_shipments(p_ids uuid[], p_with_payments boolean default false)
returns integer
language plpgsql
as $$
declare
  r         record;
  v_list    text;
  v_want    integer;
  v_deleted integer;
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;

  select count(distinct x) into v_want from unnest(p_ids) as x;

  -- 1. Refuse if payments exist and the caller has not agreed to delete them
  if not p_with_payments then
    select string_agg(distinct s.awb_number, ', ')
      into v_list
      from public.shipments s
      join public.payments p on p.shipment_id = s.id
     where s.id = any(p_ids);

    if v_list is not null then
      raise exception 'AWB % has payments recorded.', v_list;
    end if;
  end if;

  -- 2. If payments are being deleted, first remove anything that points at those payments
  --    (cash flow rows, receipts, etc., found automatically from the foreign keys)
  if p_with_payments then
    for r in
      select c.conrelid::regclass::text as tbl, a.attname as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f'
         and c.confrelid = 'public.payments'::regclass
         and array_length(c.conkey, 1) = 1
    loop
      execute format(
        'delete from %s where %I in (select id from public.payments where shipment_id = any($1))',
        r.tbl, r.col
      ) using p_ids;
    end loop;
  end if;

  -- 3. Remove everything that points at the bookings (boxes, events, payments, ...),
  --    again found automatically from the foreign keys
  for r in
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'public.shipments'::regclass
       and c.conrelid <> 'public.shipments'::regclass
       and array_length(c.conkey, 1) = 1
  loop
    execute format('delete from %s where %I = any($1)', r.tbl, r.col) using p_ids;
  end loop;

  -- 4. Delete the bookings themselves
  delete from public.shipments where id = any(p_ids);
  get diagnostics v_deleted = row_count;

  -- If permissions (RLS) or a missing row stopped some deletes, undo everything
  if v_deleted <> v_want then
    raise exception 'Deleted % of % bookings. You may not have permission, or some bookings no longer exist.', v_deleted, v_want;
  end if;

  return v_deleted;
end;
$$;

grant execute on function public.delete_shipments(uuid[], boolean) to authenticated;

-- make the API see the new function straight away
notify pgrst, 'reload schema';