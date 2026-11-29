-- Fix for migration 2700: the totals check read NEW.invoice_id on the invoices table, which has no such field.
-- The invoice id now comes from the right column for each table.
create or replace function private.check_created_invoice()
returns trigger
language plpgsql security definer set search_path = '' as
$$
declare inv_id uuid; i record; bad boolean;
begin
  if tg_table_name = 'invoices' then
    inv_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    inv_id := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
  end if;
  select id, source, subtotal_minor, tax_rate, tax_minor, total_minor into i from public.invoices where id = inv_id;
  if not found or i.source <> 'created' then return null; end if;
  select exists (select 1 from public.invoice_lines l where l.invoice_id = inv_id and l.line_total_minor <> round(l.quantity * l.unit_price_minor))
      or coalesce((select sum(l.line_total_minor) from public.invoice_lines l where l.invoice_id = inv_id), 0) <> i.subtotal_minor
      or i.tax_minor <> round(i.subtotal_minor * i.tax_rate / 100)
      or i.total_minor <> i.subtotal_minor + i.tax_minor
    into bad;
  if bad then raise exception 'Invoice totals don''t add up (lines, subtotal, tax, total)' using errcode = '23514'; end if;
  return null;
end $$;
