-- Milestone 6: replies (FR-17), daily job and escalation (FR-19), audit view (FR-20), team page (FR-01/D18),
-- staff health screen (D37 option A). All app writes still go through api_user + RLS, except the narrow
-- SECURITY DEFINER functions below, each checked and granted to exactly one role.

-- ---------- replies (FR-17, D12: Reply-To the business + recorded in NoChase) ----------
alter table public.customer_responses add column if not exists customer_id uuid references public.customers (id) on delete cascade;
alter table public.customer_responses add column if not exists note text;
alter table public.customer_responses add column if not exists actions jsonb not null default '[]'::jsonb;
alter table public.customer_responses add column if not exists created_by uuid references auth.users (id);
create index if not exists customer_responses_business_customer_idx on public.customer_responses (business_id, customer_id, created_at desc);
alter table public.customer_responses drop constraint if exists customer_responses_category_check;
alter table public.customer_responses add constraint customer_responses_category_check
  check (category in ('payment_claimed', 'promise', 'more_time', 'dispute', 'missing_po', 'opt_out', 'question', 'other'));

-- ---------- follow-up tasks: one open task of a kind per client ----------
create unique index if not exists followup_one_open_per_customer_kind
  on public.followup_tasks (business_id, customer_id, kind) where done_at is null and customer_id is not null;

-- ---------- daily job runs (FR-19, NFR-LOG / M6-T11): what each run did ----------
create table if not exists public.job_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null default 'daily' check (kind in ('daily')),
  trigger text not null check (trigger in ('schedule', 'manual')),
  run_on date not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb not null default '{}'::jsonb,
  started_by uuid references auth.users (id)
);
create index if not exists job_runs_business_idx on public.job_runs (business_id, started_at desc);
alter table public.job_runs enable row level security;
create policy "members read own rows" on public.job_runs for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members write own rows" on public.job_runs for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
create policy "api: members update own rows" on public.job_runs for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
grant select on public.job_runs to authenticated;
grant select, insert, update on public.job_runs to api_user;

-- The scheduled job acts for a business as its earliest Admin (RLS then applies exactly as for that person).
-- Returns only an id; only the job worker login (nochase_api) may call it.
create or replace function private.daily_job_actor(p_business uuid)
returns uuid
language sql stable security definer set search_path = '' as
$$ select user_id from public.memberships where business_id = p_business and role = 'admin' order by created_at, user_id limit 1 $$;
revoke all on function private.daily_job_actor(uuid) from public;
grant execute on function private.daily_job_actor(uuid) to nochase_api;

-- Every day, queue one 'daily' job per business (pg_cron, owner). The job prepares drafts only; it never sends.
create or replace function private.enqueue_daily_jobs()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  for b in select id from public.businesses loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'daily', 'business_id', b.id,
      'payload', jsonb_build_object('business_id', b.id, 'trigger', 'schedule')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_daily_jobs() from public;

-- 01:30 UTC = morning in Asia, night in the Americas (the rules use each business's own date).
select cron.schedule('nochase-daily', '30 1 * * *', $$select private.enqueue_daily_jobs()$$)
 where not exists (select 1 from cron.job where jobname = 'nochase-daily');

-- ---------- team page (FR-01 / D18) ----------
-- Members of my business, with their sign-in email (only my own business's members).
create or replace function private.team_members()
returns table (user_id uuid, email text, role text, created_at timestamptz)
language sql stable security definer set search_path = '' as
$$
  select m.user_id, u.email::text, m.role::text, m.created_at
    from public.memberships m join auth.users u on u.id = m.user_id
   where m.business_id = private.my_business_id()
   order by m.created_at
$$;

-- Admin only. Adds an EXISTING sign-in (created in Supabase by the operator; agents and the app never create
-- accounts) to my business. One business per user (MVP).
create or replace function private.team_add(p_email text, p_role text)
returns uuid
language plpgsql security definer set search_path = '' as
$$
declare uid uuid; biz uuid := private.my_business_id();
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can manage the team' using errcode = '42501'; end if;
  if p_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role' using errcode = '22023'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if uid is null then raise exception 'No NoChase sign-in exists for this email yet' using errcode = 'P0002'; end if;
  if exists (select 1 from public.memberships where user_id = uid) then
    raise exception 'This person already belongs to a business' using errcode = '23505';
  end if;
  insert into public.memberships (user_id, business_id, role) values (uid, biz, p_role::public.member_role);
  return uid;
end $$;

-- Admin only. Change a member's role; the last Admin can't stop being one.
create or replace function private.team_set_role(p_user uuid, p_role text)
returns void
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); cur text;
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can manage the team' using errcode = '42501'; end if;
  if p_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role' using errcode = '22023'; end if;
  select role::text into cur from public.memberships where user_id = p_user and business_id = biz for update;
  if cur is null then raise exception 'Not a member of this business' using errcode = 'P0002'; end if;
  if cur = 'admin' and p_role <> 'admin'
     and (select count(*) from public.memberships where business_id = biz and role = 'admin') <= 1 then
    raise exception 'The last Admin must stay an Admin' using errcode = '23514';
  end if;
  update public.memberships set role = p_role::public.member_role where user_id = p_user and business_id = biz;
end $$;

-- Admin only. Remove a member (their sign-in stays; they just leave this business). Never the last Admin.
create or replace function private.team_remove(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); cur text;
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can manage the team' using errcode = '42501'; end if;
  select role::text into cur from public.memberships where user_id = p_user and business_id = biz for update;
  if cur is null then raise exception 'Not a member of this business' using errcode = 'P0002'; end if;
  if cur = 'admin' and (select count(*) from public.memberships where business_id = biz and role = 'admin') <= 1 then
    raise exception 'The last Admin can''t be removed' using errcode = '23514';
  end if;
  delete from public.memberships where user_id = p_user and business_id = biz;
end $$;

revoke all on function private.team_members(), private.team_add(text, text), private.team_set_role(uuid, text), private.team_remove(uuid) from public;
grant execute on function private.team_members(), private.team_add(text, text), private.team_set_role(uuid, text), private.team_remove(uuid) to api_user;

-- ---------- staff health screen (D37 option A): counts only, no customer data ----------
-- NoChase staff are listed here by the database owner (never by the app).
create table if not exists private.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  note text
);
revoke all on private.staff from public, anon, authenticated, api_user;

create or replace function private.is_staff()
returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.staff where user_id = private.current_user_id()) $$;
revoke all on function private.is_staff() from public;
grant execute on function private.is_staff() to api_user;

-- One row per business: numbers and dates only. No client names, invoice numbers, amounts, emails or error texts.
create or replace function private.ops_summary()
returns table (
  business_id uuid, business_name text, members int, invoices int, open_invoices int, open_drafts int,
  sent_7d int, blocked_7d int, failed_or_unknown_7d int, failed_imports_7d int, payments_fresh_on date,
  sending_enabled boolean, last_daily_run timestamptz, last_daily_ok boolean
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
    (select (j.summary->>'failed')::int = 0 from public.job_runs j where j.business_id = b.id order by j.started_at desc limit 1)
  from public.businesses b
  order by b.name;
end $$;
revoke all on function private.ops_summary() from public;
grant execute on function private.ops_summary() to api_user;

-- The daily job's name is now allowed on the queue (a person's "Run daily job now" runs it directly instead).
create or replace function private.job_enqueue(p_name text, p_payload jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id(); body jsonb;
begin
  if p_name not in ('noop') then
    raise exception 'Unknown job type: %', p_name using errcode = '22023';
  end if;
  if octet_length(coalesce(p_payload, '{}'::jsonb)::text) > 8192 then
    raise exception 'Job payload too large' using errcode = '22023';
  end if;
  body := coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('business_id', biz);
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', body)) into id;
  return id;
end $$;
revoke all on function private.job_enqueue(text, jsonb) from public;
grant execute on function private.job_enqueue(text, jsonb) to api_user;

-- A reply can be about the client as a whole (opt-out, a question): then it names the client and no invoices.
-- Every invoice it does name must still belong to the same business.
create or replace function private.response_invoices_belong() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if (cardinality(new.invoice_ids) = 0 and new.customer_id is null) or exists (
       select 1 from unnest(new.invoice_ids) as x(id)
       where not exists (select 1 from public.invoices i where i.id = x.id and i.business_id = new.business_id)) then
    raise exception 'Invoice not found' using errcode = '23503';
  end if;
  if new.customer_id is not null and not exists (
       select 1 from public.customers c where c.id = new.customer_id and c.business_id = new.business_id) then
    raise exception 'Client not found' using errcode = '23503';
  end if;
  return new;
end $$;
