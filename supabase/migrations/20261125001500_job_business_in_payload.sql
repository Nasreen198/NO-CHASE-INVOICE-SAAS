-- Milestone 4b audit (V4b-06): handlers read the job's business from its payload (job_claim returns the payload).
-- The business always comes from the signed-in user and overrides any business_id the caller put in the payload.
create or replace function private.job_enqueue(p_name text, p_payload jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id(); body jsonb;
begin
  if p_name not in ('noop') then
    raise exception 'Unknown job type: %', p_name using errcode = '22023';
  end if;
  if octet_length(coalesce(p_payload, '{}'::jsonb)::text) > 8192 then
    raise exception 'Job payload too large' using errcode = '22023';
  end if;
  body := coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('business_id', biz);
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', body)) into id;
  return id;
end $$;
revoke all on function private.job_enqueue(text, jsonb) from public;
grant execute on function private.job_enqueue(text, jsonb) to api_user;
