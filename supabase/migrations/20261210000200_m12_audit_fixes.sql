-- Milestone 12 audit fixes (V12, 2026-12-10). A new file: 20261210000100 is already applied to the TEST project.
--   V12-A09  a job owns the row it claimed (claim_token); a stalled worker can't send after another took over
--   V12-A06  the approval is tied to the bank account the Admin saw (approved_account_id)
--   V12-A10  the guard trigger: members only cancel their own rows; approvals can't be rewritten; sends only go down
--            when a send is undone or an Admin retries; "mark as already in Xero" and every job step need an Admin
--   V12-A08  one delayed push job per business at a time (no growing chains of self-queued jobs)
--   P4       the attempts policy compares the right columns; the browser can't read idempotency keys

alter table public.accounting_push_items
  add column claim_token uuid,
  add column approved_account_id text check (approved_account_id is null or length(approved_account_id) between 1 and 100);
grant update (claim_token, approved_account_id) on public.accounting_push_items to api_user;

create or replace function private.push_items_guard() returns trigger
  language plpgsql set search_path = '' as $$
declare
  f text := old.status; t text := new.status;
  admin boolean := (select private.my_role()) is not distinct from 'admin';
  me uuid := (select private.current_user_id());
begin
  new.updated_at := now();
  -- an approval is never rewritten except by approving (and cleared only by an Admin's Retry)
  if (new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at or new.approved_account_id is distinct from old.approved_account_id)
     and not (f = 'waiting_approval' and t = 'approved')
     and not (admin and f in ('failed', 'blocked') and t = 'waiting_approval' and new.approved_by is null and new.approved_account_id is null) then
    raise exception 'an approval can''t be changed' using errcode = '42501';
  end if;
  -- the count of sends that may have made a payment only goes down when a send is answered "not made", or on an Admin's Retry
  if new.sends < old.sends
     and not (f = 'sending' and t in ('approved', 'unknown', 'failed') and new.sends >= old.sends - 1)
     and not (admin and f in ('failed', 'blocked') and t = 'waiting_approval') then
    raise exception 'the sends count can''t go down here' using errcode = '42501';
  end if;
  if not admin then
    -- an Accounts team member only cancels a push they prepared, before anything was sent
    if not (t = 'cancelled' and f in ('waiting_approval', 'approved', 'blocked', 'failed') and old.sends = 0 and old.prepared_by = me) then
      raise exception 'only an Admin changes a push (an Accounts team member may cancel their own)' using errcode = '42501';
    end if;
    return new;
  end if;
  if f = t then
    if f in ('sent', 'cancelled') and (new.external_id is distinct from old.external_id) then
      raise exception 'a finished push can''t change' using errcode = '42501';
    end if;
    return new;
  end if;
  if f = 'waiting_approval' and t = 'approved' then
    if new.approved_by is distinct from me then raise exception 'an Admin approves as themself' using errcode = '42501'; end if;
    return new;
  end if;
  if t = 'cancelled' then
    if old.sends > 0 or f not in ('waiting_approval', 'approved', 'blocked', 'failed') then
      raise exception 'a push that was sent (or may have been) can''t be cancelled' using errcode = '42501';
    end if;
    return new;
  end if;
  if f in ('failed', 'blocked') and t = 'waiting_approval' then
    if new.approved_by is not null then raise exception 'a retry needs a new approval' using errcode = '42501'; end if;
    return new;
  end if;
  if (f = 'waiting_approval' and t = 'blocked')
     or (f in ('approved', 'unknown') and t = 'sending')
     or (f = 'sending' and t in ('approved', 'unknown', 'sent', 'failed', 'blocked'))
     or (f in ('approved', 'unknown') and t in ('blocked', 'failed'))
     or (f = 'blocked' and t = 'sent' and new.external_id is not distinct from old.match_external_id) then
    return new;
  end if;
  raise exception 'push status can''t change from % to %', f, t using errcode = '42501';
end $$;
revoke execute on function private.push_items_guard() from public, anon, authenticated;

-- the attempts policy: the item must be this business's (the earlier version compared a column with itself)
drop policy "api: members add own rows" on public.accounting_push_attempts;
create policy "api: members add own rows" on public.accounting_push_attempts for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member')
              and exists (select 1 from public.accounting_push_items i where i.id = accounting_push_attempts.item_id
                          and i.business_id = accounting_push_attempts.business_id));

-- the browser reads what the screens show, never the idempotency key or the claim
revoke select on public.accounting_push_items from authenticated;
grant select (id, business_id, provider, kind, code, payment_id, invoice_id, amount_minor, currency, currency_exponent, paid_on, reference,
              seen_amount_due_minor, status, prepared_by, prepared_at, approved_by, approved_at, sends, next_attempt_at, external_id,
              match_external_id, last_error, updated_at, finished_at) on public.accounting_push_items to authenticated;
revoke select on public.accounting_push_attempts from authenticated;
grant select (id, business_id, item_id, at, step, http_status, outcome, detail) on public.accounting_push_attempts to authenticated;

-- one delayed push job per business: a later one isn't queued when one is already queued for that time or sooner
create or replace function private.job_enqueue_later(p_name text, p_delay_seconds int)
returns bigint
language plpgsql security definer set search_path = '' as
$$
declare id bigint; biz uuid := private.my_business_id(); d int := greatest(0, least(coalesce(p_delay_seconds, 0), 3600));
begin
  if p_name <> 'accounting_push' then raise exception 'Unknown job type: %', p_name using errcode = '22023'; end if;
  if biz is null then raise exception 'No business' using errcode = '42501'; end if;
  if exists (select 1 from pgmq.q_nochase_jobs q where q.message->>'name' = 'accounting_push' and q.message->>'business_id' = biz::text
               and q.vt <= now() + make_interval(secs => d + 5)) then
    return null;
  end if;
  select pgmq.send('nochase_jobs', jsonb_build_object('name', p_name, 'business_id', biz, 'payload', jsonb_build_object('business_id', biz)), d) into id;
  return id;
end $$;
revoke all on function private.job_enqueue_later(text, int) from public;
grant execute on function private.job_enqueue_later(text, int) to api_user;
