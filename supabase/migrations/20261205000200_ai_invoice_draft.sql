-- AI invoice draft (2026-12-04, Nasreen's UI brief): POST /ai/invoice-draft counts against the same daily AI budget as
-- the reply suggestion and the friendlier wording (FR-23: 10 a business per day, 45 across NoChase per day).
-- Same function as 20261127002300 (M7-14), with one more allowed use: 'invoice_draft'. Nothing else changes.
create or replace function private.ai_take_slot(p_kind text)
returns table (ok boolean, reason text, used_today int, business_limit int, call_id uuid)
language plpgsql security definer set search_path = '' as
$$
declare biz uuid := private.my_business_id(); today date; used int; global_used int; new_id uuid;
        per_business constant int := 10; per_day_global constant int := 45;
begin
  if biz is null or private.my_role() not in ('admin', 'member') then raise exception 'Only an Admin or Member can use AI help' using errcode = '42501'; end if;
  if p_kind not in ('reply_suggestion', 'wording', 'invoice_draft') then raise exception 'Unknown AI use' using errcode = '22023'; end if;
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

-- create or replace keeps the grants; restated so the file reads on its own
revoke all on function private.ai_take_slot(text) from public;
grant execute on function private.ai_take_slot(text) to api_user;
