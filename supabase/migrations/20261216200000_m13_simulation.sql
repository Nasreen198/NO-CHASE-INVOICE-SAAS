-- M13: WhatsApp SIMULATION MODE (Nasreen's direction, 2026-12-16, while Meta reviews the account; testing and demo only).
-- A NEW file; the earlier M13 migrations are applied and stay as they are. TEST project first; the demo project only
-- after the tests pass and the Green Gate.
--
-- When an Admin switches it on for a business, that business's WhatsApp messages go to an on-screen phone inside NoChase
-- and never to Meta. Default OFF. The rules below keep simulated and real messages apart:
--   * a simulated client message never opens a REAL 24-hour window (and the other way round);
--   * a simulated reminder never decides where a REAL incoming message is routed;
--   * the audit trail says "simulated" on a simulated send.
alter table public.businesses add column if not exists whatsapp_simulation boolean not null default false;
comment on column public.businesses.whatsapp_simulation is
  'M13: when true, this business''s WhatsApp messages go to the on-screen simulator and never to Meta. Testing and demo only.';

alter table public.deliveries drop constraint if exists deliveries_provider_check;
alter table public.deliveries add constraint deliveries_provider_check check (provider in ('resend', 'twilio', 'meta', 'fake', 'simulation'));
alter table public.whatsapp_outbound drop constraint if exists whatsapp_outbound_provider_check;
alter table public.whatsapp_outbound add constraint whatsapp_outbound_provider_check check (provider in ('meta', 'fake', 'simulation'));

alter table public.whatsapp_messages add column if not exists simulated boolean not null default false;

-- What the on-screen phone shows. Only simulated messages are ever stored here (a real client's words are not).
create table public.whatsapp_simulated_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null,
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  direction text not null check (direction in ('to_client', 'from_client')),
  body text not null check (length(body) <= 4096),
  -- the buttons under a message: [{"id": "...", "title": "..."}]
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete cascade
);
create index whatsapp_simulated_messages_idx on public.whatsapp_simulated_messages (business_id, phone, created_at);
alter table public.whatsapp_simulated_messages enable row level security;
revoke all on public.whatsapp_simulated_messages from anon, authenticated, api_user;
create policy "members read own rows" on public.whatsapp_simulated_messages for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.whatsapp_simulated_messages for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
grant select on public.whatsapp_simulated_messages to authenticated;
grant select, insert on public.whatsapp_simulated_messages to api_user;

-- The 24-hour window: only messages of the kind the business is using now (simulated or real) count.
create or replace function private.whatsapp_window_open(p_business uuid, p_phone text)
returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.whatsapp_messages m join public.businesses b on b.id = m.business_id
                   where m.business_id = p_business and m.from_phone = p_phone and m.received_at > now() - interval '24 hours'
                     and m.simulated = b.whatsapp_simulation) $$;

-- Routing of a REAL incoming message: as before, but a simulated reminder is never a reason to pick a business.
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
       and exists (select 1 from public.deliveries d where d.reminder_id = r.id and d.channel = 'whatsapp' and d.recipient = p_phone
                      and d.provider <> 'simulation');
  end if;
  if biz is null then
    select d.business_id, r.customer_id, r.id into biz, cust, rem
      from public.deliveries d join public.reminders r on r.id = d.reminder_id
     where d.channel = 'whatsapp' and d.recipient = p_phone and d.result::text in ('sent', 'unknown') and d.provider <> 'simulation'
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

-- Recording a send: as in 20261214000300, plus the audit trail says when a send was only simulated.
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
          jsonb_build_object('delivery_id', p_delivery, 'to', d.recipient, 'provider_message_id', p_provider_id, 'channel', d.channel::text)
            || case when d.provider = 'simulation' then '{"simulated": true}'::jsonb else '{}'::jsonb end,
          case when p_result <> 'sent' then left(p_error, 300)
               when d.provider = 'simulation' then 'Simulation: nothing was sent to WhatsApp' end);
  return p_result;
end $$;
