-- Milestone 11 audit fixes.
-- V11-A1: QuickBooks numbers ids per company, so every link carries the company: the connection and each sync run
--         remember the company id, and the sync stores links as "<company>:<id>" (no column change needed there).
-- V11-A12: signed-in users read the connection's status, not Composio's connection ids.

alter table public.accounting_connections
  add column org_id text check (org_id is null or length(org_id) between 1 and 100);
alter table public.sync_runs
  add column org_id text check (org_id is null or length(org_id) between 1 and 100);

revoke select on public.accounting_connections from authenticated;
grant select (business_id, provider, org_name, org_id, status, connected_at, created_at) on public.accounting_connections to authenticated;
