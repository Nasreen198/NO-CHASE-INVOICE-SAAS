-- Milestone 3: rules engine and holds (FR-06 to FR-10, FR-18).
-- The status itself is computed in code (apps/api/src/rules.ts); the database stores the facts and protects the hard stops.

-- 1. D27 (Razeen, 2026-11-23): a credit note entered by mistake can be reversed (audited).
alter type public.payment_kind add value if not exists 'credit_reversal';

-- 2. Balance view: credit reversals add back. New columns go at the end (create or replace view).
--    kind::text is compared so the new enum value is not used inside this transaction.
create or replace view public.invoice_balances with (security_invoker = true) as
select i.id as invoice_id,
       i.business_id,
       i.currency,
       i.currency_exponent,
       i.total_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind::text = 'payment'), 0)     as paid_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind::text = 'credit_note'), 0) as credit_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind::text = 'reversal'), 0)    as reversed_minor,
       i.total_minor
         - coalesce(sum(p.amount_minor) filter (where p.kind::text in ('payment', 'credit_note')), 0)
         + coalesce(sum(p.amount_minor) filter (where p.kind::text in ('reversal', 'credit_reversal')), 0) as balance_minor,
       coalesce(sum(p.amount_minor) filter (where p.kind::text = 'credit_reversal'), 0) as credit_reversed_minor
from public.invoices i
left join public.payments p on p.invoice_id = i.id and p.business_id = i.business_id
group by i.id;

-- 3. Holds: a manual hold needs an end date (FR-08 AC1); a release can carry a note (e.g. "verified by payment").
alter table public.holds add column if not exists release_note text;
alter table public.holds add constraint holds_manual_needs_end_date check (type <> 'manual' or until_date is not null);
create index if not exists holds_open_idx on public.holds (business_id, invoice_id) where released_at is null;

-- 4. Disputes: one open dispute per invoice; when it was resolved.
alter table public.disputes add column if not exists resolved_at timestamptz;
create unique index if not exists one_open_dispute on public.disputes (invoice_id) where status = 'open';

-- 5. Promises: when a promise was closed (kept, broken or replaced).
alter table public.promises add column if not exists closed_at timestamptz;

-- 6. Payment data freshness (gate G9, D29): a person can confirm "payments are up to date".
alter table public.businesses add column if not exists payments_confirmed_at timestamptz;

-- 7. FR-18 hard stop: an opt-out can never be undone. An Admin assigns another billing contact instead.
create or replace function private.opt_out_is_final() returns trigger
  language plpgsql set search_path = '' as
$$
begin
  if old.opted_out and not new.opted_out then
    raise exception 'A contact who opted out stays opted out; assign another billing contact' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists contacts_opt_out_final on public.contacts;
create trigger contacts_opt_out_final before update of opted_out on public.contacts
  for each row execute function private.opt_out_is_final();
revoke execute on function private.opt_out_is_final() from public, anon, authenticated;

-- 8. Lookups for the rules engine.
create index if not exists promises_open_idx on public.promises (business_id, invoice_id) where status = 'open';
create index if not exists disputes_open_idx on public.disputes (business_id, invoice_id) where status = 'open';
create index if not exists deliveries_business_idx on public.deliveries (business_id, reminder_id);
