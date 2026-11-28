-- Milestone 7 audit fixes (validation-report V7-xx). New file; 2200 stays as applied.

-- M7-11: the AI limits (D15: 10 per business per day, 45 a day across NoChase) are fixed in the function; a caller
-- can no longer pass its own limits.
drop function if exists private.ai_take_slot(text, int, int);
create function private.ai_take_slot(p_kind text)
returns table (ok boolean, reason text, used_today int, business_limit int, call_id uuid)
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); today date; used int; global_used int; new_id uuid;
        per_business constant int := 10; per_day_global constant int := 45;
begin
  if biz is null or private.my_role() not in ('admin', 'member') then raise exception 'Only an Admin or Member can use AI help' using errcode = '42501'; end if;
  if p_kind not in ('reply_suggestion', 'wording') then raise exception 'Unknown AI use' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('nochase_ai_global'));
  select (now() at time zone b.time_zone)::date into today from public.businesses b where b.id = biz;
  select count(*)::int into used from public.ai_calls a where a.business_id = biz and a.day = today;
  select count(*)::int into global_used from public.ai_calls a where a.created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
  if used >= per_business then
    return query select false, 'business_limit', used, per_business, null::uuid; return;
  end if;
  if global_used >= per_day_global then
    return query select false, 'global_limit', used, per_business, null::uuid; return;
  end if;
  insert into public.ai_calls (business_id, user_id, purpose, status, day)
  values (biz, private.current_user_id(), p_kind, 'started', today) returning id into new_id;
  return query select true, null::text, used + 1, per_business, new_id;
end $$;

-- M7-14 (FR-23): record the model and token counts with the result; never any text.
drop function if exists private.ai_call_result(uuid, boolean);
create function private.ai_call_result(p_id uuid, p_ok boolean, p_model text default null, p_tokens_in int default null, p_tokens_out int default null)
returns void
language sql security definer set search_path = '' as
$$ update public.ai_calls
      set status = case when p_ok then 'ok' else 'failed' end,
          model = left(p_model, 120), tokens_in = p_tokens_in, tokens_out = p_tokens_out
    where id = p_id and business_id = private.my_business_id() and status = 'started' $$;

revoke all on function private.ai_take_slot(text), private.ai_call_result(uuid, boolean, text, int, int) from public;
grant execute on function private.ai_take_slot(text), private.ai_call_result(uuid, boolean, text, int, int) to api_user;

-- M7-12: only the two functions above write ai_calls (the counts can't be changed or skipped by a direct write).
revoke insert, update, delete on public.ai_calls from api_user, authenticated, anon;
update public.ai_calls a set day = (a.created_at at time zone b.time_zone)::date
  from public.businesses b where b.id = a.business_id and a.day is null;
alter table public.ai_calls alter column day set not null;
