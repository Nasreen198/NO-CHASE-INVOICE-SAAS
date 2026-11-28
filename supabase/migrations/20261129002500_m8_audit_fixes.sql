-- Milestone 8 audit fixes.
-- V8-A1: the exchange-rates job (no business) must show on the staff health screen: last rates day, when they were
--        fetched, and rates-job failures in the last 7 days. Staff only, like private.ops_summary().
-- V8-A9: fx_save checks each value's type before reading it as a number, so a bad value always gives "bad rate".

create or replace function private.fx_status()
returns table (last_day date, last_fetched_at timestamptz, currencies int, failures_7d int, last_failure_at timestamptz)
language plpgsql stable security definer set search_path = '' as
$$
begin
  if not private.is_staff() then raise exception 'NoChase staff only' using errcode = '42501'; end if;
  return query
  select (select max(r.day) from public.fx_rates r),
         (select max(r.fetched_at) from public.fx_rates r),
         (select count(*)::int from public.fx_rates r where r.day = (select max(x.day) from public.fx_rates x)),
         (select count(*)::int from private.job_failures f where f.name = 'fx_refresh' and f.failed_at > now() - interval '7 days'),
         (select max(f.failed_at) from private.job_failures f where f.name = 'fx_refresh');
end $$;
revoke all on function private.fx_status() from public;
grant execute on function private.fx_status() to api_user;

create or replace function private.fx_save(p_day date, p_rates jsonb, p_source text)
returns int
language plpgsql security definer set search_path = '' as
$$
declare n int;
begin
  if p_day is null or p_day > current_date + 1 or p_day < current_date - 30 then raise exception 'fx_save: bad day'; end if;
  if jsonb_typeof(p_rates) <> 'object' then raise exception 'fx_save: rates must be an object'; end if;
  if coalesce(length(p_source), 0) = 0 or length(p_source) > 100 then raise exception 'fx_save: bad source'; end if;
  if exists (select 1 from jsonb_each(p_rates) e
              where e.key !~ '^[A-Z]{3}$'
                 or case when jsonb_typeof(e.value) = 'number' then (e.value::text)::numeric <= 0 else true end) then
    raise exception 'fx_save: bad rate';
  end if;
  if not (p_rates ? 'USD') then raise exception 'fx_save: USD missing'; end if;
  insert into public.fx_rates (day, currency, per_usd, source, fetched_at)
  select p_day, e.key, (e.value::text)::numeric, p_source, now() from jsonb_each(p_rates) e
  on conflict (day, currency) do update set per_usd = excluded.per_usd, source = excluded.source, fetched_at = excluded.fetched_at;
  get diagnostics n = row_count;
  delete from public.fx_rates where day < current_date - 30;
  return n;
end $$;
revoke all on function private.fx_save(date, jsonb, text) from public;
grant execute on function private.fx_save(date, jsonb, text) to nochase_api;
