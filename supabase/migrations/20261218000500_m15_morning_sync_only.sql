-- M15 product direction (2026-12-18): one automatic books sync each morning, before the daily check.
-- The original 01:30 UTC daily job already syncs invoices and payments. Remove the additional hourly schedule,
-- and keep the daily enqueue bounded when a sync is already queued, running, or recently failed.

do $migration$
declare scheduled record;
begin
  -- Remove the hourly schedule, any duplicate daily name, and any other cron entry that
  -- invokes this daily enqueuer. None of these calls terminate a job already in progress.
  for scheduled in
    select jobid from cron.job
     where jobname in ('nochase-books-sync', 'nochase-daily')
        or command like '%private.enqueue_auto_sync%'
        or command like '%private.enqueue_daily_jobs%'
  loop
    perform cron.unschedule(scheduled.jobid);
  end loop;
  perform cron.schedule('nochase-daily', '30 1 * * *', 'select private.enqueue_daily_jobs()');
end $migration$;

create or replace function private.enqueue_daily_jobs()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  perform private.enqueue_fx_refresh();

  -- Sync invoices and payments before the daily reminder check. A queued message (including one currently
  -- leased by a worker), a fresh running row, or a recent latest failure suppresses another sync job.
  for b in
    select a.business_id
      from public.accounting_connections a
     where a.status = 'connected' and a.org_id is not null
  loop
    -- Serialize concurrent invocations of this enqueue function for each business.
    perform pg_advisory_xact_lock(hashtextextended(b.business_id::text, 1500));
    if not exists (
         select 1 from public.sync_runs r
          where r.business_id = b.business_id and r.status = 'running' and r.started_at > now() - interval '30 minutes'
       ) and not exists (
         select 1 from public.sync_runs latest
          where latest.id = (
            select r.id from public.sync_runs r
             where r.business_id = b.business_id
             order by r.started_at desc limit 1
          )
            and latest.status = 'failed' and latest.started_at > now() - interval '24 hours'
       ) and not exists (
         -- Also suppress a second invocation after the first job has already left the queue.
         select 1 from public.sync_runs today
          where today.business_id = b.business_id
            and today.started_at >= ((date_trunc('day', now() at time zone 'UTC') + interval '90 minutes') at time zone 'UTC')
       ) and not exists (
         select 1 from pgmq.q_nochase_jobs q
          where q.message->>'name' = 'accounting_sync'
            and q.message->>'business_id' = b.business_id::text
       ) then
      perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'accounting_sync', 'business_id', b.business_id,
        'payload', jsonb_build_object('business_id', b.business_id)));
    end if;
  end loop;

  -- Preserve the established daily-check schedule and behavior for every business.
  for b in select id from public.businesses loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'daily', 'business_id', b.id,
      'payload', jsonb_build_object('business_id', b.id, 'trigger', 'schedule')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_daily_jobs() from public;

-- Keep the old hourly entry point harmless if an overlooked caller remains. The cron was
-- unscheduled above; only the morning enqueue below is allowed to create automatic sync jobs.
create or replace function private.enqueue_auto_sync()
returns int
language plpgsql security definer set search_path = '' as
$$
begin
  return 0;
end $$;
revoke all on function private.enqueue_auto_sync() from public, anon, authenticated, api_user, nochase_api;
