-- /home/claude/cargoflow/supabase/013_brand.sql
-- Mateng branding. Renames the company only if it still has the old default name.
alter table public.company_settings alter column company_name set default 'Mateng';
update public.company_settings set company_name = 'Mateng' where company_name = 'CargoFlow Logistics';