-- /home/claude/cargoflow/supabase/migrations/20261219_cash_entries_recorded_by.sql
-- Stamps every cash entry with the logged-in user who caused it, whatever code path inserts it
-- (manual entry, booking payment trigger, approved note, paid docket). Names come from profiles.full_name,
-- the same name shown on the Users & access page.

alter table public.cash_entries
  add column if not exists created_by uuid references public.profiles(id) on delete set null,
  add column if not exists created_by_name text;

create or replace function public.cash_entries_set_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());   -- null for webhooks / service-role inserts
  if new.created_by is not null and new.created_by_name is null then
    select coalesce(nullif(p.full_name, ''), p.email) into new.created_by_name
      from public.profiles p where p.id = new.created_by;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_cash_entries_set_creator on public.cash_entries;
create trigger trg_cash_entries_set_creator
  before insert on public.cash_entries
  for each row execute function public.cash_entries_set_creator();

create index if not exists cash_entries_created_by_idx on public.cash_entries (created_by);

-- ── Backfill old entries from the activity log ──
-- Booking payments are logged as entity 'payment' (or as the 'shipment' being created, for quick bookings
-- paid at the counter), keyed by the shipment id, not as 'cash_entry'. Match on shipment + nearest time.
update public.cash_entries c
set created_by_name = (
  select a.user_name
    from public.activity_log a
   where a.user_name is not null
     and (
          (a.entity = 'cash_entry' and a.action = 'created' and a.entity_id::text = c.id::text)
       or (a.entity in ('payment', 'shipment') and a.action = 'created'
           and c.shipment_id is not null and a.entity_id::text = c.shipment_id::text
           and a.at between c.created_at - interval '10 minutes' and c.created_at + interval '10 minutes')
     )
   order by (a.entity = 'cash_entry') desc, (a.entity = 'payment') desc,
            abs(extract(epoch from a.at - c.created_at))
   limit 1
)
where c.created_by_name is null;