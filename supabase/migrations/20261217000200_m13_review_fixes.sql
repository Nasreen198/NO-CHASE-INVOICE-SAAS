-- M13: fixes from the independent review of 2026-12-16 (RV-1 to RV-5). A NEW file; earlier migrations stay as they are.
-- TEST project first; the demo project only after the tests pass.

-- RV-1: Meta can repeat a message that a business has already handled. Routing looks at what is open NOW, so the repeat could
-- be sent elsewhere or held for staff, who might give one business's words to another. A message any business has is finished.
create index whatsapp_messages_provider_idx on public.whatsapp_messages (provider_message_id);
create or replace function private.whatsapp_message_seen(p_message_id text)
returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.whatsapp_messages where provider_message_id = p_message_id) $$;
revoke all on function private.whatsapp_message_seen(text) from public;
grant execute on function private.whatsapp_message_seen(text) to nochase_api;

-- RV-2: the one STOP confirmation names a business. The business that wrote to this number last comes first.
create or replace function private.whatsapp_stop_phone(p_phone text, p_message_id text)
returns table (business_id uuid, customer_id uuid, contact_id uuid, actor uuid)
language plpgsql volatile security definer set search_path = '' as
$$
begin
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{6,14}$' then return; end if;
  if exists (select 1 from public.contacts c where c.phone_e164 = p_phone)
     or exists (select 1 from public.deliveries d where d.channel = 'whatsapp' and d.recipient = p_phone and d.provider <> 'simulation') then
    insert into private.whatsapp_suppressed_phones (phone, message_id) values (p_phone, left(p_message_id, 300)) on conflict (phone) do nothing;
  end if;
  return query
    select c.business_id, c.customer_id, c.id, private.daily_job_actor(c.business_id)
      from public.contacts c
      left join lateral (select max(d.attempted_at) as at from public.deliveries d
                          where d.business_id = c.business_id and d.channel = 'whatsapp' and d.recipient = p_phone
                            and d.result::text in ('sent', 'unknown') and d.provider <> 'simulation') w on true
     where c.phone_e164 = p_phone order by w.at desc nulls last, c.business_id, c.id;
end $$;

-- RV-3: one confirmation a day per number, whichever business sent it, so repeating STOP can't use up the shared limit.
create or replace function private.whatsapp_stop_confirmed_today(p_phone text, p_key text)
returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.whatsapp_outbound
    where to_phone = p_phone and kind = 'stop_ack' and provider <> 'simulation' and result in ('sent', 'pending', 'unknown') and idempotency_key <> p_key
      and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') $$;
revoke all on function private.whatsapp_stop_confirmed_today(text, text) from public;
grant execute on function private.whatsapp_stop_confirmed_today(text, text) to api_user;

-- RV-5: a STOP pressed on the on-screen phone is a test, not the client's word. It can be undone by recording a new opt-in;
-- a real STOP never can (the stopped number itself is checked as well).
create or replace function private.contacts_whatsapp_guard()
returns trigger language plpgsql security definer set search_path = '' as
$$
begin
  if tg_op = 'UPDATE' and old.whatsapp_opted_out_source = 'customer_stop' and coalesce(old.whatsapp_opt_out_message_id, '') not like 'sim.%'
     and old.phone_e164 is not distinct from new.phone_e164 and old.phone_e164 is not null and new.whatsapp_opted_out_at is null then
    new.whatsapp_opted_out_at := old.whatsapp_opted_out_at;
    new.whatsapp_opted_out_source := old.whatsapp_opted_out_source;
    new.whatsapp_opt_out_message_id := old.whatsapp_opt_out_message_id;
    new.preferred_channel := 'email';
  end if;
  if new.phone_e164 is not null and new.whatsapp_opted_out_at is null
     and (tg_op = 'INSERT' or new.phone_e164 is distinct from old.phone_e164 or new.whatsapp_opt_in_at is distinct from old.whatsapp_opt_in_at
          or new.whatsapp_opted_out_at is distinct from old.whatsapp_opted_out_at or new.preferred_channel is distinct from old.preferred_channel)
     and private.whatsapp_phone_suppressed(new.phone_e164) then
    new.whatsapp_opted_out_at := now();
    new.whatsapp_opted_out_source := 'customer_stop';
    new.preferred_channel := 'email';
  end if;
  return new;
end $$;
