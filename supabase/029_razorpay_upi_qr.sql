-- /home/claude/merge/supabase/029_razorpay_upi_qr.sql
-- Razorpay UPI QR next to each payment link: the customer scans it with any UPI app (GPay, PhonePe, Paytm, BHIM…)
-- and pays straight away. Paid by link OR by QR, the booking turns Paid once. Safe to run more than once.
alter table public.payment_links add column if not exists razorpay_qr_id text;
alter table public.payment_links add column if not exists qr_image_url text;
alter table public.payment_links add column if not exists qr_status text;   -- active / closed
create unique index if not exists payment_links_qr_key on public.payment_links (razorpay_qr_id) where razorpay_qr_id is not null;

-- the view lists every column, so recreate it to include the new ones
drop view if exists public.latest_payment_link;
create view public.latest_payment_link with (security_invoker = true) as
  select distinct on (shipment_id) *
    from public.payment_links
   order by shipment_id, created_at desc;
grant select on public.latest_payment_link to authenticated;