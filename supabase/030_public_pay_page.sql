-- /home/claude/merge/supabase/030_public_pay_page.sql
-- Public "pay" page (matenghub.com/pay/<link id>): shows the amount and Razorpay's UPI QR to anyone with the link.
-- The link id is a random UUID, so pages cannot be guessed. Only what the customer needs is returned (no phone,
-- no address). Safe to run more than once.
create or replace function public.pay_page(p_id uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'amount',       l.amount,
    'amount_paid',  l.amount_paid,
    'status',       l.status,
    'paid_at',      l.paid_at,
    'short_url',    case when l.status in ('created', 'partially_paid') then l.short_url end,
    'qr_image_url', case when l.status in ('created', 'partially_paid') and coalesce(l.qr_status, 'active') <> 'closed' then l.qr_image_url end,
    'customer',     split_part(coalesce(l.customer_name, ''), ' ', 1),
    'awb',          s.awb_number,
    'invoice',      s.invoice_number,
    'company',      (select company_name from public.company_settings where id = 1),
    -- a newer link replaced this one (amount changed): the page says so
    'replaced',     exists (select 1 from public.payment_links n where n.shipment_id = l.shipment_id and n.created_at > l.created_at)
  )
  from public.payment_links l
  join public.shipments s on s.id = l.shipment_id
  where l.id = p_id;
$$;
revoke all on function public.pay_page(uuid) from public;
grant execute on function public.pay_page(uuid) to anon, authenticated;