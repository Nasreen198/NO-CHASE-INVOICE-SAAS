-- Milestone 2 audit fixes (2026-11-23).
--
-- V2-03: a preview that is never committed expires: its stored file content is removed.
alter table public.import_batches drop constraint if exists import_batches_status_check;
alter table public.import_batches
  add constraint import_batches_status_check check (status in ('previewed', 'committed', 'expired'));
create index if not exists import_batches_business_status_idx on public.import_batches (business_id, status, created_at);

-- V2-16: owner lookup for a batch id inside the caller's transaction (to log cross-business attempts),
-- like private.invoice_business (migration 0400).
create or replace function private.batch_business(b uuid) returns uuid
  language sql stable security definer set search_path = '' as
$$ select business_id from public.import_batches where id = b $$;
revoke execute on function private.batch_business(uuid) from public, anon, authenticated;
grant execute on function private.batch_business(uuid) to api_user;
