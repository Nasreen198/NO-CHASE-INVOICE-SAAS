-- Milestone 7: AI usage cap (FR-23, D15): at most 10 AI calls per business per day (the business's own date), and a
-- global stop at 45 a day across all businesses (OpenRouter's free allowance is about 50 a day per account).
-- Uses the ai_calls table from the first migration (RLS on; members read their own rows). Only counts are kept:
-- no prompt, reply or AI text is stored.
--   purpose: 'reply_suggestion' | 'wording'    status: 'started' -> 'ok' | 'failed'

alter table public.ai_calls add column if not exists user_id uuid references auth.users (id) on delete set null;
alter table public.ai_calls add column if not exists day date;
update public.ai_calls a set day = (a.created_at at time zone b.time_zone)::date
  from public.businesses b where b.id = a.business_id and a.day is null;
create index if not exists ai_calls_business_day_idx on public.ai_calls (business_id, day);
create index if not exists ai_calls_created_idx on public.ai_calls (created_at);

-- Take one AI slot for my business, or say why not. Admin or Member only. Serialised (advisory lock), so two clicks
-- at the same moment can't both take the last slot.
create or replace function private.ai_take_slot(p_kind text, p_business_limit int default 10, p_global_limit int default 45)
returns table (ok boolean, reason text, used_today int, business_limit int, call_id uuid)
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); today date; used int; global_used int; new_id uuid;
begin
  if biz is null or private.my_role() not in ('admin', 'member') then raise exception 'Only an Admin or Member can use AI help' using errcode = '42501'; end if;
  if p_kind not in ('reply_suggestion', 'wording') then raise exception 'Unknown AI use' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('nochase_ai_global'));
  select (now() at time zone b.time_zone)::date into today from public.businesses b where b.id = biz;
  select count(*)::int into used from public.ai_calls a where a.business_id = biz and a.day = today;
  select count(*)::int into global_used from public.ai_calls a where a.created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
  if used >= p_business_limit then
    return query select false, 'business_limit', used, p_business_limit, null::uuid; return;
  end if;
  if global_used >= p_global_limit then
    return query select false, 'global_limit', used, p_business_limit, null::uuid; return;
  end if;
  insert into public.ai_calls (business_id, user_id, purpose, status, day)
  values (biz, private.current_user_id(), p_kind, 'started', today) returning id into new_id;
  return query select true, null::text, used + 1, p_business_limit, new_id;
end $$;

-- Record how the call went.
create or replace function private.ai_call_result(p_id uuid, p_ok boolean)
returns void
language sql security definer set search_path = '' as
$$ update public.ai_calls set status = case when p_ok then 'ok' else 'failed' end where id = p_id and business_id = private.my_business_id() $$;

revoke all on function private.ai_take_slot(text, int, int), private.ai_call_result(uuid, boolean) from public;
grant execute on function private.ai_take_slot(text, int, int), private.ai_call_result(uuid, boolean) to api_user;
