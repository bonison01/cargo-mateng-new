-- /home/claude/cargoflow/supabase/039_team_expenses.sql
-- Run after 038 in the CARGO project. Safe to re-run.
-- Expense notes by team member, and money given to a team member.
--
--  • team_payments: money the company gives a team member (pay back their expenses, or an advance).
--    Each one is added to Cash Flow as money OUT (source 'team_payment'); deleting it removes that entry.
--  • A member's balance = their approved "own money" expenses − money given to them.
--      positive → the company still owes them;  negative → they are holding company money (advance).
--  • From now on, approving an "own money" expense does NOT add it to Cash Flow (no cash has left yet).
--    The cash goes out when you give them the money. "Company money" expenses still go to Cash Flow
--    when approved, as before.
--  • Own-money expenses approved before this migration were already put in Cash Flow, so each gets a
--    matching "settled at approval" payment (no new Cash Flow entry) and old balances start at 0.

-- 1. Cash Flow may now come from a team payment (keeps any other sources the live DB already uses).
do $$
declare l text;
begin
  select string_agg(quote_literal(x), ',') into l from (
    select unnest(array['manual','booking_payment','payment_note','docket','expense_note','team_payment']) x
    union select distinct source from public.cash_entries) t;
  execute 'alter table public.cash_entries drop constraint if exists cash_entries_source_check';
  execute format('alter table public.cash_entries add constraint cash_entries_source_check check (source in (%s))', l);
end $$;

-- 2. Money given to team members
create table if not exists public.team_payments (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id),
  user_name     text,
  pay_date      date not null default (now() at time zone 'Asia/Kolkata')::date,
  amount        numeric(12,2) not null check (amount > 0),
  method        text not null default 'Cash',
  reference     text,
  note          text,
  legacy        boolean not null default false,   -- "settled at approval" before 039: not in Cash Flow again
  location_id   uuid references public.locations(id) on delete set null,
  given_by      uuid default auth.uid() references public.profiles(id),
  given_by_name text,
  created_at    timestamptz not null default now()
);
create index if not exists team_payments_user_idx on public.team_payments (user_id, pay_date desc);

alter table public.team_payments enable row level security;
drop policy if exists team_pay_select on public.team_payments;
create policy team_pay_select on public.team_payments for select using (
  user_id = (select auth.uid())
  or (select public.has_job('approver')) or (select public.has_job('accounts')) or (select public.has_job('cashflow'))
);
-- writes only through give_team_money() / delete_team_payment()

-- 3. Give money → Cash Flow (money out)
create or replace function public.give_team_money(p_user uuid, p_amount numeric, p_method text default 'Cash',
  p_date date default null, p_reference text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.team_payments; nm text; loc uuid;
begin
  if not (public.has_job('accounts') or public.has_job('approver')) then raise exception 'Only accounts or an approver can give money'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above 0'; end if;
  select coalesce(nullif(full_name, ''), email), location_ids[1] into nm, loc from public.profiles where id = p_user;
  if nm is null then raise exception 'Team member not found'; end if;
  insert into public.team_payments (user_id, user_name, pay_date, amount, method, reference, note, location_id, given_by, given_by_name)
  values (p_user, nm, coalesce(p_date, (now() at time zone 'Asia/Kolkata')::date), round(p_amount, 2), coalesce(p_method, 'Cash'),
          nullif(trim(p_reference), ''), nullif(trim(p_note), ''), loc, auth.uid(), public.current_user_name())
  returning * into t;
  insert into public.cash_entries (entry_date, direction, amount, category, method, reference, party, description, source, source_id, location_id, created_by)
  values (t.pay_date, 'out', t.amount, 'Reimbursement', t.method, t.reference, nm,
          'Given to ' || nm || ' for expenses' || coalesce(' · ' || t.note, ''), 'team_payment', t.id, loc, auth.uid());
  return t.id;
end $$;
grant execute on function public.give_team_money(uuid, numeric, text, date, text, text) to authenticated;

create or replace function public.delete_team_payment(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_job('admin') then raise exception 'Only an admin can delete a payment'; end if;
  if exists (select 1 from public.team_payments where id = p_id and legacy) then
    raise exception 'This was settled when the expense was approved and can''t be deleted';
  end if;
  delete from public.cash_entries where source = 'team_payment' and source_id = p_id;
  delete from public.team_payments where id = p_id;
end $$;
grant execute on function public.delete_team_payment(uuid) to authenticated;

-- 4. Approving: own-money expenses no longer go to Cash Flow (the payment does).
create or replace function public.review_expense_notes(p_ids uuid[], p_approve boolean, p_note text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n public.expense_notes; k integer := 0;
begin
  if not (public.has_job('approver') or public.has_job('accounts')) then
    raise exception 'Only an admin or approver can approve expense notes';
  end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Give a reason for rejecting'; end if;
  perform set_config('cargoflow.expense_review', 'on', true);
  for n in select * from public.expense_notes where id = any(p_ids) for update loop
    if n.status <> 'pending' then raise exception 'Expense note % is already %', n.note_no, n.status; end if;
    if n.submitted_by = auth.uid() and not public.has_job('admin') then raise exception 'You cannot approve your own expense (%)', n.note_no; end if;
    update public.expense_notes
       set status = case when p_approve then 'approved' else 'rejected' end,
           reviewed_by = auth.uid(), reviewer_name = public.current_user_name(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
     where id = n.id;
    if p_approve and n.paid_from = 'company' then
      insert into public.cash_entries (entry_date, direction, amount, category, method, reference, party, description, source, source_id, location_id, created_by)
      values (n.expense_date, 'out', n.amount, n.category, n.method, n.reference,
              coalesce(n.vendor, n.submitter_name),
              n.note_no || ' · ' || n.title || ' (by ' || coalesce(n.submitter_name, 'staff') || ')',
              'expense_note', n.id, n.location_id, auth.uid())
      on conflict do nothing;
    end if;
    k := k + 1;
  end loop;
  perform set_config('cargoflow.expense_review', 'off', true);
  return k;
end $$;
grant execute on function public.review_expense_notes(uuid[], boolean, text) to authenticated;

-- 5. Old own-money expenses already in Cash Flow: mark them settled (once).
insert into public.team_payments (user_id, user_name, pay_date, amount, method, note, legacy, location_id, given_by, given_by_name, created_at)
select n.submitted_by, n.submitter_name, coalesce(n.reviewed_at at time zone 'Asia/Kolkata', n.created_at at time zone 'Asia/Kolkata')::date,
       n.amount, n.method, 'Settled at approval · ' || n.note_no, true, n.location_id, n.reviewed_by, n.reviewer_name, coalesce(n.reviewed_at, n.created_at)
  from public.expense_notes n
 where n.status = 'approved' and n.paid_from = 'own'
   and exists (select 1 from public.cash_entries c where c.source = 'expense_note' and c.source_id = n.id)
   and not exists (select 1 from public.team_payments t where t.legacy and t.note = 'Settled at approval · ' || n.note_no);

-- 6. One row per team member: totals and balance
create or replace view public.team_expense_summary with (security_invoker = true) as
with e as (
  select submitted_by as user_id,
         sum(amount) filter (where status = 'approved')                        as approved,
         sum(amount) filter (where status = 'approved' and paid_from = 'own')    as own_approved,
         sum(amount) filter (where status = 'approved' and paid_from = 'company') as company_approved,
         sum(amount) filter (where status = 'pending')                         as pending,
         count(*) filter (where status = 'pending')                            as pending_count,
         count(*) filter (where status = 'approved')                           as approved_count,
         max(expense_date)                                                     as last_expense
    from public.expense_notes group by submitted_by
), p as (
  select user_id, sum(amount) as given, max(pay_date) as last_given from public.team_payments group by user_id
)
select pr.id as user_id, coalesce(nullif(pr.full_name, ''), pr.email) as name, pr.email, pr.status as user_status,
       coalesce(e.approved, 0)::numeric(12,2)         as approved,
       coalesce(e.own_approved, 0)::numeric(12,2)     as own_approved,
       coalesce(e.company_approved, 0)::numeric(12,2) as company_approved,
       coalesce(e.pending, 0)::numeric(12,2)          as pending,
       coalesce(e.pending_count, 0)::int              as pending_count,
       coalesce(e.approved_count, 0)::int             as approved_count,
       coalesce(p.given, 0)::numeric(12,2)            as given,
       (coalesce(e.own_approved, 0) - coalesce(p.given, 0))::numeric(12,2) as balance,
       e.last_expense, p.last_given
  from public.profiles pr
  left join e on e.user_id = pr.id
  left join p on p.user_id = pr.id
 where e.user_id is not null or p.user_id is not null or pr.status = 'active';
grant select on public.team_expense_summary to authenticated;