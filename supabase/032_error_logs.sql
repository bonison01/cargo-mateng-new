-- /home/claude/merge/supabase/032_error_logs.sql
-- Error & crash log: the app (browser), failed API calls and the Edge Functions (Razorpay) report problems here.
-- The same problem is grouped into one row (fingerprint) with a counter, first / last seen, and who hit it last.
-- Admins (and the "audit" job) see them under Activity Log → Errors and can mark them resolved.
-- Also: activity_summary() for the counts at the top of the Activity page. Safe to run more than once.

create table if not exists public.error_logs (
  id             bigserial primary key,
  fingerprint    text not null unique,
  source         text not null check (source in ('app', 'api', 'edge', 'db')),
  level          text not null default 'error' check (level in ('error', 'warning')),
  message        text not null,
  detail         text,                       -- stack trace / response body
  context        jsonb,                      -- page, function, request, browser…
  count          integer not null default 1,
  first_seen     timestamptz not null default now(),
  last_seen      timestamptz not null default now(),
  last_user_id   uuid,
  last_user_name text,
  resolved       boolean not null default false,
  resolved_by    text,
  resolved_at    timestamptz
);
create index if not exists error_logs_last_seen_idx on public.error_logs (last_seen desc);
create index if not exists error_logs_open_idx on public.error_logs (resolved, last_seen desc);

alter table public.error_logs enable row level security;
drop policy if exists error_logs_select on public.error_logs;
create policy error_logs_select on public.error_logs for select
  using ((select public.has_job('admin')) or (select public.has_job('audit')));
drop policy if exists error_logs_update on public.error_logs;
create policy error_logs_update on public.error_logs for update
  using ((select public.has_job('admin')) or (select public.has_job('audit')));
drop policy if exists error_logs_delete on public.error_logs;
create policy error_logs_delete on public.error_logs for delete using ((select public.has_job('admin')));
grant select, update, delete on public.error_logs to authenticated;

-- Anyone using the app (signed in or not, e.g. the public tracking page) can REPORT an error, never read them.
create or replace function public.report_error(
  p_source text, p_level text, p_message text, p_detail text default null, p_context jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  src text := case when p_source in ('app', 'api', 'edge', 'db') then p_source else 'app' end;
  lvl text := case when p_level = 'warning' then 'warning' else 'error' end;
  msg text := left(coalesce(nullif(trim(p_message), ''), 'Unknown error'), 500);
  -- group "the same" error: ignore numbers / ids that change every time, and keep the first line of the stack
  fp  text := md5(src || '|' || lvl || '|' || regexp_replace(lower(msg), '[0-9a-f]{8}-[0-9a-f-]{27}|[0-9]+', '#', 'g')
                  || '|' || coalesce(split_part(coalesce(p_detail, ''), E'\n', 2), ''));
  uid uuid := auth.uid();
  uname text;
begin
  if uid is not null then select full_name into uname from public.profiles where id = uid; end if;
  insert into public.error_logs as e (fingerprint, source, level, message, detail, context, last_user_id, last_user_name)
  values (fp, src, lvl, msg, left(p_detail, 8000), p_context, uid, uname)
  on conflict (fingerprint) do update set
    count = e.count + 1, last_seen = now(), detail = coalesce(excluded.detail, e.detail), context = coalesce(excluded.context, e.context),
    last_user_id = coalesce(excluded.last_user_id, e.last_user_id), last_user_name = coalesce(excluded.last_user_name, e.last_user_name),
    resolved = false, resolved_by = null, resolved_at = null;     -- it happened again: open it again
end $$;
revoke all on function public.report_error(text, text, text, text, jsonb) from public;
grant execute on function public.report_error(text, text, text, text, jsonb) to anon, authenticated, service_role;

-- Counts for the Activity page header (respects the activity_log row rules of the caller).
create or replace function public.activity_summary(p_from timestamptz, p_to timestamptz)
returns json language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'total',     (select count(*) from public.activity_log where at >= p_from and at < p_to),
    'by_action', coalesce((select json_object_agg(action, n) from (select action, count(*) n from public.activity_log where at >= p_from and at < p_to group by action) x), '{}'::json),
    'by_entity', coalesce((select json_object_agg(entity, n) from (select entity, count(*) n from public.activity_log where at >= p_from and at < p_to group by entity) x), '{}'::json),
    'people',    (select count(distinct user_id) from public.activity_log where at >= p_from and at < p_to)
  );
$$;
grant execute on function public.activity_summary(timestamptz, timestamptz) to authenticated;