-- Milestone 6 audit fixes (validation-report V6-xx). New file; 1900 stays as applied.

-- V6-05: the "last Admin" check must not race. Two Admins demoting or removing each other at the same moment both saw
-- two Admins and both succeeded, leaving none. Lock the business row first, so these changes run one at a time per
-- business. A role change to the same role does nothing.
create or replace function private.team_set_role(p_user uuid, p_role text)
returns void
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); cur text;
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can manage the team' using errcode = '42501'; end if;
  if p_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role' using errcode = '22023'; end if;
  perform 1 from public.businesses where id = biz for update;
  select role::text into cur from public.memberships where user_id = p_user and business_id = biz for update;
  if cur is null then raise exception 'Not a member of this business' using errcode = 'P0002'; end if;
  if cur = p_role then return; end if;
  if cur = 'admin' and (select count(*) from public.memberships where business_id = biz and role = 'admin') <= 1 then
    raise exception 'The last Admin must stay an Admin' using errcode = '23514';
  end if;
  update public.memberships set role = p_role::public.member_role where user_id = p_user and business_id = biz;
end $$;

create or replace function private.team_remove(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); cur text;
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can manage the team' using errcode = '42501'; end if;
  perform 1 from public.businesses where id = biz for update;
  select role::text into cur from public.memberships where user_id = p_user and business_id = biz for update;
  if cur is null then raise exception 'Not a member of this business' using errcode = 'P0002'; end if;
  if cur = 'admin' and (select count(*) from public.memberships where business_id = biz and role = 'admin') <= 1 then
    raise exception 'The last Admin can''t be removed' using errcode = '23514';
  end if;
  delete from public.memberships where user_id = p_user and business_id = biz;
end $$;

-- team_add also locks the business (an add racing a removal stays consistent).
create or replace function private.team_add(p_email text, p_role text)
returns uuid
language plpgsql security definer set search_path = '' as
$$
declare uid uuid; biz uuid := private.my_business_id();
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can manage the team' using errcode = '42501'; end if;
  if p_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role' using errcode = '22023'; end if;
  perform 1 from public.businesses where id = biz for update;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if uid is null then raise exception 'No NoChase sign-in exists for this email yet' using errcode = 'P0002'; end if;
  if exists (select 1 from public.memberships where user_id = uid) then
    raise exception 'This person already belongs to a business' using errcode = '23505';
  end if;
  insert into public.memberships (user_id, business_id, role) values (uid, biz, p_role::public.member_role);
  return uid;
end $$;

revoke all on function private.team_add(text, text), private.team_set_role(uuid, text), private.team_remove(uuid) from public;
grant execute on function private.team_add(text, text), private.team_set_role(uuid, text), private.team_remove(uuid) to api_user;

-- V6-09: the staff health screen shows daily-job failures too (a failed run leaves no job_runs row; the queue records
-- it in job_failures with the business id in its payload). Counts only, as before.
drop function if exists private.ops_summary();
create function private.ops_summary()
returns table (
  business_id uuid, business_name text, members int, invoices int, open_invoices int, open_drafts int,
  sent_7d int, blocked_7d int, failed_or_unknown_7d int, failed_imports_7d int, payments_fresh_on date,
  sending_enabled boolean, last_daily_run timestamptz, last_daily_ok boolean, job_failures_7d int
)
language plpgsql stable security definer set search_path = '' as
$$
begin
  if not private.is_staff() then raise exception 'NoChase staff only' using errcode = '42501'; end if;
  return query
  select b.id, b.name,
    (select count(*)::int from public.memberships m where m.business_id = b.id),
    (select count(*)::int from public.invoices i where i.business_id = b.id),
    (select count(*)::int from public.invoices i where i.business_id = b.id and i.lifecycle = 'open'),
    (select count(*)::int from public.reminders r where r.business_id = b.id and r.status in ('draft', 'blocked', 'approved', 'queued', 'failed')),
    (select count(*)::int from public.deliveries d where d.business_id = b.id and d.result::text = 'sent' and d.attempted_at > now() - interval '7 days'),
    (select count(*)::int from public.audit_events a where a.business_id = b.id and a.action = 'send_blocked' and a.at > now() - interval '7 days'),
    (select count(*)::int from public.deliveries d where d.business_id = b.id and d.result::text in ('failed', 'unknown') and d.attempted_at > now() - interval '7 days'),
    (select count(*)::int from public.import_batches ib where ib.business_id = b.id and ib.status <> 'committed' and ib.created_at > now() - interval '7 days'),
    (greatest((select max(ib.committed_at) from public.import_batches ib where ib.business_id = b.id and ib.type = 'payments' and ib.status = 'committed'),
              b.payments_confirmed_at) at time zone b.time_zone)::date,
    b.sending_enabled,
    (select max(j.started_at) from public.job_runs j where j.business_id = b.id),
    -- ok = the last run had no failures and no daily job for this business failed after it
    (select (j.summary->>'failed')::int = 0
            and not exists (select 1 from private.job_failures f where f.name = 'daily' and f.payload->>'business_id' = b.id::text and f.failed_at > j.started_at)
       from public.job_runs j where j.business_id = b.id order by j.started_at desc limit 1),
    (select count(*)::int from private.job_failures f where f.payload->>'business_id' = b.id::text and f.failed_at > now() - interval '7 days')
  from public.businesses b
  order by b.name;
end $$;
revoke all on function private.ops_summary() from public;
grant execute on function private.ops_summary() to api_user;
