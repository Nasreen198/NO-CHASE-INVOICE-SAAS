-- Milestone 9 (CHG-21, D63, D64): invoices made in NoChase, with lines and one tax rate.
-- Money stays bigint minor units with the currency's exponent. Created invoices start as drafts (never chased),
-- become 'open' when issued, and are corrected by void + re-issue. Imports can never overwrite a created invoice.

create type public.invoice_source as enum ('import', 'created');

alter table public.invoices
  add column source public.invoice_source not null default 'import',
  add column subtotal_minor bigint check (subtotal_minor >= 0),
  add column tax_rate numeric(5,2) check (tax_rate between 0 and 100),
  add column tax_minor bigint check (tax_minor >= 0),
  add column notes text check (notes is null or length(notes) <= 2000),
  add column issued_at timestamptz,
  add column voided_reason text check (voided_reason is null or length(voided_reason) <= 500),
  -- a created invoice always adds up: total = subtotal + tax
  add constraint invoices_created_totals check (
    source <> 'created' or (subtotal_minor is not null and tax_rate is not null and tax_minor is not null and total_minor = subtotal_minor + tax_minor));

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null,
  position smallint not null check (position between 1 and 200),
  description text not null check (length(trim(description)) between 1 and 500),
  quantity numeric(12,3) not null check (quantity > 0 and quantity <= 1000000),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  unique (invoice_id, position),
  -- the line belongs to an invoice of the same business (tenant-safe link)
  foreign key (business_id, invoice_id) references public.invoices (business_id, id) on delete cascade
);
create index invoice_lines_invoice_idx on public.invoice_lines (business_id, invoice_id);
alter table public.invoice_lines enable row level security;
revoke all on public.invoice_lines from anon, authenticated, api_user;
create policy "members read own rows" on public.invoice_lines for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members write own rows" on public.invoice_lines for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
-- lines of a DRAFT can be replaced while it is edited; issued invoices' lines never change
create policy "api: members replace draft lines" on public.invoice_lines for delete to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
         and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id and i.lifecycle = 'draft'));
grant select on public.invoice_lines to authenticated;
grant select, insert, delete on public.invoice_lines to api_user;

-- business details for the PDF (D63 #4) and numbering (D63 #2)
alter table public.businesses
  add column address text check (address is null or length(address) <= 500),
  add column tax_number text check (tax_number is null or length(tax_number) <= 50),
  add column billing_email text check (billing_email is null or (length(billing_email) <= 254 and billing_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  add column invoice_prefix text not null default 'INV-' check (invoice_prefix ~ '^[A-Za-z0-9/_.-]{0,12}$'),
  add column next_invoice_number int not null default 1 check (next_invoice_number between 1 and 99999999);

alter table public.customers
  add column address text check (address is null or length(address) <= 500);

-- The next free number for my business: prefix + at least 4 digits, skipping numbers already used (also by imports).
-- p_take = true reserves it (locks the business row, so two people at once get different numbers).
create or replace function private.invoice_number(p_take boolean)
returns text
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); pre text; n int; candidate text;
begin
  if biz is null then raise exception 'No business' using errcode = '42501'; end if;
  if p_take and private.my_role() not in ('admin', 'member') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_take then
    select invoice_prefix, next_invoice_number into pre, n from public.businesses where id = biz for update;
  else
    select invoice_prefix, next_invoice_number into pre, n from public.businesses where id = biz;
  end if;
  loop
    candidate := pre || lpad(n::text, 4, '0');
    exit when not exists (select 1 from public.invoices i where i.business_id = biz and i.invoice_number = candidate);
    n := n + 1;
  end loop;
  if p_take then update public.businesses set next_invoice_number = n + 1 where id = biz; end if;
  return candidate;
end $$;
revoke all on function private.invoice_number(boolean) from public;
grant execute on function private.invoice_number(boolean) to api_user;

-- Discard a draft made in NoChase (no payments, never issued). The API writes the audit entry in the same transaction.
create or replace function private.discard_draft(p_invoice uuid)
returns boolean
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id();
begin
  if biz is null or private.my_role() not in ('admin', 'member') then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from public.invoices i
   where i.id = p_invoice and i.business_id = biz and i.source = 'created' and i.lifecycle = 'draft' and i.issued_at is null
     and not exists (select 1 from public.payments p where p.invoice_id = i.id)
     and not exists (select 1 from public.reminder_invoices r where r.invoice_id = i.id);
  return found;
end $$;
revoke all on function private.discard_draft(uuid) from public;
grant execute on function private.discard_draft(uuid) to api_user;
