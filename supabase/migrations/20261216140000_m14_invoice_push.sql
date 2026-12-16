-- Milestone 14 (D82, Razeen 2026-12-15 via Nasreen): invoices made in NoChase are created in Xero, as DRAFTs.
-- Every one is prepared by a person, approved by an Admin, and sent by the push job; nothing is sent automatically.
-- Off by default: the server flag ACCOUNTING_PUSH_ENABLED and accounting_connections.invoice_push_enabled (its own switch).
-- Plan: docs/implementation/milestone-14-xero-invoice-push/milestone.md (section 4).
-- Own tables, not more kinds in accounting_push_items: the payment push adds that table up per invoice (nochaseCheck,
-- the sync's duplicate check), and an invoice row there would count as a payment.

-- ---------- settings on the connection ----------
alter table public.accounting_connections
  add column invoice_push_enabled boolean not null default false,
  add column invoice_push_enabled_by uuid references auth.users (id),
  add column invoice_push_enabled_at timestamptz,
  add column sales_account_code text check (sales_account_code is null or length(sales_account_code) between 1 and 50),
  add column sales_account_name text check (sales_account_name is null or length(sales_account_name) <= 200),
  add constraint invoice_push_needs_connection_and_account
    check (not invoice_push_enabled or (push_connected_account_id is not null and sales_account_code is not null));
grant select (invoice_push_enabled, invoice_push_enabled_at, sales_account_code, sales_account_name) on public.accounting_connections to authenticated;

-- another organisation, or disconnected, switches both pushes off; the sales account belonged to the old organisation
create or replace function private.push_follows_connection() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if new.status = 'disconnected' or new.org_id is distinct from old.org_id then
    new.push_enabled := false;
    if new.push_status = 'connected' then new.push_status := 'failed'; end if; -- the write access must be set up again
    new.invoice_push_enabled := false;
  end if;
  if new.org_id is distinct from old.org_id then
    new.sales_account_code := null;
    new.sales_account_name := null;
  end if;
  if new.push_connected_account_id is null then new.invoice_push_enabled := false; end if;
  return new;
end $$;
revoke execute on function private.push_follows_connection() from public, anon, authenticated;

-- each NoChase tax rate -> one Xero tax rate of the same percentage, per organisation (D82 #9)
create table public.accounting_tax_map (
  business_id uuid not null references public.businesses (id) on delete cascade,
  org_id text not null check (length(org_id) between 1 and 100),
  tax_rate numeric(5,2) not null check (tax_rate between 0 and 100),
  tax_type text not null check (length(tax_type) between 1 and 50),
  tax_name text not null check (length(tax_name) between 1 and 100),
  updated_at timestamptz not null default now(),
  primary key (business_id, org_id, tax_rate)
);
alter table public.accounting_tax_map enable row level security;
revoke all on public.accounting_tax_map from anon, authenticated, api_user;
create policy "members read own rows" on public.accounting_tax_map for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: admins add own rows" on public.accounting_tax_map for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin');
create policy "api: admins change own rows" on public.accounting_tax_map for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin')
  with check (business_id = (select private.my_business_id()));
create policy "api: admins remove own rows" on public.accounting_tax_map for delete to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin');
grant select on public.accounting_tax_map to authenticated;
grant select, insert, update, delete on public.accounting_tax_map to api_user;

-- ---------- one row per invoice to create in Xero ----------
create table public.accounting_invoice_pushes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  provider text not null default 'xero' check (provider = 'xero'),
  org_id text not null check (length(org_id) between 1 and 100),          -- the Xero organisation when prepared
  invoice_id uuid not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),         -- exactly what the Admin approves and NoChase sends
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),      -- of NoChase's side, compared again before approving and sending
  total_minor bigint not null check (total_minor > 0),
  expected_total_minor bigint not null check (expected_total_minor > 0),   -- with tax rounded per line, as Xero does (E13)
  contact_mode text not null check (contact_mode in ('existing', 'create')),
  contact_external_id text check (contact_external_id is null or length(contact_external_id) between 1 and 100),
  status text not null default 'waiting_approval' check (status in
    ('waiting_approval', 'approved', 'sending', 'sent', 'failed', 'blocked', 'unknown', 'cancelled', 'deleted_in_xero')),
  prepared_by uuid not null references auth.users (id),
  prepared_at timestamptz not null default now(),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  sends int not null default 0 check (sends between 0 and 10),            -- create calls made (any send means "may exist in Xero")
  last_send_at timestamptz,
  next_attempt_at timestamptz,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) <= 128),
  key_first_used_at timestamptz,
  claim_token uuid,
  external_id text check (external_id is null or length(external_id) <= 100),              -- Xero InvoiceID
  match_external_id text check (match_external_id is null or length(match_external_id) <= 100), -- a Xero invoice that may be this one
  xero_total_minor bigint,
  xero_status text check (xero_status is null or length(xero_status) <= 20),
  last_error text check (last_error is null or length(last_error) <= 300),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (business_id, invoice_id) references public.invoices (business_id, id),
  check (contact_mode = 'create' or contact_external_id is not null),
  check (status <> 'approved' or approved_by is not null),
  check (status <> 'sent' or external_id is not null)
);
-- an invoice is sent once; a cancelled row never reached Xero, a deleted draft may be sent again
create unique index invoice_push_one_live on public.accounting_invoice_pushes (business_id, invoice_id) where status not in ('cancelled', 'deleted_in_xero');
create unique index invoice_push_one_external on public.accounting_invoice_pushes (business_id, org_id, external_id) where external_id is not null;
create index invoice_push_due on public.accounting_invoice_pushes (business_id, next_attempt_at) where status in ('approved', 'unknown', 'sending');

create or replace function private.invoice_push_matches() returns trigger
  language plpgsql set search_path = '' as $$
declare i record;
begin
  select business_id, source::text as source, lifecycle::text as lifecycle, external_id, total_minor into i from public.invoices where id = new.invoice_id;
  if i is null or i.business_id <> new.business_id or i.source <> 'created' or i.lifecycle <> 'open' or i.external_id is not null or i.total_minor <> new.total_minor then
    raise exception 'Only an issued invoice made in NoChase that isn''t in the books yet can be sent' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.invoice_push_matches() from public, anon, authenticated;
create trigger invoice_push_matches before insert on public.accounting_invoice_pushes
  for each row execute function private.invoice_push_matches();

alter table public.accounting_invoice_pushes enable row level security;
revoke all on public.accounting_invoice_pushes from anon, authenticated, api_user;
create policy "members read own rows" on public.accounting_invoice_pushes for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: prepare as yourself" on public.accounting_invoice_pushes for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and prepared_by = (select private.current_user_id()) and status = 'waiting_approval' and sends = 0);
create policy "api: members update own rows" on public.accounting_invoice_pushes for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
-- the browser reads what the screens show, never the idempotency key or the claim
grant select (id, business_id, provider, invoice_id, content, total_minor, expected_total_minor, contact_mode, status, prepared_by, prepared_at,
              approved_by, approved_at, sends, next_attempt_at, external_id, match_external_id, xero_total_minor, xero_status, last_error,
              updated_at, finished_at) on public.accounting_invoice_pushes to authenticated;
grant select, insert on public.accounting_invoice_pushes to api_user;
-- what was prepared (the content, its hash, the totals, the invoice) can't change afterwards
grant update (contact_external_id, status, approved_by, approved_at, sends, last_send_at, next_attempt_at, idempotency_key, key_first_used_at, claim_token,
              external_id, match_external_id, xero_total_minor, xero_status, last_error, updated_at, finished_at) on public.accounting_invoice_pushes to api_user;

-- Allowed status changes (the same rules as payments, 20261210000200, plus a draft deleted in Xero)
create or replace function private.invoice_push_guard() returns trigger
  language plpgsql set search_path = '' as $$
declare
  f text := old.status; t text := new.status;
  admin boolean := (select private.my_role()) is not distinct from 'admin';
  me uuid := (select private.current_user_id());
begin
  new.updated_at := now();
  if (new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at)
     and not (f = 'waiting_approval' and t = 'approved')
     and not (admin and f in ('failed', 'blocked') and t = 'waiting_approval' and new.approved_by is null) then
    raise exception 'an approval can''t be changed' using errcode = '42501';
  end if;
  if new.sends < old.sends
     and not (f = 'sending' and t in ('approved', 'unknown', 'failed') and new.sends >= old.sends - 1)
     and not (admin and f in ('failed', 'blocked') and t = 'waiting_approval') then
    raise exception 'the sends count can''t go down here' using errcode = '42501';
  end if;
  if f in ('sent', 'cancelled', 'deleted_in_xero') and new.external_id is distinct from old.external_id then
    raise exception 'a finished push can''t change' using errcode = '42501';
  end if;
  -- the sync (any role may start one) keeps what Xero shows up to date, and notes a draft deleted there
  if f = 'sent' and t in ('sent', 'deleted_in_xero') and new.sends = old.sends then return new; end if;
  if not admin then
    if not (t = 'cancelled' and f in ('waiting_approval', 'approved', 'blocked', 'failed') and old.sends = 0 and old.prepared_by = me) then
      raise exception 'only an Admin changes a push (an Accounts team member may cancel their own)' using errcode = '42501';
    end if;
    return new;
  end if;
  if f = t then return new; end if;
  if f = 'waiting_approval' and t = 'approved' then
    if new.approved_by is distinct from me then raise exception 'an Admin approves as themself' using errcode = '42501'; end if;
    return new;
  end if;
  if t = 'cancelled' then
    if old.sends > 0 or f not in ('waiting_approval', 'approved', 'blocked', 'failed') then
      raise exception 'a push that was sent (or may have been) can''t be cancelled' using errcode = '42501';
    end if;
    return new;
  end if;
  if f in ('failed', 'blocked') and t = 'waiting_approval' then
    if new.approved_by is not null then raise exception 'a retry needs a new approval' using errcode = '42501'; end if;
    return new;
  end if;
  if (f = 'waiting_approval' and t = 'blocked')
     or (f in ('approved', 'unknown') and t = 'sending')
     or (f = 'sending' and t in ('approved', 'unknown', 'sent', 'failed', 'blocked'))
     or (f in ('approved', 'unknown') and t in ('blocked', 'failed'))
     or (f = 'blocked' and t = 'sent' and new.external_id is not distinct from old.match_external_id) then
    return new;
  end if;
  raise exception 'push status can''t change from % to %', f, t using errcode = '42501';
end $$;
revoke execute on function private.invoice_push_guard() from public, anon, authenticated;
create trigger invoice_push_guard before update on public.accounting_invoice_pushes
  for each row when (current_user = 'api_user') execute function private.invoice_push_guard();

-- ---------- every call to Xero for an invoice push: append-only ----------
create table public.accounting_invoice_push_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  item_id uuid not null references public.accounting_invoice_pushes (id) on delete cascade,
  at timestamptz not null default now(),
  step text not null check (step in ('lookup', 'contact', 'send')),
  http_status int,
  outcome text not null check (outcome in ('ok', 'refused', 'rate_limited', 'auth', 'no_answer', 'not_found')),
  detail text check (detail is null or length(detail) <= 300)
);
create index invoice_push_attempts_item on public.accounting_invoice_push_attempts (item_id, at);
alter table public.accounting_invoice_push_attempts enable row level security;
revoke all on public.accounting_invoice_push_attempts from anon, authenticated, api_user;
create policy "members read own rows" on public.accounting_invoice_push_attempts for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.accounting_invoice_push_attempts for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and exists (select 1 from public.accounting_invoice_pushes i where i.id = accounting_invoice_push_attempts.item_id
                          and i.business_id = accounting_invoice_push_attempts.business_id));
grant select on public.accounting_invoice_push_attempts to authenticated;
grant select, insert on public.accounting_invoice_push_attempts to api_user;

-- ---------- invoices made in NoChase, once they're in Xero (D82 #6: Xero is the master) ----------
-- Xero rounds tax per line (E13) and the accountant may change the draft, so a linked invoice's total may differ from
-- NoChase's own subtotal + tax. NoChase's lines, subtotal and tax stay as issued; only the total follows Xero.
alter table public.invoices drop constraint invoices_created_totals;
alter table public.invoices add constraint invoices_created_totals check (
  source <> 'created' or (subtotal_minor is not null and tax_rate is not null and tax_minor is not null
                          and (external_id is not null or total_minor = subtotal_minor + tax_minor)));

create or replace function private.check_created_invoice()
returns trigger
language plpgsql security definer set search_path = '' as
$$
declare inv_id uuid; i record; bad boolean;
begin
  if tg_table_name = 'invoices' then inv_id := coalesce(new.id, old.id); else inv_id := coalesce(new.invoice_id, old.invoice_id); end if;
  select id, source, subtotal_minor, tax_rate, tax_minor, total_minor, external_id into i from public.invoices where id = inv_id;
  if not found or i.source <> 'created' then return null; end if;
  select exists (select 1 from public.invoice_lines l where l.invoice_id = inv_id and l.line_total_minor <> round(l.quantity * l.unit_price_minor))
      or coalesce((select sum(l.line_total_minor) from public.invoice_lines l where l.invoice_id = inv_id), 0) <> i.subtotal_minor
      or i.tax_minor <> round(i.subtotal_minor * i.tax_rate / 100)
      or (i.external_id is null and i.total_minor <> i.subtotal_minor + i.tax_minor)
    into bad;
  if bad then raise exception 'Invoice totals don''t add up (lines, subtotal, tax, total)' using errcode = '23514'; end if;
  return null;
end $$;

-- An issued invoice made in NoChase keeps its content, with one exception: while it's linked to the books, the sync
-- (which says so with nochase.books_sync = 'on', for its own transaction) may bring in client, number, total and dates.
-- It's linked only to the invoice a finished push created, and a person can't void it here: that happens in Xero.
create or replace function private.freeze_created_invoice()
returns trigger
language plpgsql set search_path = '' as
$$
declare by_sync boolean := coalesce(current_setting('nochase.books_sync', true), '') = 'on' and old.external_id is not null;
begin
  if old.source = 'created' then
    if old.lifecycle <> 'draft' then
      if new.currency is distinct from old.currency or new.currency_exponent is distinct from old.currency_exponent
         or new.subtotal_minor is distinct from old.subtotal_minor or new.tax_rate is distinct from old.tax_rate or new.tax_minor is distinct from old.tax_minor
         or new.po_number is distinct from old.po_number or new.notes is distinct from old.notes
         or new.source is distinct from old.source or new.issued_at is distinct from old.issued_at or new.lifecycle = 'draft'
         or (not by_sync and (new.customer_id is distinct from old.customer_id or new.invoice_number is distinct from old.invoice_number
                              or new.total_minor is distinct from old.total_minor or new.issue_date is distinct from old.issue_date
                              or new.due_date is distinct from old.due_date)) then
        raise exception 'An issued invoice made in NoChase can''t be changed; void it and make a new one' using errcode = '23514';
      end if;
    end if;
    if old.external_id is not null and not by_sync and (new.external_id is distinct from old.external_id or (new.lifecycle = 'void' and old.lifecycle <> 'void')) then
      raise exception 'This invoice is in the accounting tool; change or void it there' using errcode = '23514';
    end if;
    if old.external_id is null and new.external_id is not null and not exists (
         select 1 from public.accounting_invoice_pushes p where p.invoice_id = new.id and p.business_id = new.business_id and p.status = 'sent'
            and new.external_provider = p.provider and new.external_id = p.org_id || ':' || p.external_id) then
      raise exception 'An invoice made in NoChase is linked only by sending it' using errcode = '23514';
    end if;
  end if;
  if old.source is distinct from new.source then
    raise exception 'An invoice''s source can''t change' using errcode = '23514';
  end if;
  return new;
end $$;
