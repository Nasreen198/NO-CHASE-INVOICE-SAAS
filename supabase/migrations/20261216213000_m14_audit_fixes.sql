-- Milestone 14 audit fixes (2026-12-16).

-- V14-01: "one delayed push job per business" also counted the job that was running right then (its own message stays in the
-- queue, hidden for 5 minutes, until it's done). A wait of about 5 minutes or more found itself, queued nothing, and the
-- push waited forever. Payments (M12) had the same gap. A job already picked up (read_ct > 0) no longer counts.
create or replace function private.job_enqueue_later(p_name text, p_delay_seconds int)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id(); d int := greatest(0, least(coalesce(p_delay_seconds, 0), 3600));
begin
  if p_name <> 'accounting_push' then raise exception 'Unknown job type: %', p_name using errcode = '22023'; end if;
  if biz is null then raise exception 'No business' using errcode = '42501'; end if;
  if exists (select 1 from pgmq.q_nochase_jobs q where q.message->>'name' = 'accounting_push' and q.message->>'business_id' = biz::text
               and q.read_ct = 0 and q.vt <= now() + make_interval(secs => d + 5)) then
    return null;
  end if;
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', jsonb_build_object('business_id', biz)), d) into id;
  return id;
end $$;
revoke all on function private.job_enqueue_later(text, int) from public;
grant execute on function private.job_enqueue_later(text, int) to api_user;

-- V14-06: whose push is it? Only to log an attempt on another business's push (like private.invoice_business).
create or replace function private.invoice_push_business(p uuid) returns uuid
  language sql stable security definer set search_path = '' as
$$ select business_id from public.accounting_invoice_pushes where id = p $$;
revoke all on function private.invoice_push_business(uuid) from public, anon, authenticated;
grant execute on function private.invoice_push_business(uuid) to api_user;

-- V14-10: when NoChase first tried to add the client to Xero for this push. A contact found without such a try was added by
-- someone else after the Admin approved, so a person looks first. Not readable by the browser (column grants).
alter table public.accounting_invoice_pushes add column if not exists contact_create_tried_at timestamptz;
grant update (contact_create_tried_at) on public.accounting_invoice_pushes to api_user;
