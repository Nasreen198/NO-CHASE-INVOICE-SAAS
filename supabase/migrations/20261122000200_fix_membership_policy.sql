-- Fix: the "creator becomes admin" policy queried public.memberships from inside a policy on
-- public.memberships, which Postgres rejects as infinite recursion (42P17). Found by the M1 tests
-- against the cloud test project on 2026-11-22.
-- The "does this business already have members?" check now runs in a SECURITY DEFINER helper,
-- which reads the table without re-applying its own policies.

create or replace function private.business_has_members(bid uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.memberships where business_id = bid) $$;

revoke all on function private.business_has_members(uuid) from public;
grant execute on function private.business_has_members(uuid) to api_user;

drop policy "api: creator becomes admin of a new business" on public.memberships;

create policy "api: creator becomes admin of a new business" on public.memberships
  for insert to api_user with check (
    user_id = (select private.current_user_id())
    and role = 'admin'
    and not private.business_has_members(business_id)
  );
