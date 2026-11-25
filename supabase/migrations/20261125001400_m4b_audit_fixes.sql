-- Milestone 4b audit fixes (V4b-xx). Migration 1300 stays unchanged (already applied to the test project).

-- V4b-04: pg_net is open to every role by default on Supabase. App roles must not make outbound web requests from
-- the database or read its request/response tables (the job secret sits in a queued request's headers briefly).
-- Only the owner (pg_cron via private.jobs_tick) uses it.
revoke all on all functions in schema net from public, anon, authenticated, api_user, nochase_api;
revoke all on all tables in schema net from public, anon, authenticated, api_user, nochase_api;
revoke usage on schema net from public, anon, authenticated, api_user, nochase_api;

-- V4b-02: a job whose worker dies (CPU/time limit, crash) never reaches job_failed, so it would be retried forever.
-- Claiming now first retires anything already read p_max_attempts times into job_failures.
-- V4b-01: claims are made one job at a time by the worker (jobs.ts), so a long batch can't outlive the visibility timeout.
create or replace function private.job_claim(p_qty int, p_vt_seconds int)
returns table (msg_id bigint, read_ct int, name text, payload jsonb)
language plpgsql security definer set search_path = '' as
$$
declare m record;
begin
  for m in select q.msg_id, q.read_ct, q.message from pgmq.q_nochase_jobs q where q.vt <= now() and q.read_ct >= 3 loop
    insert into private.job_failures (msg_id, name, payload, attempts, error)
    values (m.msg_id, coalesce(m.message->>'name', '?'), coalesce(m.message->'payload', '{}'::jsonb), m.read_ct,
            'Stopped after repeated attempts without finishing (worker limit or crash)');
    perform pgmq.archive('nochase_jobs', m.msg_id);
  end loop;
  return query
    select r.msg_id, r.read_ct, r.message->>'name', coalesce(r.message->'payload', '{}'::jsonb)
      from pgmq.read('nochase_jobs', greatest(1, least(p_vt_seconds, 900)), greatest(1, least(p_qty, 50))) r;
end $$;
revoke all on function private.job_claim(int, int) from public;
grant execute on function private.job_claim(int, int) to nochase_api;

-- V4b-06: every job is stamped with the business that queued it (from the signed-in user), so handlers in M5/M6
-- always know which tenant they act for; a payload can't choose another business.
create or replace function private.job_enqueue(p_name text, p_payload jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id();
begin
  if p_name not in ('noop') then
    raise exception 'Unknown job type: %', p_name using errcode = '22023';
  end if;
  if octet_length(coalesce(p_payload, '{}'::jsonb)::text) > 8192 then
    raise exception 'Job payload too large' using errcode = '22023';
  end if;
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', coalesce(p_payload, '{}'::jsonb))) into id;
  return id;
end $$;
revoke all on function private.job_enqueue(text, jsonb) from public;
grant execute on function private.job_enqueue(text, jsonb) to api_user;

-- V4b-05: keep finished jobs (and pg_cron's run log) for 14 days only: payloads may hold customer data from M5 on.
create or replace function private.jobs_cleanup()
returns void
language sql security definer set search_path = '' as
$$
  delete from pgmq.a_nochase_jobs where archived_at < now() - interval '14 days';
  delete from cron.job_run_details where end_time < now() - interval '14 days';
  delete from private.job_failures where failed_at < now() - interval '90 days';
$$;
revoke all on function private.jobs_cleanup() from public;

select cron.schedule('nochase-jobs-cleanup', '17 3 * * *', $$select private.jobs_cleanup()$$)
 where not exists (select 1 from cron.job where jobname = 'nochase-jobs-cleanup');
