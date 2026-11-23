-- Milestone 4: priority list and reminder drafts (FR-11 to FR-13).

-- Drafts: who made them, when they last changed, and the result of the fact and policy checks.
alter table public.reminders add column if not exists created_by uuid references auth.users (id);
alter table public.reminders add column if not exists updated_at timestamptz not null default now();
alter table public.reminders add column if not exists checks jsonb;

-- One open draft per client (draft or blocked); older ones are cancelled when a new one is made.
create unique index if not exists one_open_draft_per_customer on public.reminders (customer_id)
  where status in ('draft', 'blocked');

-- Lookups: open drafts of a business, and the drafts that include an invoice.
create index if not exists reminders_business_status_idx on public.reminders (business_id, status);
create index if not exists reminder_invoices_invoice_idx on public.reminder_invoices (business_id, invoice_id);

-- Owner lookup for a reminder id (logs cross-business attempts), like private.invoice_business.
create or replace function private.reminder_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.reminders where id = x $$;
revoke execute on function private.reminder_business(uuid) from public, anon, authenticated;
grant execute on function private.reminder_business(uuid) to api_user;
