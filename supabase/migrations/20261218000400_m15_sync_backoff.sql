-- M15: failed automatic syncs back off for 24 hours. This migration is applied before 00500
-- replaces the hourly enqueue path with the morning-only schedule.

create or replace function private.enqueue_auto_sync()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  for b in
    select a.business_id from public.accounting_connections a
     where a.status = 'connected' and a.org_id is not null
       and not exists (select 1 from public.sync_runs r where r.business_id = a.business_id
                        and ((r.status = 'running' and r.started_at > now() - interval '30 minutes') or r.started_at > now() - interval '55 minutes'))
       and coalesce((select r.status <> 'failed' or r.started_at < now() - interval '24 hours' from public.sync_runs r
                       where r.business_id = a.business_id order by r.started_at desc limit 1), true)
       and not exists (select 1 from pgmq.q_nochase_jobs q where q.message->>'name' = 'accounting_sync'
                        and q.message->>'business_id' = a.business_id::text)
  loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'accounting_sync', 'business_id', b.business_id,
      'payload', jsonb_build_object('business_id', b.business_id, 'trigger', 'auto')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_auto_sync() from public;
