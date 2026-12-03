-- Security review 2026-12 (docs/implementation/security-review-2026-12/report.md): the database repeats rules the API
-- already keeps, so a bug in one route can't break them. Nothing the API does today is refused.

-- S-07 (P2): an approval is always the caller's own, and in a business with "Admin-only approval" only an Admin's.
-- An approval that was invalidated stays invalidated (it can't be brought back by un-setting invalidated_at).
drop policy "api: members write own rows" on public.approvals;
create policy "api: approve as yourself" on public.approvals for insert to api_user
  with check (
    business_id = (select private.my_business_id())
    and approved_by = (select private.current_user_id())
    and ((select private.my_role()) = 'admin'
         or ((select private.my_role()) = 'member'
             and not coalesce((select b.admin_only_approval from public.businesses b where b.id = business_id), true))));
revoke update on public.approvals from api_user;
grant update (invalidated_at, invalidated_reason) on public.approvals to api_user;

create or replace function private.approvals_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if old.invalidated_at is not null then
    raise exception 'an invalidated approval stays invalidated' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.approvals_guard() from public, anon, authenticated;
create trigger approvals_guard before update on public.approvals
  for each row when (current_user = 'api_user') execute function private.approvals_guard();

-- S-08 (P3): deliveries are the record of what was sent, and feed the account-wide daily email limit
-- (private.emails_sent_today counts them across every business). The API may only claim an attempt as the caller
-- (insert as 'pending', or retry a pending/failed/unknown one) and mark a stuck 'pending' as 'unknown'.
-- The outcome is recorded by private.complete_delivery (runs as the owner, so the guard leaves it alone).
drop policy "api: members write own rows" on public.deliveries;
create policy "api: claim deliveries as yourself" on public.deliveries for insert to api_user
  with check (
    business_id = (select private.my_business_id())
    and (select private.my_role()) in ('admin', 'member')
    and claimed_by = (select private.current_user_id())
    and result::text = 'pending');
revoke update on public.deliveries from api_user;
grant update (result, attempted_at, error, completed_at, claimed_by) on public.deliveries to api_user;

create or replace function private.deliveries_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  -- a stuck send whose outcome is unknown
  if old.result::text = 'pending' and new.result::text = 'unknown' and new.claimed_by is not distinct from old.claimed_by then
    return new;
  end if;
  -- a person retries a send that did not finish, as themself
  if old.result::text in ('pending', 'failed', 'unknown') and new.result::text = 'pending'
     and new.claimed_by = private.current_user_id() then
    return new;
  end if;
  raise exception 'deliveries can''t be changed this way' using errcode = '42501';
end $$;
revoke execute on function private.deliveries_guard() from public, anon, authenticated;
create trigger deliveries_guard before update on public.deliveries
  for each row when (current_user = 'api_user') execute function private.deliveries_guard();

-- S-09 (P3): audit events get the database's own time; the API can't backdate them.
revoke insert on public.audit_events from api_user;
grant insert (business_id, actor, entity, entity_id, action, before, after, reason) on public.audit_events to api_user;

-- S-10 (P3): signed-in browsers (every role, Viewers included) no longer see Composio's connection ids for the
-- mailbox, as migration 3300 did for accounting_connections (V11-A12). The web app reads none of this table directly.
revoke select on public.mail_connections from authenticated;
grant select (business_id, provider, mailbox_email, status, connected_at, last_event_at, created_at)
  on public.mail_connections to authenticated;
