-- M15: the automatic sync runs every HOUR, not every 15 minutes, to stay inside Composio's free plan (about 10,000 tool
-- calls a month; Nasreen 2026-12-17: "use only free plan"). One sync is about 3 calls: about 2,200 a month per project.
-- A NEW file; 0100 and 0200 are applied and stay as they are. TEST project first; the demo project only after the tests pass.

create or replace function private.enqueue_auto_sync()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  delete from public.sync_runs
   where trigger = 'auto' and started_at < now() - interval '2 days'
     and (status = 'failed'
          or (status = 'ok' and customers_added = 0 and invoices_added = 0 and invoices_updated = 0 and invoices_voided = 0 and payments_recorded = 0))
     and id <> all (array(select distinct on (business_id, provider, org_id) id from public.sync_runs
                           where status in ('ok', 'partial') order by business_id, provider, org_id, started_at desc));
  for b in
    select a.business_id from public.accounting_connections a
     where a.status = 'connected' and a.org_id is not null
       and not exists (select 1 from public.sync_runs r where r.business_id = a.business_id
                        and ((r.status = 'running' and r.started_at > now() - interval '30 minutes') or r.started_at > now() - interval '55 minutes'))
       and not exists (select 1 from pgmq.q_nochase_jobs q where q.message->>'name' = 'accounting_sync'
                        and q.message->>'business_id' = a.business_id::text and q.read_ct = 0)
  loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'accounting_sync', 'business_id', b.business_id,
      'payload', jsonb_build_object('business_id', b.business_id, 'trigger', 'auto')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_auto_sync() from public;

-- same job name: pg_cron updates the existing job in place. Minute 7, away from the 01:30 daily run's top of the hour.
select cron.schedule('nochase-books-sync', '7 * * * *', $$select private.enqueue_auto_sync()$$);
