-- Defence in depth: the browser roles must not have write privileges at all.
-- Supabase grants ALL on new public tables to anon and authenticated through default privileges, so the
-- earlier `grant select` did not remove INSERT/UPDATE/DELETE. RLS already blocked those writes (no policy),
-- but the plan requires two layers. Found by the M1 tests against the cloud test project on 2026-11-22.

revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon, authenticated;

-- Future tables created by migrations get no browser write privileges either; each migration grants SELECT explicitly.
alter default privileges for role postgres in schema public revoke insert, update, delete, truncate, references, trigger on tables from authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

-- Re-assert the intended read access (unchanged).
grant select on public.businesses, public.memberships, public.customers, public.contacts, public.invoices,
  public.payments, public.holds, public.promises, public.disputes, public.customer_responses, public.reminders,
  public.reminder_invoices, public.approvals, public.deliveries, public.followup_tasks, public.import_batches,
  public.ai_calls, public.audit_events, public.invoice_balances to authenticated;
