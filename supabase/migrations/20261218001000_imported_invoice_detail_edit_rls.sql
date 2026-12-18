-- Allow authorized members to edit line-item and tax details on eligible open imported/synced invoices
-- without weakening draft-only protections for created invoices, and track manual edits so syncs preserve them.

alter table public.invoices
  add column if not exists details_edited_manually boolean not null default false;

create policy "manual detail edit may write imported invoice lines" on public.invoice_lines for insert to api_user
  with check (business_id = (select private.my_business_id())
              and (select private.my_role()) in ('admin', 'member')
              and coalesce(current_setting('nochase.imported_detail_edit', true), '') = 'on'
              and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id
                           and i.source in ('import', 'sync') and i.lifecycle = 'open'));

create policy "manual detail edit may replace imported invoice lines" on public.invoice_lines for delete to api_user
  using (business_id = (select private.my_business_id())
         and (select private.my_role()) in ('admin', 'member')
         and coalesce(current_setting('nochase.imported_detail_edit', true), '') = 'on'
         and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id
                      and i.source in ('import', 'sync') and i.lifecycle = 'open'));
