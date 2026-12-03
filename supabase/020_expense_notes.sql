-- /home/claude/cargoflow/supabase/020_expense_notes.sql
-- Expense notes: staff record money they have already spent (date, what, amount, how paid, bill photo).
-- Admins / approvers see every note, approve or reject it, and each approved note is added to
-- Cash Flow as money out automatically. Run after 019. Safe to re-run.

-- Cash flow can now also come from an expense note.
alter table public.cash_entries drop constraint if exists cash_entries_source_check;
alter table public.cash_entries add constraint cash_entries_source_check
  check (source in ('manual','booking_payment','payment_note','docket','expense_note'));

create sequence if not exists public.expense_note_seq start 1;
create table if not exists public.expense_notes (
  id             uuid primary key default gen_random_uuid(),
  note_no        text unique,
  expense_date   date not null default (now() at time zone 'Asia/Kolkata')::date,
  title          text not null,
  category       text not null default 'Other expense',
  amount         numeric(12,2) not null check (amount > 0),
  method         text not null default 'Cash',          -- how it was paid
  paid_from      text not null default 'company' check (paid_from in ('company','own')), -- own = reimburse the staff member
  vendor         text,
  reference      text,
  description    text,
  bill_path      text,
  status         text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  submitted_by   uuid not null default auth.uid() references public.profiles(id),
  submitter_name text,
  location_id    uuid references public.locations(id) on delete set null,
  reviewed_by    uuid references public.profiles(id),
  reviewer_name  text,
  reviewed_at    timestamptz,
  review_note    text,
  created_at     timestamptz not null default now()
);
create index if not exists expense_notes_status_idx on public.expense_notes (status, expense_date desc);
create index if not exists expense_notes_by_idx on public.expense_notes (submitted_by, created_at desc);

create or replace function public.expense_notes_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.note_no := 'EX-' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYMM') || '-' || lpad(nextval('public.expense_note_seq')::text, 4, '0');
  new.submitted_by := auth.uid();
  new.submitter_name := public.current_user_name();
  new.status := 'pending';
  new.reviewed_by := null; new.reviewer_name := null; new.reviewed_at := null; new.review_note := null;
  if new.location_id is null then select location_ids[1] into new.location_id from public.profiles where id = auth.uid(); end if;
  return new;
end $$;
drop trigger if exists expense_notes_bi on public.expense_notes;
create trigger expense_notes_bi before insert on public.expense_notes for each row execute function public.expense_notes_before_insert();

-- The submitter can't change who submitted it or the review fields while editing.
create or replace function public.expense_notes_before_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or current_setting('cargoflow.expense_review', true) = 'on' then return new; end if;
  new.note_no := old.note_no; new.submitted_by := old.submitted_by; new.submitter_name := old.submitter_name;
  new.reviewed_by := old.reviewed_by; new.reviewer_name := old.reviewer_name; new.reviewed_at := old.reviewed_at; new.review_note := old.review_note;
  return new;
end $$;
drop trigger if exists expense_notes_bu on public.expense_notes;
create trigger expense_notes_bu before update on public.expense_notes for each row execute function public.expense_notes_before_update();

alter table public.expense_notes enable row level security;
drop policy if exists expense_select on public.expense_notes;
create policy expense_select on public.expense_notes for select using (
  submitted_by = (select auth.uid())
  or (select public.has_job('approver')) or (select public.has_job('accounts')) or (select public.has_job('cashflow'))
);
drop policy if exists expense_insert on public.expense_notes;
create policy expense_insert on public.expense_notes for insert
  with check (exists (select 1 from public.profiles where id = auth.uid() and status = 'active'));
-- The submitter may edit or cancel only while it's pending; approving goes through review_expense_notes().
drop policy if exists expense_update on public.expense_notes;
create policy expense_update on public.expense_notes for update
  using (submitted_by = (select auth.uid()) and status = 'pending')
  with check (submitted_by = (select auth.uid()) and status in ('pending','cancelled'));

-- Approve or reject one or many notes at once. Approved notes go to Cash Flow as money out.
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
    if p_approve then
      insert into public.cash_entries (entry_date, direction, amount, category, method, reference, party, description, source, source_id, location_id, created_by)
      values (n.expense_date, 'out', n.amount, n.category, n.method, n.reference,
              coalesce(n.vendor, n.submitter_name),
              n.note_no || ' · ' || n.title || ' (by ' || coalesce(n.submitter_name, 'staff') || case when n.paid_from = 'own' then ', own money: reimburse' else '' end || ')',
              'expense_note', n.id, n.location_id, auth.uid())
      on conflict do nothing;
    end if;
    k := k + 1;
  end loop;
  perform set_config('cargoflow.expense_review', 'off', true);
  return k;
end $$;
grant execute on function public.review_expense_notes(uuid[], boolean, text) to authenticated;

-- Bill / receipt photos (private; the uploader and approvers can see them).
insert into storage.buckets (id, name, public) values ('expense-notes', 'expense-notes', false) on conflict (id) do nothing;
drop policy if exists ex_bills_insert on storage.objects;
create policy ex_bills_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'expense-notes' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists ex_bills_read on storage.objects;
create policy ex_bills_read on storage.objects for select to authenticated
  using (bucket_id = 'expense-notes' and ((storage.foldername(name))[1] = auth.uid()::text
         or public.has_job('approver') or public.has_job('accounts') or public.has_job('cashflow')));
drop policy if exists ex_bills_delete on storage.objects;
create policy ex_bills_delete on storage.objects for delete to authenticated
  using (bucket_id = 'expense-notes' and (storage.foldername(name))[1] = auth.uid()::text);