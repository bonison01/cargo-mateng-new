-- supabase/010_delivery_default_off.sql
-- New bookings default to "no door delivery" (self-collect) unless ticked.
alter table public.shipments alter column delivery_required set default false;