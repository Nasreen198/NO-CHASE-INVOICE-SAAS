-- M15 (D89, approved in chat on 2026-12-17): send an invoice to the client from NoChase, and sync the books every
-- 15 minutes. A NEW file; earlier migrations are applied and stay as they are. TEST project first; the demo project
-- only after the tests pass and the Green Gate.

-- ---------- 1. one row per attempt to send an invoice (email with the PDF, or the PDF on WhatsApp) ----------
-- Same exactly-once rule as reminders (M5): the row exists BEFORE the provider is called, under a unique key, and a
-- replay finds it and sends nothing. "unknown" = the provider may have sent it; never treated as "not sent".
create table public.invoice_sends (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null,
  channel public.channel not null,
  provider text not null check (provider in ('resend', 'meta', 'kapso', 'fake', 'simulation')),
  recipient text not null check (length(recipient) <= 254),
  subject text check (subject is null or length(subject) <= 300),
  body text not null check (length(body) <= 4000),
  content_hash text not null,
  idempotency_key text not null unique,
  result text not null check (result in ('pending', 'sent', 'failed', 'unknown')),
  provider_message_id text,
  error text check (error is null or length(error) <= 500),
  sent_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (business_id, invoice_id) references public.invoices (business_id, id) on delete cascade
);
create index invoice_sends_invoice_idx on public.invoice_sends (business_id, invoice_id, created_at desc);
create index invoice_sends_day_idx on public.invoice_sends (created_at) where result in ('sent', 'pending');
alter table public.invoice_sends enable row level security;
revoke all on public.invoice_sends from anon, authenticated, api_user;
create policy "members read own rows" on public.invoice_sends for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.invoice_sends for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and sent_by = (select auth.uid()));
-- only an open attempt is completed, and only by the person who started it
create policy "api: the sender completes own rows" on public.invoice_sends for update to api_user
  using (business_id = (select private.my_business_id()) and sent_by = (select auth.uid()))
  with check (business_id = (select private.my_business_id()) and sent_by = (select auth.uid()));
grant select on public.invoice_sends to authenticated;
grant select, insert, update on public.invoice_sends to api_user;

-- The one daily limit (email and WhatsApp together, M13) counts invoice sends too.
create or replace function private.messages_sent_today()
returns int language sql stable security definer set search_path = '' as
$$
  with d as (select date_trunc('day', now() at time zone 'utc') at time zone 'utc' as t)
  select ((select count(*) from public.deliveries x, d where x.result::text in ('sent', 'pending') and x.attempted_at >= d.t and x.provider <> 'simulation')
        + (select count(*) from public.whatsapp_outbound o, d where o.result in ('sent', 'pending') and o.created_at >= d.t and o.provider <> 'simulation')
        + (select count(*) from public.invoice_sends s, d where s.result in ('sent', 'pending') and s.created_at >= d.t and s.provider <> 'simulation'))::int
$$;

-- ---------- 2. the books every 15 minutes ----------
alter table public.sync_runs drop constraint if exists sync_runs_trigger_check;
alter table public.sync_runs add constraint sync_runs_trigger_check check (trigger in ('daily', 'manual', 'auto'));

-- Queues a light sync for each connected business that has no sync running and none started in the last 14 minutes.
-- Light = only what changed since the last run (If-Modified-Since), about 3 calls when nothing changed.
-- Quiet runs (nothing changed, no problems) older than 2 days are removed, so the history keeps what matters.
create or replace function private.enqueue_auto_sync()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  delete from public.sync_runs
   where trigger = 'auto' and status = 'ok' and started_at < now() - interval '2 days'
     and customers_added = 0 and invoices_added = 0 and invoices_updated = 0 and invoices_voided = 0 and payments_recorded = 0
     and id <> all (array(select distinct on (business_id) id from public.sync_runs where status in ('ok', 'partial') order by business_id, started_at desc));
  for b in
    select a.business_id from public.accounting_connections a
     where a.status = 'connected' and a.org_id is not null
       and not exists (select 1 from public.sync_runs r where r.business_id = a.business_id
                        and (r.status = 'running' or r.started_at > now() - interval '14 minutes'))
  loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'accounting_sync', 'business_id', b.business_id,
      'payload', jsonb_build_object('business_id', b.business_id, 'trigger', 'auto')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_auto_sync() from public;

select cron.schedule('nochase-books-sync', '*/15 * * * *', $$select private.enqueue_auto_sync()$$)
 where not exists (select 1 from cron.job where jobname = 'nochase-books-sync');
