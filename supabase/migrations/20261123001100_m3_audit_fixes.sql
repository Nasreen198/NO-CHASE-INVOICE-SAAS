-- Milestone 3 audit fixes (2026-11-23).

-- V3-01 (FR-18): a person who opted out can't be made a contact again for the same client (same email, any case).
create or replace function private.no_opted_out_email() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if not new.opted_out and new.email is not null and exists (
       select 1 from public.contacts k
        where k.customer_id = new.customer_id and k.id <> new.id and k.opted_out
          and lower(k.email) = lower(new.email)) then
    raise exception 'This email opted out of reminders for this client; use another contact' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists contacts_no_opted_out_email on public.contacts;
create trigger contacts_no_opted_out_email before insert or update of email, opted_out on public.contacts
  for each row execute function private.no_opted_out_email();
revoke execute on function private.no_opted_out_email() from public, anon, authenticated;

-- V3-12: the invoice history looks up audit events by the invoice they name.
create index if not exists audit_events_invoice_idx on public.audit_events (business_id, ((after ->> 'invoice_id')));

-- V3-13: owner lookups (inside the caller's transaction) to log cross-business ids for holds, disputes,
-- contacts and customers, like private.invoice_business (migration 0400).
create or replace function private.hold_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.holds where id = x $$;
create or replace function private.dispute_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.disputes where id = x $$;
create or replace function private.contact_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.contacts where id = x $$;
create or replace function private.customer_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.customers where id = x $$;
revoke execute on function private.hold_business(uuid), private.dispute_business(uuid), private.contact_business(uuid),
  private.customer_business(uuid) from public, anon, authenticated;
grant execute on function private.hold_business(uuid), private.dispute_business(uuid), private.contact_business(uuid),
  private.customer_business(uuid) to api_user;

-- V3-06: payment audit events from before Milestone 3 don't name the invoice. The audit trail is append-only, so
-- they are not rewritten; the history finds them through the payments table instead (routes-m3.ts timeline).
create index if not exists audit_events_entity_idx on public.audit_events (business_id, entity, entity_id);
