-- 012: a bag that has "Arrived at Warehouse" releases its bookings
-- (replaces the old "Received" rule from migration 011)
do $$
declare
  r record;
  new_def text;
begin
  for r in
    select p.oid, p.proname, pg_get_functiondef(p.oid) as def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ilike '%moves with the bag%'
  loop
    new_def := replace(r.def, '''Received''', '''Arrived at Warehouse''');
    new_def := replace(new_def, 'is Received at the destination warehouse', 'has Arrived at the destination warehouse');
    new_def := replace(new_def, 'Received at the destination warehouse', 'Arrived at the destination warehouse');
    execute new_def;
    raise notice 'Updated function: %', r.proname;
  end loop;
end $$;