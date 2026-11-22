-- NoChase Milestone 1: foundations schema
-- Source: PRD v2.2 §10 (names per decision D13), architecture.md (security rules).
--
-- Security model
--   * Every table except businesses carries business_id; RLS is enabled on every table.
--   * Role `authenticated` (browser, via PostgREST) can only SELECT rows of its own business.
--   * Role `api_user` (the Fastify API, via `set local role api_user` + JWT claims) may write,
--     with role checks: viewers never write; settings are admin-only.
--   * Views are created WITH (security_invoker = true) so RLS applies through them (audit C1).
--   * Background jobs connect as the database owner (bypasses RLS) and always filter by business_id.

create schema if not exists private;

-- ---------- roles ----------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'api_user') then
    create role api_user nologin noinherit;
  end if;
end $$;
grant api_user to postgres;
grant usage on schema public to api_user;

-- ---------- enums ----------
create type public.member_role as enum ('admin', 'member', 'viewer');
create type public.invoice_lifecycle as enum ('draft', 'open', 'settled', 'void');
create type public.payment_kind as enum ('payment', 'credit_note', 'reversal');
create type public.hold_type as enum ('claimed_paid', 'manual', 'missing_po', 'awaiting_client_approval',
                                      'wrong_contact', 'reopened_needs_review');
create type public.promise_status as enum ('open', 'kept', 'broken', 'cancelled');
create type public.dispute_status as enum ('open', 'resolved_upheld', 'resolved_rejected');
create type public.channel as enum ('email', 'whatsapp');
create type public.reminder_status as enum ('draft', 'blocked', 'approved', 'queued', 'sent', 'failed', 'cancelled');
create type public.delivery_result as enum ('sent', 'failed', 'quota_wait');

-- ---------- tenant root ----------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  time_zone text not null default 'UTC',
  home_currency char(3) not null default 'USD' check (home_currency ~ '^[A-Z]{3}$'),
  reply_to_email text,
  -- settings (FR-22, defaults per D6)
  grace_days int not null default 3 check (grace_days between 0 and 14),
  min_gap_days int not null default 7 check (min_gap_days between 3 and 30),
  claim_check_days int not null default 5 check (claim_check_days between 1 and 20),
  freshness_days int not null default 3 check (freshness_days between 1 and 7),
  escalation_after int not null default 3 check (escalation_after between 1 and 10),
  admin_only_approval boolean not null default false,
  sending_enabled boolean not null default false,          -- kill switch, default OFF
  created_at timestamptz not null default now()
);

create table public.memberships (
  user_id uuid primary key references auth.users (id) on delete cascade,  -- one business per user (MVP)
  business_id uuid not null references public.businesses (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now()
);
create index on public.memberships (business_id);

-- helpers (in a schema the Data API does not expose)
-- current_user_id(): the signed-in user's id from the JWT claims. Same result as auth.uid(), but works for
-- api_user too without access to Supabase's internal auth schema (which differs between local and cloud).
create or replace function private.current_user_id() returns uuid
  language sql stable set search_path = '' as
$$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;

create or replace function private.my_business_id() returns uuid
  language sql stable security definer set search_path = '' as
$$ select business_id from public.memberships where user_id = (select private.current_user_id()) $$;

create or replace function private.my_role() returns public.member_role
  language sql stable security definer set search_path = '' as
$$ select role from public.memberships where user_id = (select private.current_user_id()) $$;

grant usage on schema private to authenticated, api_user;
grant execute on function private.current_user_id(), private.my_business_id(), private.my_role() to authenticated, api_user;

-- ---------- customers and contacts ----------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
create unique index customers_name_per_business on public.customers (business_id, lower(name));

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  name text,
  email text,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  is_billing boolean not null default false,
  preferred_channel public.channel not null default 'email',
  whatsapp_opt_in_at timestamptz,
  whatsapp_opt_in_source text,
  whatsapp_opted_out_at timestamptz,
  opted_out boolean not null default false,
  opted_out_at timestamptz,
  opted_out_reason text,
  created_at timestamptz not null default now()
);
create unique index one_billing_contact on public.contacts (customer_id) where is_billing;

-- ---------- invoices and money ----------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id),
  invoice_number text not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  currency_exponent smallint not null check (currency_exponent in (0, 2, 3)),
  total_minor bigint not null check (total_minor > 0),
  issue_date date,
  due_date date not null,
  po_number text,
  lifecycle public.invoice_lifecycle not null default 'open',
  reminder_count int not null default 0,
  last_reminder_at timestamptz,
  next_action text,
  review_date date,
  assigned_to uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (business_id, invoice_number),
  check (issue_date is null or due_date >= issue_date)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  kind public.payment_kind not null default 'payment',
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  paid_on date not null,
  reference text,
  source text not null check (source in ('csv', 'manual')),
  recorded_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create or replace function private.payment_currency_matches() returns trigger
  language plpgsql set search_path = '' as
$$
declare inv_currency char(3);
begin
  select currency into inv_currency from public.invoices where id = new.invoice_id;
  if new.currency <> inv_currency then
    raise exception 'Payment currency must match invoice currency (%)', inv_currency using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payments_currency_check before insert or update on public.payments
  for each row execute function private.payment_currency_matches();

-- ---------- holds, promises, disputes, responses ----------
create table public.holds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  type public.hold_type not null,
  reason text,
  until_date date,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  released_by uuid references auth.users (id)
);

create table public.promises (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  promised_date date not null,
  channel text,
  status public.promise_status not null default 'open',
  recorded_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create unique index one_open_promise on public.promises (invoice_id) where status = 'open';

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  reason text not null,
  note text,
  status public.dispute_status not null default 'open',
  opened_by uuid references auth.users (id),
  resolved_by uuid references auth.users (id),
  resolution_note text,
  created_at timestamptz not null default now()
);

create table public.customer_responses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_ids uuid[] not null,
  received_on date not null,
  category text not null,
  redacted_text text,
  ai_suggestion jsonb,
  confirmed_by uuid references auth.users (id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- reminders, approvals, deliveries ----------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id),
  channel public.channel not null default 'email',
  recipient text not null,
  subject text,
  body text,
  template_name text,
  template_vars jsonb,
  source text not null default 'template' check (source in ('template', 'ai', 'ai_fallback')),
  facts_snapshot jsonb not null,
  content_hash text not null,
  status public.reminder_status not null default 'draft',
  block_reason text,
  created_at timestamptz not null default now()
);

create table public.reminder_invoices (            -- D13: join table instead of invoice_ids[]
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  primary key (reminder_id, invoice_id)
);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  approved_by uuid not null references auth.users (id),
  approved_at timestamptz not null default now(),
  content_hash text not null,
  expires_at timestamptz not null,
  invalidated_at timestamptz
);
create unique index one_active_approval on public.approvals (reminder_id) where invalidated_at is null;

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  reminder_id uuid not null references public.reminders (id),
  channel public.channel not null,
  provider text not null check (provider in ('resend', 'twilio', 'fake')),
  idempotency_key text not null unique,
  attempted_at timestamptz not null default now(),
  result public.delivery_result not null,
  provider_message_id text,
  delivery_status text,
  error text
);

-- ---------- follow-up tasks, imports, audit, AI ----------
create table public.followup_tasks (                -- D13: needed by FR-19 escalation
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid references public.invoices (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete cascade,
  kind text not null,
  note text,
  due_date date,
  done_at timestamptz,
  done_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  type text not null check (type in ('invoices', 'payments')),
  file_name text,
  rows int not null default 0,
  accepted int not null default 0,
  rejected int not null default 0,
  errors jsonb,
  committed_by uuid references auth.users (id),
  committed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  at timestamptz not null default now(),
  actor uuid,
  entity text not null,
  entity_id text,
  action text not null,
  before jsonb,
  after jsonb,
  reason text
);
create index on public.audit_events (business_id, at desc);

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  purpose text not null,
  model text,
  tokens_in int,
  tokens_out int,
  cost_estimate numeric,
  status text not null,
  created_at timestamptz not null default now()
);

-- ---------- computed values (views obey RLS) ----------
create view public.invoice_balances with (security_invoker = true) as
select i.id as invoice_id,
       i.business_id,
       i.currency,
       i.currency_exponent,
       i.total_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind = 'payment'), 0)     as paid_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind = 'credit_note'), 0) as credit_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind = 'reversal'), 0)    as reversed_minor,
       i.total_minor
         - coalesce(sum(p.amount_minor) filter (where p.kind in ('payment', 'credit_note')), 0)
         + coalesce(sum(p.amount_minor) filter (where p.kind = 'reversal'), 0) as balance_minor
from public.invoices i
left join public.payments p on p.invoice_id = i.id
group by i.id;

-- ---------- row-level security ----------
alter table public.businesses enable row level security;
alter table public.memberships enable row level security;

-- businesses: members read their own; admins update settings via the API
create policy "members read own business" on public.businesses
  for select to authenticated, api_user using (id = (select private.my_business_id()));
create policy "api: admins update own business" on public.businesses
  for update to api_user using (id = (select private.my_business_id()) and (select private.my_role()) = 'admin')
  with check (id = (select private.my_business_id()));
create policy "api: any signed-in user creates a business" on public.businesses
  for insert to api_user with check ((select private.current_user_id()) is not null);

-- memberships: members see their own business's members; the API adds the creator as admin
create policy "members read own memberships" on public.memberships
  for select to authenticated, api_user using (business_id = (select private.my_business_id()) or user_id = (select private.current_user_id()));
create policy "api: creator becomes admin of a new business" on public.memberships
  for insert to api_user with check (
    user_id = (select private.current_user_id()) and role = 'admin'
    and not exists (select 1 from public.memberships m where m.business_id = memberships.business_id)
  );

grant select on public.businesses, public.memberships to authenticated;
grant select, insert, update on public.businesses to api_user;
grant select, insert on public.memberships to api_user;

-- every business-scoped table: same pattern
do $$
declare t text;
begin
  foreach t in array array['customers','contacts','invoices','payments','holds','promises','disputes',
                           'customer_responses','reminders','reminder_invoices','approvals','deliveries',
                           'followup_tasks','import_batches','ai_calls']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members read own rows" on public.%I for select to authenticated, api_user
                    using (business_id = (select private.my_business_id()))', t);
    execute format('create policy "api: members write own rows" on public.%I for insert to api_user
                    with check (business_id = (select private.my_business_id()) and (select private.my_role()) in (''admin'',''member''))', t);
    execute format('create policy "api: members update own rows" on public.%I for update to api_user
                    using (business_id = (select private.my_business_id()) and (select private.my_role()) in (''admin'',''member''))
                    with check (business_id = (select private.my_business_id()))', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update on public.%I to api_user', t);
  end loop;
end $$;

-- audit: append-only. Readable by members; insert only through the API; no update/delete for anyone but the owner.
alter table public.audit_events enable row level security;
create policy "members read own audit" on public.audit_events
  for select to authenticated, api_user using (business_id = (select private.my_business_id()));
create policy "api: append audit" on public.audit_events
  for insert to api_user with check (business_id = (select private.my_business_id()) and actor = (select private.current_user_id()));
grant select on public.audit_events to authenticated;
grant select, insert on public.audit_events to api_user;
grant usage on sequence public.audit_events_id_seq to api_user;

grant select on public.invoice_balances to authenticated, api_user;

-- anon (not signed in) gets nothing
revoke all on all tables in schema public from anon;
