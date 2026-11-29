-- Milestone 9 audit fixes.
-- V9-A1: running numbers past 9999 (lpad cut "10000" to "1000" and the search could loop forever).
-- V9-A2: lines can be added only to drafts, and an issued invoice made in NoChase can't have its content changed.
-- V9-A3: the database checks a created invoice adds up: each line = round(qty x price), subtotal = sum of lines,
--        tax = round(subtotal x rate / 100), total = subtotal + tax (checked at commit, so a draft can be rewritten).

create or replace function private.invoice_number(p_take boolean)
returns text
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); pre text; n int; candidate text; tries int := 0;
begin
  if biz is null then raise exception 'No business' using errcode = '42501'; end if;
  if p_take and private.my_role() not in ('admin', 'member') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_take then
    select invoice_prefix, next_invoice_number into pre, n from public.businesses where id = biz for update;
  else
    select invoice_prefix, next_invoice_number into pre, n from public.businesses where id = biz;
  end if;
  loop
    -- at least 4 digits; longer numbers are used as they are (INV-9999, INV-10000, ...)
    candidate := pre || case when n < 10000 then lpad(n::text, 4, '0') else n::text end;
    exit when not exists (select 1 from public.invoices i where i.business_id = biz and lower(i.invoice_number) = lower(candidate));
    n := n + 1;
    tries := tries + 1;
    if tries > 100000 or n > 99999998 then
      raise exception 'No free invoice number near this one. Change the prefix in Settings or type a number.' using errcode = 'P0001';
    end if;
  end loop;
  if p_take then update public.businesses set next_invoice_number = n + 1 where id = biz; end if;
  return candidate;
end $$;
revoke all on function private.invoice_number(boolean) from public;
grant execute on function private.invoice_number(boolean) to api_user;

-- lines only on drafts
drop policy "api: members write own rows" on public.invoice_lines;
create policy "api: members write draft lines" on public.invoice_lines for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and exists (select 1 from public.invoices i where i.id = invoice_id and i.business_id = invoice_lines.business_id and i.lifecycle = 'draft'));

-- an issued (or voided/settled) invoice made in NoChase keeps its content; only its state may move on
create or replace function private.freeze_created_invoice()
returns trigger
language plpgsql set search_path = '' as
$$
begin
  if old.source = 'created' and old.lifecycle <> 'draft' then
    if new.customer_id is distinct from old.customer_id or new.invoice_number is distinct from old.invoice_number
       or new.currency is distinct from old.currency or new.currency_exponent is distinct from old.currency_exponent
       or new.total_minor is distinct from old.total_minor or new.subtotal_minor is distinct from old.subtotal_minor
       or new.tax_rate is distinct from old.tax_rate or new.tax_minor is distinct from old.tax_minor
       or new.issue_date is distinct from old.issue_date or new.due_date is distinct from old.due_date
       or new.po_number is distinct from old.po_number or new.notes is distinct from old.notes
       or new.source is distinct from old.source or new.issued_at is distinct from old.issued_at
       or new.lifecycle = 'draft' then
      raise exception 'An issued invoice made in NoChase can''t be changed; void it and make a new one' using errcode = '23514';
    end if;
  end if;
  if old.source is distinct from new.source then
    raise exception 'An invoice''s source can''t change' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger invoices_freeze_created before update on public.invoices
  for each row execute function private.freeze_created_invoice();

-- totals add up (checked at the end of the transaction)
create or replace function private.check_created_invoice()
returns trigger
language plpgsql security definer set search_path = '' as
$$
declare inv_id uuid := coalesce(new.invoice_id, old.invoice_id); i record; bad boolean;
begin
  if tg_table_name = 'invoices' then inv_id := coalesce(new.id, old.id); end if;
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
create constraint trigger invoices_created_totals_check after insert or update on public.invoices
  deferrable initially deferred for each row execute function private.check_created_invoice();
create constraint trigger invoice_lines_totals_check after insert or update or delete on public.invoice_lines
  deferrable initially deferred for each row execute function private.check_created_invoice();
