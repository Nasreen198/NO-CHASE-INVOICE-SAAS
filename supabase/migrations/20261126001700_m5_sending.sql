-- Milestone 5: approval, final re-check and email sending (FR-14, FR-15, FR-16, FR-22).
-- The approvals and deliveries tables exist since Milestone 1 (RLS: members read; admins/members write own rows).

-- A delivery row is written BEFORE the provider is called ("pending"), under a unique idempotency key
-- (reminder id + content hash). A second send of the same content can never get its own row, so it can never be
-- sent twice (FR-16 AC2; at-least-once jobs, R-M4b-1). The row is then completed as sent / failed.
alter type public.delivery_result add value if not exists 'pending';

alter table public.deliveries add column if not exists recipient text;
alter table public.deliveries add column if not exists content_hash text;
alter table public.deliveries add column if not exists completed_at timestamptz;
create index if not exists deliveries_attempted_idx on public.deliveries (attempted_at);

-- Why an approval stopped counting (edited, facts changed, expired, revoked).
alter table public.approvals add column if not exists invalidated_reason text;

-- When the reminder was actually sent (status 'sent').
alter table public.reminders add column if not exists sent_at timestamptz;

-- Resend's free plan allows 100 emails a day for the whole account, i.e. across ALL businesses. The API can only see
-- its own business's rows (RLS), so the account-wide count comes from this function. It returns a number only.
create or replace function private.emails_sent_today()
returns int
language sql stable security definer set search_path = '' as
$$
  select count(*)::int from public.deliveries
   where channel = 'email' and result::text in ('sent', 'pending')
     and attempted_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
$$;
revoke all on function private.emails_sent_today() from public;
grant execute on function private.emails_sent_today() to api_user;
