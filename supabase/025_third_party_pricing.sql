-- /home/claude/merge/supabase/025_third_party_pricing.sql
-- Separate pricing for third-party bookings (India Post etc.): zones, rate cards and extra-charge rules
-- each belong to one side. Everything that exists today stays on your own network (false).
-- Business Settings → Pricing shows and edits the side switched on in the header.
-- Run after 024. Safe to re-run.

alter table public.zones        add column if not exists is_third_party boolean not null default false;
alter table public.rate_cards   add column if not exists is_third_party boolean not null default false;
alter table public.charge_rules add column if not exists is_third_party boolean not null default false;

create index if not exists zones_side_idx        on public.zones (is_third_party, sort_order);
create index if not exists rate_cards_side_idx   on public.rate_cards (is_third_party);
create index if not exists charge_rules_side_idx on public.charge_rules (is_third_party);

-- A zone code only has to be unique within its side, so third-party zones can reuse "IMP", "DEL"…
alter table public.zones drop constraint if exists zones_code_key;
drop index if exists public.zones_code_side_key;
create unique index zones_code_side_key on public.zones (code, is_third_party);

-- A rate card / rule must point at zones of its own side.
create or replace function public.pricing_side_check()
returns trigger language plpgsql set search_path = public as $$
declare bad text;
begin
  select string_agg(z.name, ', ') into bad
    from public.zones z
   where z.id in (new.origin_zone_id, new.dest_zone_id) and z.is_third_party <> new.is_third_party;
  if bad is not null then
    raise exception 'Zone % belongs to the other side (own network / third party). Pick a zone from the same side.', bad;
  end if;
  return new;
end $$;
drop trigger if exists rate_cards_side_check on public.rate_cards;
create trigger rate_cards_side_check before insert or update on public.rate_cards
  for each row execute function public.pricing_side_check();
drop trigger if exists charge_rules_side_check on public.charge_rules;
create trigger charge_rules_side_check before insert or update on public.charge_rules
  for each row execute function public.pricing_side_check();