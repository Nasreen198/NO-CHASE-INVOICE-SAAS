-- The business's own list of services (Nasreen, 2026-11-30, D72): invoice lines pick from it, or "Other" to type
-- anything else. Admins keep the list in Settings > Services; everyone in the business reads it.

create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  created_at timestamptz not null default now()
);
create unique index services_name_once on public.services (business_id, lower(btrim(name)));
alter table public.services enable row level security;
revoke all on public.services from anon, authenticated, api_user;
create policy "members read own rows" on public.services for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: admins add own rows" on public.services for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin');
create policy "api: admins remove own rows" on public.services for delete to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin');
grant select on public.services to authenticated;
grant select, insert, delete on public.services to api_user;
