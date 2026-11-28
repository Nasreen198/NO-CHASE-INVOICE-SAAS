-- Milestone 8 (CHG-20, D57): daily exchange rates for the dashboard's converted figures (display only).
-- Shared reference data like public.currencies: no business_id, readable by signed-in users, written only by the
-- background job (nochase_api) through private.fx_save. Stored amounts are never converted.

create table public.fx_rates (
  day date not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  per_usd numeric not null check (per_usd > 0),   -- units of this currency for 1 USD
  source text not null,
  fetched_at timestamptz not null default now(),
  primary key (day, currency)
);
alter table public.fx_rates enable row level security;
revoke all on public.fx_rates from public, anon, authenticated, api_user;
grant select on public.fx_rates to authenticated, api_user;
create policy fx_rates_read on public.fx_rates for select to authenticated, api_user using (true);

-- Saves one day's rates (upsert, so running the job twice changes nothing) and removes rates older than 30 days.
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
              where e.key !~ '^[A-Z]{3}$' or jsonb_typeof(e.value) <> 'number' or (e.value::text)::numeric <= 0) then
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

-- One rates job (no business): queued with the nightly check, or by the operator after a deploy.
create or replace function private.enqueue_fx_refresh()
returns bigint
language sql security definer set search_path = '' as
$$
  select pgmq.send('nochase_jobs', jsonb_build_object('name', 'fx_refresh', 'business_id', null, 'payload', '{}'::jsonb))
$$;
revoke all on function private.enqueue_fx_refresh() from public;

create or replace function private.enqueue_daily_jobs()
returns int
language plpgsql security definer set search_path = '' as
$$
declare b record; n int := 0;
begin
  perform private.enqueue_fx_refresh();
  for b in select id from public.businesses loop
    perform pgmq.send('nochase_jobs', jsonb_build_object('name', 'daily', 'business_id', b.id,
      'payload', jsonb_build_object('business_id', b.id, 'trigger', 'schedule')));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_daily_jobs() from public;
