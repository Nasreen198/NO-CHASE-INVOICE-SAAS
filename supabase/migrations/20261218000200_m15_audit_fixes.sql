-- M15 audit fixes (V15-01, V15-04, V15-08, V15-09). A NEW file; 20261218000100 is applied to TEST and stays as it is.

-- V15-01: a send stuck in "pending" (the sender's request stopped part-way) can be marked "unknown" by any Admin or Member
-- of the business after 10 minutes, not only by the person who started it (who may have left).
drop policy if exists "api: the sender completes own rows" on public.invoice_sends;
create policy "api: the sender completes own rows" on public.invoice_sends for update to api_user
  using (business_id = (select private.my_business_id())
         and (sent_by = (select auth.uid())
              or (result = 'pending' and created_at < now() - interval '10 minutes' and (select private.my_role()) in ('admin', 'member'))))
  with check (business_id = (select private.my_business_id()));

-- V15-04: a run left "running" by a stopped worker doesn't block the 15-minute sync (runSync marks it failed after 30 minutes).
-- V15-08: nothing is queued while a sync for the business is already waiting in the queue.
-- V15-09: the latest good run per business, tool AND company is kept ("since" is read per company); failed automatic runs
--         older than 2 days are removed too.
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
                        and ((r.status = 'running' and r.started_at > now() - interval '30 minutes') or r.started_at > now() - interval '14 minutes'))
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
