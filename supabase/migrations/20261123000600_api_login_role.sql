-- Decision D17 (2026-11-23): the API logs in with its own restricted login, not the database owner.
--
-- nochase_api can LOGIN but holds no privileges of its own (NOINHERIT). Its only power is to switch into the
-- `api_user` role, which is what the API does at the start of every request (withUser), so row-level security
-- always applies. It cannot bypass RLS, create objects or read anything before switching roles.
-- The owner login stays for migrations and pg-boss background jobs only.
--
-- The PASSWORD is not set here (credentials never go in git). Set it in the Supabase SQL editor of each project:
--   alter role nochase_api with password '<a long random password>';
-- Pooler username: nochase_api.<project-ref>

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'nochase_api') then
    create role nochase_api login noinherit nobypassrls nocreatedb nocreaterole connection limit 10;
  end if;
end $$;

grant api_user to nochase_api;

-- Nothing directly on the login role itself; everything comes from switching to api_user.
revoke all on all tables in schema public from nochase_api;
revoke all on schema private from nochase_api;
