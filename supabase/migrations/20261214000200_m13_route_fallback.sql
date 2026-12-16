-- M13: a contact who agreed to WhatsApp but has never been sent a WhatsApp reminder can still write to us, and above all
-- can write STOP. Route such a message to the business that recorded the opt-in (the most recent one), so STOP is honoured.
-- Everything else about routing is unchanged (a button carries its reminder; free text uses the latest reminder to that number).
create or replace function private.whatsapp_route(p_phone text, p_reminder uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as
$$
declare biz uuid; cust uuid; rem uuid; con uuid;
begin
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{6,14}$' then return null; end if;
  if p_reminder is not null then
    select r.business_id, r.customer_id, r.id into biz, cust, rem
      from public.reminders r
     where r.id = p_reminder and r.channel = 'whatsapp'
       and exists (select 1 from public.deliveries d where d.reminder_id = r.id and d.channel = 'whatsapp' and d.recipient = p_phone);
  end if;
  if biz is null then
    select d.business_id, r.customer_id, r.id into biz, cust, rem
      from public.deliveries d join public.reminders r on r.id = d.reminder_id
     where d.channel = 'whatsapp' and d.recipient = p_phone and d.result::text in ('sent', 'unknown')
     order by d.attempted_at desc limit 1;
  end if;
  if biz is null then
    -- no reminder was ever sent to this number: a contact with a recorded WhatsApp opt-in (and no opt-out yet)
    select c.business_id, c.customer_id, c.id into biz, cust, con
      from public.contacts c
     where c.phone_e164 = p_phone and c.whatsapp_opt_in_at is not null and c.whatsapp_opted_out_at is null
     order by c.whatsapp_opt_in_at desc limit 1;
  end if;
  if biz is null then return null; end if;
  if con is null then
    select c.id into con from public.contacts c
     where c.business_id = biz and c.customer_id = cust and c.phone_e164 = p_phone
     order by c.is_billing desc, c.created_at limit 1;
  end if;
  return jsonb_build_object('business_id', biz, 'customer_id', cust, 'contact_id', con, 'reminder_id', rem,
                            'actor', private.daily_job_actor(biz));
end $$;
revoke all on function private.whatsapp_route(text, uuid) from public;
grant execute on function private.whatsapp_route(text, uuid) to nochase_api;
