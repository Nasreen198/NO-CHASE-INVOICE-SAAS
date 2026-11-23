-- Milestone 2: import and payments (FR-02 to FR-05).
--
-- 1. Decision D22 (proposed 2026-11-23, Razeen to confirm): an imported invoice may be a draft, and a draft may
--    have no dates yet (fixture inv-001). Every other invoice still needs a due date.
alter table public.invoices alter column due_date drop not null;
alter table public.invoices
  add constraint invoices_due_date_unless_draft check (lifecycle = 'draft' or due_date is not null);

-- 2. Import batches: a preview is stored, then committed once (never twice).
alter table public.import_batches
  add column status text not null default 'previewed' check (status in ('previewed', 'committed')),
  add column payload jsonb,
  add column created_by uuid references auth.users (id);

-- 3. Payments: only on issued invoices (not drafts or void ones), in the invoice's currency, same business.
create or replace function private.payment_currency_matches() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare inv record;
begin
  select currency, business_id, lifecycle into inv from public.invoices where id = new.invoice_id;
  if not found or inv.business_id is distinct from new.business_id then
    raise exception 'Invoice not found' using errcode = '23503';
  end if;
  if new.currency is distinct from inv.currency then
    raise exception 'Payment currency must match invoice currency (%)', inv.currency using errcode = '23514';
  end if;
  if inv.lifecycle in ('draft', 'void') then
    raise exception 'Payments can only be recorded on issued invoices' using errcode = '23514';
  end if;
  return new;
end $$;

-- 4. Payments are a ledger: recorded amounts are never edited or deleted (a mistake is fixed with a reversal).
revoke update, delete on public.payments from api_user;

-- 5. Lookups used by import and the invoice list.
create index if not exists invoices_business_due_idx on public.invoices (business_id, due_date);
create index if not exists payments_dup_idx on public.payments (invoice_id, kind, amount_minor, paid_on);
