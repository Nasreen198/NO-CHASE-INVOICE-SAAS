-- Milestone 14 fix (found by its own tests, 2026-12-16): Retry on a failed push looks in Xero first. When the invoice is
-- there after all, the row goes to 'blocked' with the match, and from there it's linked. The guard refused that first step.
-- The only change to the function is the line "f = 'failed' and t = 'blocked'".
create or replace function private.invoice_push_guard() returns trigger
  language plpgsql set search_path = '' as $$
declare
  f text := old.status; t text := new.status;
  admin boolean := (select private.my_role()) is not distinct from 'admin';
  me uuid := (select private.current_user_id());
begin
  new.updated_at := now();
  if (new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at)
     and not (f = 'waiting_approval' and t = 'approved')
     and not (admin and f in ('failed', 'blocked') and t = 'waiting_approval' and new.approved_by is null) then
    raise exception 'an approval can''t be changed' using errcode = '42501';
  end if;
  if new.sends < old.sends
     and not (f = 'sending' and t in ('approved', 'unknown', 'failed') and new.sends >= old.sends - 1)
     and not (admin and f in ('failed', 'blocked') and t = 'waiting_approval') then
    raise exception 'the sends count can''t go down here' using errcode = '42501';
  end if;
  if f in ('sent', 'cancelled', 'deleted_in_xero') and new.external_id is distinct from old.external_id then
    raise exception 'a finished push can''t change' using errcode = '42501';
  end if;
  -- the sync (any role may start one) keeps what Xero shows up to date, and notes a draft deleted there
  if f = 'sent' and t in ('sent', 'deleted_in_xero') and new.sends = old.sends then return new; end if;
  if not admin then
    if not (t = 'cancelled' and f in ('waiting_approval', 'approved', 'blocked', 'failed') and old.sends = 0 and old.prepared_by = me) then
      raise exception 'only an Admin changes a push (an Accounts team member may cancel their own)' using errcode = '42501';
    end if;
    return new;
  end if;
  if f = t then return new; end if;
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
     or (f = 'failed' and t = 'blocked') -- a retry that finds the number in Xero: linked, or for a person to decide
     or (f = 'blocked' and t = 'sent' and new.external_id is not distinct from old.match_external_id) then
    return new;
  end if;
  raise exception 'push status can''t change from % to %', f, t using errcode = '42501';
end $$;
revoke execute on function private.invoice_push_guard() from public, anon, authenticated;
