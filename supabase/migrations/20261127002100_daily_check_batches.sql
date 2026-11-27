-- Milestone 6 rollout fix (validation-report V6-08-R): the daily check runs in batches of clients, one short job each,
-- so no single request goes over the Edge Function's CPU limit (a 1,000-invoice business hit it: error 546).
-- Each batch is saved on its own and queues the next one through this function.

-- Queue the next batch of a daily check run. Called inside the batch's own transaction (so the next batch is queued
-- only if this one is saved), as the business's Admin (a person's "Run it now", or the scheduled run acting as the
-- earliest Admin). Only for an unfinished run of the caller's own business.
create or replace function private.daily_continue(p_run uuid, p_after uuid)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); trig text; id bigint;
begin
  if biz is null or private.my_role() <> 'admin' then raise exception 'Only an Admin can run the daily check' using errcode = '42501'; end if;
  select j.trigger into trig from public.job_runs j where j.id = p_run and j.business_id = biz and j.finished_at is null;
  if trig is null then raise exception 'No unfinished daily check run' using errcode = 'P0002'; end if;
  select pgmq.send('nochase_jobs', jsonb_build_object('name', 'daily', 'business_id', biz,
    'payload', jsonb_build_object('business_id', biz, 'trigger', trig, 'run_id', p_run, 'after', p_after))) into id;
  return id;
end $$;
revoke all on function private.daily_continue(uuid, uuid) from public;
grant execute on function private.daily_continue(uuid, uuid) to api_user;
