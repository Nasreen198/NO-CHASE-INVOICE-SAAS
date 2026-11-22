-- Milestone 1 audit fixes (2026-11-23), findings V1-01, V1-02, V1-08, V1-11, V1-16 of the independent review.
--
-- V1-01: references between tables ignored the business, so a row in business X could point at business Y's
--        invoice, customer or reminder. Every reference now includes business_id (composite foreign keys), so the
--        database itself refuses cross-business links. The payment-currency trigger now fails closed, the balance
--        view joins on the business too, and customer_responses.invoice_ids is checked.
-- V1-02: helper to find an invoice's business inside the same transaction (no second pool connection).
-- V1-08: indexes on business_id and every reference column.
-- V1-11: deleting a business no longer silently deletes its audit trail.
-- V1-16: browser roles lose MAINTAIN; future functions are not executable by default; private helpers are
--        executable only by the roles that need them.

-- ---------- V1-01: composite keys ----------
alter table public.customers add constraint customers_business_id_id_key unique (business_id, id);
alter table public.invoices  add constraint invoices_business_id_id_key  unique (business_id, id);
alter table public.reminders add constraint reminders_business_id_id_key unique (business_id, id);

alter table public.contacts drop constraint contacts_customer_id_fkey,
  add constraint contacts_customer_fkey foreign key (business_id, customer_id)
    references public.customers (business_id, id) on delete cascade;

alter table public.invoices drop constraint invoices_customer_id_fkey,
  add constraint invoices_customer_fkey foreign key (business_id, customer_id)
    references public.customers (business_id, id);

alter table public.reminders drop constraint reminders_customer_id_fkey,
  add constraint reminders_customer_fkey foreign key (business_id, customer_id)
    references public.customers (business_id, id);

alter table public.payments drop constraint payments_invoice_id_fkey,
  add constraint payments_invoice_fkey foreign key (business_id, invoice_id)
    references public.invoices (business_id, id) on delete cascade;

alter table public.holds drop constraint holds_invoice_id_fkey,
  add constraint holds_invoice_fkey foreign key (business_id, invoice_id)
    references public.invoices (business_id, id) on delete cascade;

alter table public.promises drop constraint promises_invoice_id_fkey,
  add constraint promises_invoice_fkey foreign key (business_id, invoice_id)
    references public.invoices (business_id, id) on delete cascade;

alter table public.disputes drop constraint disputes_invoice_id_fkey,
  add constraint disputes_invoice_fkey foreign key (business_id, invoice_id)
    references public.invoices (business_id, id) on delete cascade;

alter table public.reminder_invoices drop constraint reminder_invoices_invoice_id_fkey,
  drop constraint reminder_invoices_reminder_id_fkey,
  add constraint reminder_invoices_invoice_fkey foreign key (business_id, invoice_id)
    references public.invoices (business_id, id) on delete cascade,
  add constraint reminder_invoices_reminder_fkey foreign key (business_id, reminder_id)
    references public.reminders (business_id, id) on delete cascade;

alter table public.approvals drop constraint approvals_reminder_id_fkey,
  add constraint approvals_reminder_fkey foreign key (business_id, reminder_id)
    references public.reminders (business_id, id) on delete cascade;

alter table public.deliveries drop constraint deliveries_reminder_id_fkey,
  add constraint deliveries_reminder_fkey foreign key (business_id, reminder_id)
    references public.reminders (business_id, id);

-- nullable references: MATCH SIMPLE skips the check when the column is null
alter table public.followup_tasks drop constraint followup_tasks_invoice_id_fkey,
  drop constraint followup_tasks_customer_id_fkey,
  add constraint followup_tasks_invoice_fkey foreign key (business_id, invoice_id)
    references public.invoices (business_id, id) on delete cascade,
  add constraint followup_tasks_customer_fkey foreign key (business_id, customer_id)
    references public.customers (business_id, id) on delete cascade;

-- payment currency: fail closed (invoice must exist in the same business, currency must match)
create or replace function private.payment_currency_matches() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare inv record;
begin
  select currency, business_id into inv from public.invoices where id = new.invoice_id;
  if not found or inv.business_id is distinct from new.business_id then
    raise exception 'Invoice not found' using errcode = '23503';
  end if;
  if new.currency is distinct from inv.currency then
    raise exception 'Payment currency must match invoice currency (%)', inv.currency using errcode = '23514';
  end if;
  return new;
end $$;

-- customer_responses.invoice_ids: every id must be an invoice of the same business
create or replace function private.response_invoices_belong() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if cardinality(new.invoice_ids) = 0 or exists (
       select 1 from unnest(new.invoice_ids) as x(id)
       where not exists (select 1 from public.invoices i where i.id = x.id and i.business_id = new.business_id)) then
    raise exception 'Invoice not found' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger customer_responses_invoices_check before insert or update on public.customer_responses
  for each row execute function private.response_invoices_belong();

-- balance view: payments only count for an invoice of the same business
create or replace view public.invoice_balances with (security_invoker = true) as
select i.id as invoice_id,
       i.business_id,
       i.currency,
       i.currency_exponent,
       i.total_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind = 'payment'), 0)     as paid_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind = 'credit_note'), 0) as credit_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind = 'reversal'), 0)    as reversed_minor,
       i.total_minor
         - coalesce(sum(p.amount_minor) filter (where p.kind in ('payment', 'credit_note')), 0)
         + coalesce(sum(p.amount_minor) filter (where p.kind = 'reversal'), 0) as balance_minor
from public.invoices i
left join public.payments p on p.invoice_id = i.id and p.business_id = i.business_id
group by i.id;

-- ---------- V1-02: invoice owner lookup inside the caller's transaction ----------
create or replace function private.invoice_business(inv uuid) returns uuid
  language sql stable security definer set search_path = '' as
$$ select business_id from public.invoices where id = inv $$;

-- ---------- V1-08: indexes ----------
create index if not exists contacts_business_customer_idx       on public.contacts (business_id, customer_id);
create index if not exists invoices_business_customer_idx       on public.invoices (business_id, customer_id);
create index if not exists payments_business_invoice_idx        on public.payments (business_id, invoice_id);
create index if not exists payments_invoice_idx                 on public.payments (invoice_id);
create index if not exists holds_business_invoice_idx           on public.holds (business_id, invoice_id);
create index if not exists promises_business_invoice_idx        on public.promises (business_id, invoice_id);
create index if not exists disputes_business_invoice_idx        on public.disputes (business_id, invoice_id);
create index if not exists customer_responses_business_idx      on public.customer_responses (business_id);
create index if not exists reminders_business_customer_idx      on public.reminders (business_id, customer_id);
create index if not exists reminder_invoices_business_inv_idx   on public.reminder_invoices (business_id, invoice_id);
create index if not exists approvals_business_reminder_idx      on public.approvals (business_id, reminder_id);
create index if not exists deliveries_business_reminder_idx     on public.deliveries (business_id, reminder_id);
create index if not exists followup_tasks_business_invoice_idx  on public.followup_tasks (business_id, invoice_id);
create index if not exists followup_tasks_business_customer_idx on public.followup_tasks (business_id, customer_id);
create index if not exists import_batches_business_idx          on public.import_batches (business_id, created_at desc);
create index if not exists ai_calls_business_idx                on public.ai_calls (business_id, created_at desc);

-- ---------- V1-11: audit trail survives ----------
alter table public.audit_events drop constraint audit_events_business_id_fkey,
  add constraint audit_events_business_id_fkey foreign key (business_id)
    references public.businesses (id) on delete restrict;

-- ---------- V1-16: privileges ----------
revoke maintain on all tables in schema public from authenticated, anon;
alter default privileges for role postgres in schema public revoke maintain on tables from authenticated, anon;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

revoke execute on all functions in schema private from public, anon, authenticated, api_user;
grant execute on function private.current_user_id(), private.my_business_id(), private.my_role() to authenticated, api_user;
grant execute on function private.business_has_members(uuid), private.invoice_business(uuid) to api_user;
