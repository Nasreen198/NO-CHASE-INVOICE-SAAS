-- Milestone 12 (D79, Nasreen 2026-12-10; Razeen to confirm): push approved payments to Xero.
-- Every push is prepared by a person, approved by an Admin, and sent by a job; nothing is ever pushed automatically.
-- Both switches are off by default: the server flag ACCOUNTING_PUSH_ENABLED and accounting_connections.push_enabled.
-- Plan: docs/implementation/milestone-12-xero-two-way-sync/milestone.md (sections 4.2 to 4.6).

-- ---------- push settings on the connection (Admin writes, through the API) ----------
alter table public.accounting_connections
  add column push_enabled boolean not null default false,
  add column push_connected_account_id text unique check (push_connected_account_id is null or length(push_connected_account_id) between 1 and 200),
  add column push_pending_account_id text unique check (push_pending_account_id is null or length(push_pending_account_id) between 1 and 200),
  add column push_status text not null default 'none' check (push_status in ('none', 'pending', 'connected', 'failed')),
  add column push_account_id text check (push_account_id is null or length(push_account_id) between 1 and 100),
  add column push_account_name text check (push_account_name is null or length(push_account_name) <= 200),
  add column push_account_currency char(3) check (push_account_currency is null or push_account_currency ~ '^[A-Z]{3}$'),
  add column push_enabled_by uuid references auth.users (id),
  add column push_enabled_at timestamptz,
  -- switched on only with a write connection and a bank account (the job also checks push_status = 'connected')
  add constraint push_needs_connection_and_account check (not push_enabled or (push_connected_account_id is not null and push_account_id is not null));
-- signed-in users see the push status and the account's name, never Composio's ids (as V11-A12)
grant select (push_enabled, push_status, push_account_name, push_account_currency, push_enabled_at) on public.accounting_connections to authenticated;

-- ---------- one row per payment to push ----------
create table public.accounting_push_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  provider text not null check (provider = 'xero'),
  org_id text not null check (length(org_id) between 1 and 100),          -- the Xero organisation when prepared
  kind text not null default 'payment' check (kind = 'payment'),
  code text not null check (code ~ '^[A-Z0-9]{8}$'),                      -- "NoChase P-<code>" in Xero's Reference
  payment_id uuid not null references public.payments (id),
  invoice_id uuid not null references public.invoices (id),
  external_invoice_id text not null check (length(external_invoice_id) between 1 and 100),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  currency_exponent smallint not null check (currency_exponent in (0, 2, 3)),
  paid_on date not null,
  reference text check (reference is null or length(reference) <= 200),
  seen_amount_due_minor bigint,                                           -- Xero when prepared
  seen_amount_paid_minor bigint,
  seen_updated_utc text check (seen_updated_utc is null or length(seen_updated_utc) <= 60),
  status text not null default 'waiting_approval' check (status in
    ('waiting_approval', 'approved', 'sending', 'sent', 'failed', 'blocked', 'unknown', 'cancelled')),
  prepared_by uuid not null references auth.users (id),
  prepared_at timestamptz not null default now(),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  sends int not null default 0 check (sends between 0 and 10),           -- create calls made (any send means "may exist in Xero")
  last_send_at timestamptz,
  next_attempt_at timestamptz,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) <= 128),
  key_first_used_at timestamptz,
  external_id text check (external_id is null or length(external_id) <= 100),        -- Xero PaymentID
  match_external_id text check (match_external_id is null or length(match_external_id) <= 100), -- a Xero payment that may be this one
  last_error text check (last_error is null or length(last_error) <= 300),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (business_id, code),
  check (status <> 'approved' or approved_by is not null),
  check (status <> 'sent' or external_id is not null)
);
-- a NoChase payment is pushed at most once (a cancelled row never reached Xero, see the guard below)
create unique index push_one_per_payment on public.accounting_push_items (business_id, payment_id) where status <> 'cancelled';
create unique index push_one_external on public.accounting_push_items (business_id, external_id) where external_id is not null;
create index push_due on public.accounting_push_items (business_id, next_attempt_at) where status in ('approved', 'unknown', 'sending');
create index push_by_invoice on public.accounting_push_items (business_id, invoice_id);

create or replace function private.push_payment_matches() returns trigger
  language plpgsql set search_path = '' as $$
declare p record;
begin
  select business_id, invoice_id, amount_minor, currency, kind::text as kind into p from public.payments where id = new.payment_id;
  if p is null or p.business_id <> new.business_id or p.invoice_id <> new.invoice_id or p.amount_minor <> new.amount_minor
     or p.currency <> new.currency or p.kind <> 'payment' then
    raise exception 'The push must match its payment' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.push_payment_matches() from public, anon, authenticated;
create trigger push_payment_matches before insert on public.accounting_push_items
  for each row execute function private.push_payment_matches();

alter table public.accounting_push_items enable row level security;
revoke all on public.accounting_push_items from anon, authenticated, api_user;
create policy "members read own rows" on public.accounting_push_items for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: prepare as yourself" on public.accounting_push_items for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and prepared_by = (select private.current_user_id()) and status = 'waiting_approval' and sends = 0);
create policy "api: members update own rows" on public.accounting_push_items for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
grant select on public.accounting_push_items to authenticated;
grant select, insert on public.accounting_push_items to api_user;
-- what was prepared (payment, amount, invoice, code) can't change afterwards; the picture of Xero (seen_*) is taken
-- again when an Admin retries a blocked push, so the new approval is about Xero as it is then
grant update (seen_amount_due_minor, seen_amount_paid_minor, seen_updated_utc, status, approved_by, approved_at, sends, last_send_at, next_attempt_at, idempotency_key, key_first_used_at,
              external_id, match_external_id, last_error, updated_at, finished_at) on public.accounting_push_items to api_user;

-- Allowed status changes (the API keeps the same rules; this repeats them so a bug in one route can't break them).
create or replace function private.push_items_guard() returns trigger
  language plpgsql set search_path = '' as $$
declare f text := old.status; t text := new.status;
begin
  new.updated_at := now();
  if f = t then
    if f in ('sent', 'cancelled') and (new.external_id is distinct from old.external_id) then
      raise exception 'a finished push can''t change' using errcode = '42501';
    end if;
    return new;
  end if;
  -- only an Admin approves, as themself (decision D79 #3)
  if f = 'waiting_approval' and t = 'approved' then
    if (select private.my_role()) <> 'admin' or new.approved_by is distinct from (select private.current_user_id()) then
      raise exception 'only an Admin approves a push, as themself' using errcode = '42501';
    end if;
    return new;
  end if;
  -- a push that may exist in Xero is never cancelled (D79 plan 4.4, guard 5)
  if t = 'cancelled' then
    if old.sends > 0 or f not in ('waiting_approval', 'approved', 'blocked', 'failed') then
      raise exception 'a push that was sent (or may have been) can''t be cancelled' using errcode = '42501';
    end if;
    return new;
  end if;
  -- Retry: back to approval, by an Admin; the approval starts again
  if f in ('failed', 'blocked') and t = 'waiting_approval' then
    if (select private.my_role()) <> 'admin' or new.approved_by is not null then
      raise exception 'a retry needs a new approval' using errcode = '42501';
    end if;
    return new;
  end if;
  if (f = 'waiting_approval' and t = 'blocked')
     or (f in ('approved', 'unknown') and t = 'sending')
     or (f = 'sending' and t in ('approved', 'unknown', 'sent', 'failed', 'blocked'))
     or (f in ('approved', 'unknown') and t in ('blocked', 'failed'))
     or (f = 'blocked' and t = 'sent') then -- "Mark as already in Xero" links an existing Xero payment
    return new;
  end if;
  raise exception 'push status can''t change from % to %', f, t using errcode = '42501';
end $$;
revoke execute on function private.push_items_guard() from public, anon, authenticated;
create trigger push_items_guard before update on public.accounting_push_items
  for each row when (current_user = 'api_user') execute function private.push_items_guard();

-- ---------- every call to Xero for a push: append-only ----------
create table public.accounting_push_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  item_id uuid not null references public.accounting_push_items (id) on delete cascade,
  at timestamptz not null default now(),
  step text not null check (step in ('check', 'lookup', 'send')),
  idempotency_key text check (idempotency_key is null or length(idempotency_key) <= 128),
  http_status int,
  outcome text not null check (outcome in ('ok', 'refused', 'rate_limited', 'auth', 'no_answer', 'conflict', 'duplicate_found', 'not_found')),
  detail text check (detail is null or length(detail) <= 300),
  min_remaining int,
  day_remaining int
);
create index push_attempts_item on public.accounting_push_attempts (item_id, at);
alter table public.accounting_push_attempts enable row level security;
revoke all on public.accounting_push_attempts from anon, authenticated, api_user;
create policy "members read own rows" on public.accounting_push_attempts for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.accounting_push_attempts for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and exists (select 1 from public.accounting_push_items i where i.id = item_id and i.business_id = business_id));
grant select on public.accounting_push_attempts to authenticated;
grant select, insert on public.accounting_push_attempts to api_user;
-- (no update or delete for anyone through the API: the record of what was sent stays as it was)

-- ---------- the push job: queued by a person's approval (or a retry), never on a schedule of its own ----------
create or replace function private.job_enqueue(p_name text, p_payload jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id(); body jsonb;
begin
  if p_name not in ('noop', 'accounting_push') then
    raise exception 'Unknown job type: %', p_name using errcode = '22023';
  end if;
  if octet_length(coalesce(p_payload, '{}'::jsonb)::text) > 8192 then
    raise exception 'Job payload too large' using errcode = '22023';
  end if;
  body := coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('business_id', biz);
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', body)) into id;
  return id;
end $$;
revoke all on function private.job_enqueue(text, jsonb) from public;
grant execute on function private.job_enqueue(text, jsonb) to api_user;

-- the push job queues its own next try (after Retry-After or a back-off): 'accounting_push' only, at most an hour ahead
create or replace function private.job_enqueue_later(p_name text, p_delay_seconds int)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id();
begin
  if p_name <> 'accounting_push' then raise exception 'Unknown job type: %', p_name using errcode = '22023'; end if;
  if biz is null then raise exception 'No business' using errcode = '42501'; end if;
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', jsonb_build_object('business_id', biz)),
                   greatest(0, least(coalesce(p_delay_seconds, 0), 3600))) into id;
  return id;
end $$;
revoke all on function private.job_enqueue_later(text, int) from public;
grant execute on function private.job_enqueue_later(text, int) to api_user;

-- ---------- push follows the read connection: another organisation, or disconnected, switches push off ----------
create or replace function private.push_follows_connection() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if new.status = 'disconnected' or new.org_id is distinct from old.org_id then
    new.push_enabled := false;
    if new.push_status = 'connected' then new.push_status := 'failed'; end if; -- the write access must be set up again
  end if;
  return new;
end $$;
revoke execute on function private.push_follows_connection() from public, anon, authenticated;
create trigger push_follows_connection before update on public.accounting_connections
  for each row execute function private.push_follows_connection();
