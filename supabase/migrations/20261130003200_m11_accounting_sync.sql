-- Milestone 11 (D69): accounting sync through Composio, QuickBooks first. READ ONLY: NoChase never writes to the books.
-- One accounting tool per business. Synced invoices and payments go into the existing tables, so every rule
-- (balances, settling, promises, holds, reminders) works the same as for imported invoices.

-- ---------- the connection (one per business; Admin writes) ----------
create table public.accounting_connections (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  provider text not null check (provider in ('quickbooks', 'xero', 'zoho_books')),
  connected_account_id text not null check (length(connected_account_id) between 1 and 200),
  pending_account_id text check (pending_account_id is null or length(pending_account_id) between 1 and 200),
  org_name text check (org_name is null or length(org_name) <= 200),
  status text not null check (status in ('pending', 'connected', 'failed', 'disconnected')),
  connected_by uuid references auth.users (id),
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  unique (connected_account_id),
  unique (pending_account_id)
);
alter table public.accounting_connections enable row level security;
revoke all on public.accounting_connections from anon, authenticated, api_user;
create policy "members read own rows" on public.accounting_connections for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: admins write own rows" on public.accounting_connections for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin');
create policy "api: admins update own rows" on public.accounting_connections for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin')
  with check (business_id = (select private.my_business_id()));
grant select on public.accounting_connections to authenticated;
grant select, insert, update on public.accounting_connections to api_user;

-- ---------- sync runs (Admin and Accounts team start them; the daily job acts as the earliest Admin) ----------
create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  provider text not null check (provider in ('quickbooks', 'xero', 'zoho_books')),
  trigger text not null check (trigger in ('daily', 'manual')),
  status text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  started_by uuid references auth.users (id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  since timestamptz,                                   -- changes since this time were asked for
  customers_added int not null default 0 check (customers_added >= 0),
  invoices_added int not null default 0 check (invoices_added >= 0),
  invoices_updated int not null default 0 check (invoices_updated >= 0),
  invoices_voided int not null default 0 check (invoices_voided >= 0),
  payments_recorded int not null default 0 check (payments_recorded >= 0),
  -- [{kind, ref, reason}] : invoice numbers / the tool's ids and a reason only (no amounts, no contact data)
  problems jsonb not null default '[]'::jsonb check (jsonb_typeof(problems) = 'array' and jsonb_array_length(problems) <= 200),
  error text check (error is null or length(error) <= 300)
);
create unique index sync_runs_one_running on public.sync_runs (business_id) where status = 'running';
create index sync_runs_recent on public.sync_runs (business_id, started_at desc);
alter table public.sync_runs enable row level security;
revoke all on public.sync_runs from anon, authenticated, api_user;
create policy "members read own rows" on public.sync_runs for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members write own rows" on public.sync_runs for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
create policy "api: members update own rows" on public.sync_runs for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
grant select on public.sync_runs to authenticated;
grant select, insert, update on public.sync_runs to api_user;

-- ---------- links to the accounting tool ----------
alter type public.invoice_source add value if not exists 'sync';
alter table public.invoices
  add column external_provider text check (external_provider is null or external_provider in ('quickbooks', 'xero', 'zoho_books')),
  add column external_id text check (external_id is null or length(external_id) between 1 and 100),
  add constraint invoices_external_pair check ((external_provider is null) = (external_id is null));
create unique index invoices_external_once on public.invoices (business_id, external_provider, external_id) where external_id is not null;

alter table public.customers
  add column external_provider text check (external_provider is null or external_provider in ('quickbooks', 'xero', 'zoho_books')),
  add column external_id text check (external_id is null or length(external_id) between 1 and 100),
  add constraint customers_external_pair check ((external_provider is null) = (external_id is null));
create unique index customers_external_once on public.customers (business_id, external_provider, external_id) where external_id is not null;

alter table public.payments drop constraint if exists payments_source_check;
alter table public.payments add constraint payments_source_check check (source in ('csv', 'manual', 'sync'));

-- ---------- the nightly sync: queued just before each business's daily check ----------
create or replace function private.enqueue_daily_jobs()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  perform private.enqueue_fx_refresh();
  -- the books first, so the daily check sees today's payments (D69 #3)
  for b in select a.business_id from public.accounting_connections a where a.status = 'connected' loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'accounting_sync', 'business_id', b.business_id,
      'payload', jsonb_build_object('business_id', b.business_id)));
  end loop;
  for b in select id from public.businesses loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'daily', 'business_id', b.id,
      'payload', jsonb_build_object('business_id', b.id, 'trigger', 'schedule')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_daily_jobs() from public;
