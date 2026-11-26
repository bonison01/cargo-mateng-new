-- /home/claude/cargoflow/supabase/017_packaging_charge.sql
-- Packaging charge on bookings, and as a target for automatic charge rules. Safe to re-run.
alter table public.shipments add column if not exists packaging_charge numeric(12,2) not null default 0;

-- Allow Business Settings → Pricing → Extra charges rules to add a packaging charge.
alter table public.charge_rules drop constraint if exists charge_rules_target_check;
alter table public.charge_rules add constraint charge_rules_target_check
  check (target in ('pickup_charge','handling_charge','packaging_charge','extra_mile_charge','cod_charge','insurance_charge','other_charges','docket_charge'));