-- /home/claude/cargoflow/supabase/015_admin_locations.sql
-- Location access can now be set for every user, admins included.
-- "All locations" is the switch; being an admin no longer forces it on. Run after 012. Safe to re-run.

-- Admins keep what they have today: give every existing admin "All locations"
-- (only the first time this runs, so a later change by you is not undone).
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'can_see_location_v2') then
    update public.profiles set all_locations = true where 'admin' = any(jobs) and not all_locations;
  end if;
end $$;
create or replace function public.can_see_location_v2() returns boolean language sql immutable as $$ select true $$; -- marker: migration applied

create or replace function public.can_see_location(loc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select loc is null or exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
      and (all_locations or loc = any(location_ids))
  );
$$;

create or replace function public.my_all_locations()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select all_locations from public.profiles where id = auth.uid() and status = 'active'), false);
$$;