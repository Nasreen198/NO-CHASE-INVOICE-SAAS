-- Milestone 5 audit fixes (V5-xx). Migration 1700 stays unchanged.

-- V5-02: a timeout or network error does not prove the email was NOT sent. Such attempts are 'unknown', never 'failed'.
alter type public.delivery_result add value if not exists 'unknown';

-- V5-01/02: the first attempt's time bounds safe retries (Resend keeps an idempotency key for 24 h), and the person
-- who claimed the send is the only one who can record its outcome (even if their role changes mid-send, V5-04).
alter table public.deliveries add column if not exists first_attempted_at timestamptz;
update public.deliveries set first_attempted_at = attempted_at where first_attempted_at is null;
alter table public.deliveries alter column first_attempted_at set default now();
alter table public.deliveries add column if not exists claimed_by uuid references auth.users (id);

-- V5-04: phase 3 of a send records what the provider said. It runs as the owner so that a role change between the
-- provider call and this step can't leave the delivery "pending" forever; it only completes a PENDING delivery that
-- the same person claimed, and it never sends anything.
create or replace function private.complete_delivery(p_delivery uuid, p_result text, p_provider_id text, p_error text)
returns text
language plpgsql security definer set search_path = '' as
$$
declare d record; me uuid := private.current_user_id();
begin
  if p_result not in ('sent', 'failed', 'unknown') then raise exception 'bad result' using errcode = '22023'; end if;
  select * into d from public.deliveries where id = p_delivery for update;
  if not found or d.result::text <> 'pending' then return 'not_pending'; end if;
  if d.claimed_by is null or d.claimed_by is distinct from me then return 'not_yours'; end if;
  update public.deliveries set result = p_result::public.delivery_result, provider_message_id = p_provider_id,
         error = left(p_error, 500), completed_at = now() where id = p_delivery;
  if p_result = 'sent' then
    update public.reminders set status = 'sent', block_reason = null, sent_at = now(), updated_at = now() where id = d.reminder_id;
    update public.invoices i set reminder_count = reminder_count + 1, last_reminder_at = now()
      from public.reminder_invoices ri where ri.reminder_id = d.reminder_id and ri.invoice_id = i.id and i.business_id = d.business_id;
    update public.approvals set invalidated_at = now(), invalidated_reason = 'Used: sent' where reminder_id = d.reminder_id and invalidated_at is null;
  else
    update public.reminders set status = 'failed', updated_at = now(),
           block_reason = case when p_result = 'unknown'
             then 'Not sure it was sent (no clear answer from the email provider). Check the test inbox before trying again.'
             else 'Not sent: the email provider refused it. Nothing is retried automatically.' end
     where id = d.reminder_id;
  end if;
  insert into public.audit_events (business_id, actor, entity, entity_id, action, after, reason)
  values (d.business_id, me, 'reminder', d.reminder_id,
          case p_result when 'sent' then 'reminder_sent' when 'unknown' then 'send_unknown' else 'send_failed' end,
          jsonb_build_object('delivery_id', p_delivery, 'to', d.recipient, 'provider_message_id', p_provider_id),
          case when p_result = 'sent' then null else left(p_error, 300) end);
  return p_result;
end $$;
revoke all on function private.complete_delivery(uuid, text, text, text) from public;
grant execute on function private.complete_delivery(uuid, text, text, text) to api_user;
