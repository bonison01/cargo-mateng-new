-- /home/claude/cargoflow/supabase/009_ratecard_both_directions.sql
-- Run AFTER 001–008. Safe to re-run.
-- A rate card can apply in both directions (e.g. Delhi NCR ⇄ Imphal) instead of only From → To.
alter table public.rate_cards add column if not exists both_directions boolean not null default false;