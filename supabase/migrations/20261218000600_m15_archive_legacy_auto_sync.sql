-- M15 follow-up (2026-12-18): archive pending hourly accounting_sync jobs left by the retired
-- `nochase-books-sync` cron. The daily morning sync and direct manual Sync now are not queue targets here.
--
-- Preconditions: migration 20261218000500 has removed the hourly cron; the existing once-daily
-- `nochase-daily` schedule remains installed. This helper is intentionally rerunnable: archived rows
-- leave the active queue, so later calls can only pick up legacy jobs that were previously leased or
-- protected by a running sync. Run it again after those syncs finish.

create or replace function private.archive_legacy_auto_sync_jobs()
returns int
language plpgsql security definer set search_path = '' as
$$
declare
  v_job record;
  v_hourly_count int;
  v_daily_count int;
  v_archived int := 0;
begin
  select count(*)::int into v_hourly_count
    from cron.job
   where jobname = 'nochase-books-sync'
      or command like '%private.enqueue_auto_sync%';
  if v_hourly_count <> 0 then
    raise exception 'Hourly books sync is still scheduled; unschedule it before archiving legacy jobs';
  end if;

  -- Unscheduling prevents future starts, but does not stop a cron invocation that already began.
  -- Wait for any such enqueue call to finish so it cannot add a legacy job after this cleanup pass.
  if exists (
    select 1 from cron.job_run_details d
     where d.command like '%private.enqueue_auto_sync%'
       and d.status = 'running'
  ) then
    raise exception 'A retired hourly enqueue is still running; rerun cleanup after it finishes';
  end if;

  select count(*)::int into v_daily_count
    from cron.job where jobname = 'nochase-daily' and schedule = '30 1 * * *';
  if v_daily_count <> 1 then
    raise exception 'Expected exactly one existing daily books and reminder schedule (nochase-daily, 30 1 * * *)';
  end if;

  -- q.vt <= now() means the message is visible and not currently leased. FOR UPDATE SKIP LOCKED
  -- closes the race with pgmq.read: an active worker's row is left alone even if it becomes due
  -- while this cleanup is running. Any running sync also protects that business's queued auto jobs.
  for v_job in
    select q.msg_id
      from pgmq.q_nochase_jobs q
     where q.message->>'name' = 'accounting_sync'
       and q.message->'payload'->>'trigger' = 'auto'
       and q.vt <= now()
       and not exists (
         select 1 from public.sync_runs r
          where r.business_id::text = q.message->>'business_id'
            and r.status = 'running'
       )
     order by q.msg_id
     for update of q skip locked
  loop
    -- Archive rather than delete: preserve the queue record in pgmq's archive table.
    if pgmq.archive('nochase_jobs', v_job.msg_id) then
      v_archived := v_archived + 1;
    end if;
  end loop;

  return v_archived;
end $$;

revoke all on function private.archive_legacy_auto_sync_jobs() from public, anon, authenticated, api_user, nochase_api;

-- Apply the targeted cleanup once as part of this migration. An operator can call the same
-- owner-only helper again after protected/leased legacy jobs have finished.
do $$
begin
  perform private.archive_legacy_auto_sync_jobs();
end $$;
