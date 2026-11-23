-- Milestone 1 re-audit fixes (2026-11-23): V1R-02, V1R-04, V1-08 remainder, V1-06 (time zone in the database).

-- V1R-02: an invoice's currency/exponent cannot change once money has been recorded against it
-- (otherwise USD payments would count against a EUR invoice: non-negotiable rule 6).
create or replace function private.invoice_currency_locked() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if (new.currency is distinct from old.currency or new.currency_exponent is distinct from old.currency_exponent)
     and exists (select 1 from public.payments p where p.invoice_id = old.id and p.business_id = old.business_id) then
    raise exception 'Invoice currency cannot change after payments are recorded' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger invoices_currency_locked before update of currency, currency_exponent on public.invoices
  for each row execute function private.invoice_currency_locked();

-- V1-06 (database side): a business's time zone must be one Postgres knows.
create or replace function private.business_time_zone_valid() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.time_zone) then
    raise exception 'Unknown time zone' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger businesses_time_zone_valid before insert or update of time_zone on public.businesses
  for each row execute function private.business_time_zone_valid();

-- V1R-04: no future function anywhere is executable by PUBLIC (and so by anon/authenticated) by default.
-- (A schema-scoped revoke cannot remove the global PUBLIC default.) Each migration grants EXECUTE explicitly.
alter default privileges for role postgres revoke execute on functions from public;
revoke execute on function private.invoice_currency_locked(), private.business_time_zone_valid() from public, anon, authenticated;

-- V1-08 remainder: index behind the reminder reference of reminder_invoices.
create index if not exists reminder_invoices_business_reminder_idx on public.reminder_invoices (business_id, reminder_id);
