-- Allow CSV imports and accounting syncs to insert invoice_lines for non-void imported/synced invoices
-- only within their explicitly declared transaction scope, without weakening draft-only protections for created invoices.

create policy "import may write imported invoice lines" on public.invoice_lines for insert to api_user
  with check (business_id = (select private.my_business_id())
              and (select private.my_role()) in ('admin', 'member')
              and coalesce(current_setting('nochase.csv_import', true), '') = 'on'
              and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id
                           and i.source = 'import' and i.lifecycle <> 'void'));

create policy "sync may write imported invoice lines" on public.invoice_lines for insert to api_user
  with check (business_id = (select private.my_business_id())
              and coalesce(current_setting('nochase.books_sync', true), '') = 'on'
              and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id
                           and i.source in ('import', 'sync') and i.lifecycle <> 'void'));
