-- M13 audit fixes (docs/implementation/milestone-13-whatsapp/validation-report.md). A NEW file: the two earlier M13 migrations are applied and stay as they are.
-- Applied to the TEST project first; the demo project only after the tests pass and the Green Gate.

-- ---------------------------------------------------------------------------------------------------------------------------
-- V13-03: a WhatsApp delivery that Meta reported as failed kept delivery_status = 'failed' when a person re-approved and sent
-- the same reminder again. The retry reuses the delivery row (same idempotency key), the API may not change delivery_status
-- (column grants), and private.whatsapp_delivery_status treats 'failed' as final, so every later Meta event for the NEW message
-- (delivered, read, a second failure) was ignored. complete_delivery now clears both Meta fields for a WhatsApp delivery when the
-- attempt completes, so the row starts clean for the new message. Email is untouched. Everything else in the function is exactly
-- as in 20261214000100_m13_whatsapp.sql.
create or replace function private.complete_delivery(p_delivery uuid, p_result text, p_provider_id text, p_error text)
returns text
language plpgsql security definer set search_path = '' as
$$
declare d record; me uuid := private.current_user_id(); who text;
begin
  if p_result not in ('sent', 'failed', 'unknown') then raise exception 'bad result' using errcode = '22023'; end if;
  select * into d from public.deliveries where id = p_delivery for update;
  if not found or d.result::text <> 'pending' then return 'not_pending'; end if;
  if d.claimed_by is null or d.claimed_by is distinct from me then return 'not_yours'; end if;
  who := case d.channel::text when 'whatsapp' then 'WhatsApp' else 'the email provider' end;
  update public.deliveries set result = p_result::public.delivery_result, provider_message_id = p_provider_id,
         error = left(p_error, 500), completed_at = now(),
         delivery_status = case when d.channel::text = 'whatsapp' then null else delivery_status end,
         delivery_error_code = case when d.channel::text = 'whatsapp' then null else delivery_error_code end
   where id = p_delivery;
  if p_result = 'sent' then
    update public.reminders set status = 'sent', block_reason = null, sent_at = now(), updated_at = now() where id = d.reminder_id;
    update public.invoices i set reminder_count = reminder_count + 1, last_reminder_at = now()
      from public.reminder_invoices ri where ri.reminder_id = d.reminder_id and ri.invoice_id = i.id and i.business_id = d.business_id;
    update public.approvals set invalidated_at = now(), invalidated_reason = 'Used: sent' where reminder_id = d.reminder_id and invalidated_at is null;
  else
    update public.reminders set status = 'failed', updated_at = now(),
           block_reason = case when p_result = 'unknown'
             then 'Not sure it was sent (no clear answer from ' || who || '). ' ||
                  case d.channel::text when 'whatsapp' then 'Check the test phone' else 'Check the test inbox' end || ' before trying again.'
             else 'Not sent: ' || who || ' refused it. Nothing is retried automatically.' end
     where id = d.reminder_id;
  end if;
  insert into public.audit_events (business_id, actor, entity, entity_id, action, after, reason)
  values (d.business_id, me, 'reminder', d.reminder_id,
          case p_result when 'sent' then 'reminder_sent' when 'unknown' then 'send_unknown' else 'send_failed' end,
          jsonb_build_object('delivery_id', p_delivery, 'to', d.recipient, 'provider_message_id', p_provider_id, 'channel', d.channel::text),
          case when p_result = 'sent' then null else left(p_error, 300) end);
  return p_result;
end $$;
revoke all on function private.complete_delivery(uuid, text, text, text) from public;
grant execute on function private.complete_delivery(uuid, text, text, text) to api_user;

-- ---------------------------------------------------------------------------------------------------------------------------
-- V13-11: the owner lookup behind the "cross_tenant_access_refused" security event, for a WhatsApp reply item, like
-- private.contact_business / reminder_business and the other lookups of the same shape (same grants).
create or replace function private.whatsapp_item_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.whatsapp_reply_items where id = x $$;
revoke execute on function private.whatsapp_item_business(uuid) from public, anon, authenticated;
grant execute on function private.whatsapp_item_business(uuid) to api_user;
