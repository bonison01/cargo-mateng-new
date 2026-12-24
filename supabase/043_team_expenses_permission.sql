-- /home/claude/cargoflow/supabase/043_team_expenses_permission.sql
-- Run after 042 in the CARGO project. Safe to re-run.
-- Who sees whose expense notes:
--  • Everyone (every active user) sees and adds ONLY their own expenses, payments and bill photos.
--  • Seeing other people's expenses (Team tab, All expenses) needs a permission an admin gives in
--    Users & Access: "Team Expenses" (job 'team_expenses'), or "Approve Payment & Expense Notes".
--    Admins see everything, as always.
--  • Accounts / Cash Flow on their own no longer show other people's expense notes.
--  • Approving expense notes needs "Approve Payment & Expense Notes" (or admin).

drop policy if exists expense_select on public.expense_notes;
create policy expense_select on public.expense_notes for select using (
  submitted_by = (select auth.uid())
  or (select public.has_job('approver')) or (select public.has_job('team_expenses'))
);

drop policy if exists team_pay_select on public.team_payments;
create policy team_pay_select on public.team_payments for select using (
  user_id = (select auth.uid())
  or (select public.has_job('approver')) or (select public.has_job('team_expenses'))
);

drop policy if exists ex_bills_read on storage.objects;
create policy ex_bills_read on storage.objects for select to authenticated
  using (bucket_id = 'expense-notes' and ((storage.foldername(name))[1] = auth.uid()::text
         or public.has_job('approver') or public.has_job('team_expenses')));

-- Approving: approvers (and admins) only.
do $$
declare r record; nd text;
begin
  for r in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'review_expense_notes' loop
    nd := regexp_replace(r.def, 'if\s+not\s+\(\s*public\.has_job\(''approver''\)\s+or\s+public\.has_job\(''accounts''\)\s*\)\s+then',
                         'if not public.has_job(''approver'') then', 'gi');
    if nd <> r.def then execute nd; raise notice 'review_expense_notes: approvers only'; end if;
  end loop;
end $$;