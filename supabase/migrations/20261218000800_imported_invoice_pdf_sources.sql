-- Preserve imported invoice detail and an optional original PDF for faithful delivery.
-- Existing invoices are unchanged; imports without complete detail remain ineligible for generated-PDF sending.
alter table public.invoice_lines
  add column tax_minor bigint check (tax_minor is null or tax_minor >= 0);

create table public.invoice_documents (
  business_id uuid not null references public.businesses (id) on delete cascade,
  invoice_id uuid not null,
  pdf_bytes bytea not null check (octet_length(pdf_bytes) between 8 and 5242880),
  file_name text not null check (length(file_name) between 1 and 200),
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid not null references auth.users (id),
  primary key (business_id, invoice_id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id) on delete cascade,
  check (substring(pdf_bytes from 1 for 5) = decode('255044462d', 'hex'))
);
alter table public.invoice_documents enable row level security;
revoke all on public.invoice_documents from anon, authenticated, api_user;
create policy "members read own invoice documents" on public.invoice_documents for select to api_user
  using (business_id = (select private.my_business_id()));
create policy "members write own invoice documents" on public.invoice_documents for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
create policy "members replace own invoice documents" on public.invoice_documents for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
grant select, insert, update on public.invoice_documents to api_user;

-- Accounting sync replaces source details only while its transaction has explicitly declared itself as a sync.
create policy "sync may replace imported invoice lines" on public.invoice_lines for delete to api_user
  using (business_id = (select private.my_business_id())
         and coalesce(current_setting('nochase.books_sync', true), '') = 'on'
         and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id
                      and i.source in ('import', 'sync') and i.lifecycle <> 'void'));

