-- Milestone 4b (decision D42): background jobs move from pg-boss to Supabase's own pgmq queue + pg_cron.
-- Jobs live in Postgres, run once, retry on failure (3 reads), and failures are kept for a person to see.
-- The API never touches the queue tables directly: only the SECURITY DEFINER functions below, each granted
-- to exactly one role. anon / authenticated / api_user get nothing else.

create extension if not exists pgmq;
create extension if not exists pg_net;
create extension if not exists pg_cron;

select pgmq.create('nochase_jobs')
 where not exists (select 1 from pgmq.list_queues() where queue_name = 'nochase_jobs');

-- The queue schema is not for app roles (the Data API doesn't expose it either).
revoke all on schema pgmq from public, anon, authenticated, api_user;
revoke all on all tables in schema pgmq from public, anon, authenticated, api_user;
revoke all on all functions in schema pgmq from public, anon, authenticated, api_user;

-- Jobs that failed every retry, for a person to look at (shown in the audit/ops view later).
create table if not exists private.job_failures (
  id bigint generated always as identity primary key,
  msg_id bigint not null,
  name text not null,
  payload jsonb not null default '{}'::jsonb,
  attempts int not null,
  error text not null,
  failed_at timestamptz not null default now()
);
revoke all on private.job_failures from public, anon, authenticated, api_user;

-- Names the API may queue. New job types are added here in their own migration (M5 sending, M6 daily job).
create or replace function private.job_enqueue(p_name text, p_payload jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint;
begin
  if p_name not in ('noop') then
    raise exception 'Unknown job type: %', p_name using errcode = '22023';
  end if;
  if octet_length(coalesce(p_payload, '{}'::jsonb)::text) > 8192 then
    raise exception 'Job payload too large' using errcode = '22023';
  end if;
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'payload', coalesce(p_payload, '{}'::jsonb))) into id;
  return id;
end $$;
revoke all on function private.job_enqueue(text, jsonb) from public;
grant execute on function private.job_enqueue(text, jsonb) to api_user;

-- The worker (the API's own nochase_api login, outside any user's session) claims, finishes and fails jobs.
create or replace function private.job_claim(p_qty int, p_vt_seconds int)
returns table (msg_id bigint, read_ct int, name text, payload jsonb)
language sql security definer set search_path = '' as
$$
  select m.msg_id, m.read_ct, m.message->>'name', coalesce(m.message->'payload', '{}'::jsonb)
    from pgmq.read('nochase_jobs', greatest(1, least(p_vt_seconds, 900)), greatest(1, least(p_qty, 50))) m
$$;

create or replace function private.job_done(p_msg_id bigint)
returns boolean
language sql security definer set search_path = '' as
$$ select pgmq.archive('nochase_jobs', p_msg_id) $$;

-- A failed attempt: after the 3rd read the job is archived and recorded in job_failures;
-- before that it becomes visible again when its visibility timeout ends (a retry).
create or replace function private.job_failed(p_msg_id bigint, p_error text, p_max_attempts int default 3)
returns text
language plpgsql security definer set search_path = '' as
$$
declare m record;
begin
  select q.msg_id, q.read_ct, q.message into m from pgmq.q_nochase_jobs q where q.msg_id = p_msg_id;
  if not found then return 'gone'; end if;
  if m.read_ct >= p_max_attempts then
    insert into private.job_failures (msg_id, name, payload, attempts, error)
    values (m.msg_id, coalesce(m.message->>'name', '?'), coalesce(m.message->'payload', '{}'::jsonb), m.read_ct, left(coalesce(p_error, ''), 2000));
    perform pgmq.archive('nochase_jobs', p_msg_id);
    return 'failed';
  end if;
  return 'retry';
end $$;

revoke all on function private.job_claim(int, int), private.job_done(bigint), private.job_failed(bigint, text, int) from public;
grant usage on schema private to nochase_api;
grant execute on function private.job_claim(int, int), private.job_done(bigint), private.job_failed(bigint, text, int) to nochase_api;

-- Every minute, pg_cron asks the API to run due jobs (POST <api>/jobs/run with a shared secret).
-- The address and the secret live in Supabase Vault (set once per project by Nasreen, never in git):
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/api/jobs/run', 'nochase_jobs_url');
--   select vault.create_secret('<long random secret, same as the function secret JOBS_SECRET>', 'nochase_jobs_secret');
-- Until both exist, the tick does nothing (no errors every minute).
create or replace function private.jobs_tick()
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare u text; s text;
begin
  if not exists (select 1 from pgmq.q_nochase_jobs where vt <= now()) then return null; end if; -- nothing due
  select decrypted_secret into u from vault.decrypted_secrets where name = 'nochase_jobs_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'nochase_jobs_secret';
  if u is null or s is null then return null; end if;
  return net.http_post(url := u, body := '{}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'x-nochase-job-secret', s),
    timeout_milliseconds := 60000);
end $$;
revoke all on function private.jobs_tick() from public;

select cron.schedule('nochase-jobs-tick', '* * * * *', $$select private.jobs_tick()$$)
 where not exists (select 1 from cron.job where jobname = 'nochase-jobs-tick');
