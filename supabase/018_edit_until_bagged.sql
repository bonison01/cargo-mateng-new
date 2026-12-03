-- /home/claude/cargoflow/supabase/019_final_invoice_locks_charges.sql
-- Once an invoice is finalized, its charges and chargeable weight can't change (bagged or not).
-- The actual weight (and box sizes before bagging) can still be corrected. Only Accounts can
-- un-finalize an invoice to change its charges. Replaces the rule from 018. Safe to re-run.
create or replace function public.guard_finalized()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.invoice_finalized and not old.invoice_finalized then
    new.finalized_at := now();
    new.finalized_by := auth.uid();
  elsif old.invoice_finalized and not new.invoice_finalized then
    if not public.has_job('accounts') then
      raise exception 'Only Accounts can un-finalize an invoice';
    end if;
    new.finalized_at := null; new.finalized_by := null;
  elsif old.invoice_finalized and new.invoice_finalized and (
        new.total_amount      is distinct from old.total_amount
     or new.taxable_value     is distinct from old.taxable_value
     or new.chargeable_weight is distinct from old.chargeable_weight
     or new.rate_per_kg       is distinct from old.rate_per_kg
     or new.freight_charge    is distinct from old.freight_charge) then
    raise exception 'Invoice % is finalized, so its charges and chargeable weight are locked. Accounts can un-finalize it to change them (the actual weight can still be changed)', old.invoice_number;
  end if;
  return new;
end $$;