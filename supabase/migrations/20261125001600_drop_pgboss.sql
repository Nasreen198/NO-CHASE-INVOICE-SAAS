-- Milestone 4b follow-up (D42): pg-boss is no longer used by any code (removed in M4b; the Render API that used it
-- is retired). Its tables only held finished no-op test jobs.
drop schema if exists pgboss cascade;
