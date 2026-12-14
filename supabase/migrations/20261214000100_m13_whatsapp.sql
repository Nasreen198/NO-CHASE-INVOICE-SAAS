-- M13: WhatsApp reminders (Meta Cloud API) and customer replies that a person reviews (D79, D81, D82).
-- Nothing here sends anything. Customer replies are PROPOSALS: a person approves them before any promise or hold exists.

-- A customer's open question pauses reminders until a person resolves it and resumes follow-up.
alter type public.hold_type add value if not exists 'customer_query';

-- Meta's Cloud API as a provider of deliveries.
alter table public.deliveries drop constraint if exists deliveries_provider_check;
alter table public.deliveries add constraint deliveries_provider_check check (provider in ('resend', 'twilio', 'meta', 'fake'));

-- Opt-in evidence (who recorded it, the wording shown) and opt-out evidence (who or what, and the message).
alter table public.contacts add column if not exists whatsapp_opt_in_wording text
  check (whatsapp_opt_in_wording is null or length(whatsapp_opt_in_wording) <= 500);
alter table public.contacts add column if not exists whatsapp_opt_in_by uuid references auth.users (id);
alter table public.contacts add column if not exists whatsapp_opted_out_source text
  check (whatsapp_opted_out_source in ('customer_stop', 'business'));
alter table public.contacts add column if not exists whatsapp_opt_out_message_id text
  check (whatsapp_opt_out_message_id is null or length(whatsapp_opt_out_message_id) <= 300);
alter table public.deliveries add column if not exists delivery_error_code int;

-- ---------------------------------------------------------------- inbound markers (no message text)
-- One row per message a client sent us: the 24-hour window and duplicate protection (a repeated webhook changes nothing).
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid,
  contact_id uuid,
  from_phone text not null check (from_phone ~ '^\+[1-9][0-9]{6,14}$'),
  provider_message_id text not null check (length(provider_message_id) between 1 and 300),
  kind text not null check (kind in ('text', 'button', 'list', 'stop', 'other')),
  received_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (business_id, provider_message_id),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete cascade
);
create index whatsapp_messages_window_idx on public.whatsapp_messages (business_id, from_phone, received_at desc);
alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_messages from anon, authenticated, api_user;
create policy "members read own rows" on public.whatsapp_messages for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.whatsapp_messages for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
grant select on public.whatsapp_messages to authenticated;
grant select, insert on public.whatsapp_messages to api_user;

-- ---------------------------------------------------------------- reply items: what a client answered, for a person to review
create table public.whatsapp_reply_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null,
  contact_id uuid,
  reminder_id uuid references public.reminders (id) on delete set null,
  from_phone text not null check (from_phone ~ '^\+[1-9][0-9]{6,14}$'),
  invoice_ids uuid[] not null default '{}',
  kind text not null check (kind in ('promise', 'more_time', 'query', 'payment_report', 'other')),
  -- collecting: we asked the client for details; pending: a person must review; the rest are the person's decision
  status text not null default 'collecting' check (status in ('collecting', 'pending', 'approved', 'rejected', 'resolved', 'dismissed')),
  attempts int not null default 0,
  proposed_date date,
  date_sure boolean not null default false,
  detail text check (detail is null or length(detail) <= 1000),
  reference text check (reference is null or length(reference) <= 200),
  source_message_id text check (source_message_id is null or length(source_message_id) <= 300),
  response_id uuid,
  hold_ids uuid[] not null default '{}',
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 500),
  resumed_by uuid references auth.users (id),
  resumed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete cascade
);
create index whatsapp_items_open_idx on public.whatsapp_reply_items (business_id, status, created_at desc);
create index whatsapp_items_collecting_idx on public.whatsapp_reply_items (business_id, from_phone) where status = 'collecting';
alter table public.whatsapp_reply_items enable row level security;
revoke all on public.whatsapp_reply_items from anon, authenticated, api_user;
create policy "members read own rows" on public.whatsapp_reply_items for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.whatsapp_reply_items for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
create policy "api: members update own rows" on public.whatsapp_reply_items for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
grant select on public.whatsapp_reply_items to authenticated;
grant select, insert, update on public.whatsapp_reply_items to api_user;

-- ---------------------------------------------------------------- service replies we send after a client's tap
-- Fixed wording only (a question for a date, a thank-you, a stop confirmation). They are never reminders. Each one is
-- logged with an idempotency key (so a repeated webhook can't send it twice) and counts towards the daily limit.
create table public.whatsapp_outbound (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  to_phone text not null check (to_phone ~ '^\+[1-9][0-9]{6,14}$'),
  item_id uuid references public.whatsapp_reply_items (id) on delete set null,
  kind text not null check (kind in ('ask_details', 'retry_date', 'options', 'ack', 'stop_ack')),
  provider text not null check (provider in ('meta', 'fake')),
  idempotency_key text not null unique,
  result text not null check (result in ('pending', 'sent', 'failed', 'unknown', 'skipped')),
  skipped_reason text check (skipped_reason is null or length(skipped_reason) <= 300),
  provider_message_id text,
  delivery_status text,
  error text check (error is null or length(error) <= 500),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index whatsapp_outbound_day_idx on public.whatsapp_outbound (created_at) where result in ('sent', 'pending');
alter table public.whatsapp_outbound enable row level security;
revoke all on public.whatsapp_outbound from anon, authenticated, api_user;
create policy "members read own rows" on public.whatsapp_outbound for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members add own rows" on public.whatsapp_outbound for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'));
create policy "api: members update own rows" on public.whatsapp_outbound for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
grant select on public.whatsapp_outbound to authenticated;
grant select, insert, update on public.whatsapp_outbound to api_user;

-- ---------------------------------------------------------------- account health (Meta's account, not a business's)
create table private.whatsapp_health (
  id int primary key default 1 check (id = 1),
  last_error_code int,
  last_error_title text,
  last_error_at timestamptz,
  last_ok_at timestamptz
);
insert into private.whatsapp_health (id) values (1) on conflict do nothing;

create or replace function private.whatsapp_health_get()
returns jsonb language sql stable security definer set search_path = '' as
$$ select to_jsonb(h) - 'id' from private.whatsapp_health h where id = 1 $$;
revoke all on function private.whatsapp_health_get() from public;
grant execute on function private.whatsapp_health_get() to api_user, nochase_api;

-- ---------------------------------------------------------------- functions
-- Has this client written to us in the last 24 hours? Free text is allowed only then; otherwise an approved template.
create or replace function private.whatsapp_window_open(p_business uuid, p_phone text)
returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.whatsapp_messages
                   where business_id = p_business and from_phone = p_phone and received_at > now() - interval '24 hours') $$;
revoke all on function private.whatsapp_window_open(uuid, text) from public;
grant execute on function private.whatsapp_window_open(uuid, text) to api_user, nochase_api;

-- ONE daily limit for the whole account, across email and WhatsApp (reminders and service replies together).
create or replace function private.messages_sent_today()
returns int language sql stable security definer set search_path = '' as
$$
  with d as (select date_trunc('day', now() at time zone 'utc') at time zone 'utc' as t)
  select ((select count(*) from public.deliveries x, d where x.result::text in ('sent', 'pending') and x.attempted_at >= d.t)
        + (select count(*) from public.whatsapp_outbound o, d where o.result in ('sent', 'pending') and o.created_at >= d.t))::int
$$;
revoke all on function private.messages_sent_today() from public;
grant execute on function private.messages_sent_today() to api_user;

-- Who is this WhatsApp message from? The signed webhook has no signed-in user, so it asks which business sent that
-- client a reminder (the button carries the reminder id; free text uses the latest reminder to that number).
-- Returns null when the number is unknown: nothing is stored for strangers.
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
  if biz is null then return null; end if;
  select c.id into con from public.contacts c
   where c.business_id = biz and c.customer_id = cust and c.phone_e164 = p_phone
   order by c.is_billing desc, c.created_at limit 1;
  return jsonb_build_object('business_id', biz, 'customer_id', cust, 'contact_id', con, 'reminder_id', rem,
                            'actor', private.daily_job_actor(biz));
end $$;
revoke all on function private.whatsapp_route(text, uuid) from public;
grant execute on function private.whatsapp_route(text, uuid) to nochase_api;

-- Meta's delivery status for a message we sent: sent -> delivered -> read, or failed. Never goes backwards, repeats
-- change nothing. A failure after Meta accepted the message (for example 131031, account locked) turns the reminder
-- into "failed" and gives the reminder window back: a message that never arrived must not count as "reminded".
create or replace function private.whatsapp_delivery_status(p_provider_id text, p_status text, p_code int, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as
$$
declare d record; cur int; new_rank int;
begin
  if coalesce(length(p_provider_id), 0) = 0 or p_status not in ('sent', 'delivered', 'read', 'failed') then return null; end if;
  if p_status = 'failed' and p_code is not null then
    insert into private.whatsapp_health (id, last_error_code, last_error_title, last_error_at)
    values (1, p_code, left(p_title, 200), now())
    on conflict (id) do update set last_error_code = excluded.last_error_code, last_error_title = excluded.last_error_title, last_error_at = excluded.last_error_at;
  elsif p_status in ('sent', 'delivered', 'read') then
    update private.whatsapp_health set last_ok_at = now() where id = 1;
  end if;
  new_rank := case p_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end;

  select * into d from public.deliveries where provider_message_id = p_provider_id and channel = 'whatsapp' for update;
  if not found then
    update public.whatsapp_outbound set delivery_status = p_status,
           error = case when p_status = 'failed' then left('WhatsApp ' || coalesce(p_code::text, '?') || ': ' || coalesce(p_title, ''), 500) else error end
     where provider_message_id = p_provider_id and coalesce(delivery_status, '') <> p_status
       and coalesce(delivery_status, '') not in ('delivered', 'read', 'failed');
    return null;
  end if;
  cur := case coalesce(d.delivery_status, '') when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else 0 end;
  if cur = 9 or (p_status <> 'failed' and new_rank <= cur) or (p_status = 'failed' and cur >= 2) then
    return jsonb_build_object('applied', false, 'business_id', d.business_id, 'reminder_id', d.reminder_id, 'recipient', d.recipient);
  end if;

  if p_status <> 'failed' then
    update public.deliveries set delivery_status = p_status where id = d.id;
    return jsonb_build_object('applied', true, 'failed', false, 'business_id', d.business_id, 'reminder_id', d.reminder_id, 'recipient', d.recipient);
  end if;

  update public.deliveries set delivery_status = 'failed', result = 'failed', delivery_error_code = p_code,
         error = left('WhatsApp ' || coalesce(p_code::text, '?') || ': ' || coalesce(p_title, ''), 500),
         completed_at = coalesce(completed_at, now())
   where id = d.id;
  update public.reminders set status = 'failed', updated_at = now(),
         block_reason = 'WhatsApp could not deliver this message (' || coalesce(p_code::text, 'no code') || '). Nothing is retried automatically.'
   where id = d.reminder_id and status in ('sent', 'queued');
  -- give the reminder window back: recompute from the reminders that really went out
  update public.invoices i set
         last_reminder_at = (select max(r.sent_at) from public.reminders r join public.reminder_invoices ri on ri.reminder_id = r.id
                              where ri.invoice_id = i.id and r.status = 'sent'),
         reminder_count = (select count(*) from public.reminders r join public.reminder_invoices ri on ri.reminder_id = r.id
                            where ri.invoice_id = i.id and r.status = 'sent')
   from public.reminder_invoices ri2 where ri2.reminder_id = d.reminder_id and ri2.invoice_id = i.id and i.business_id = d.business_id;
  insert into public.audit_events (business_id, actor, entity, entity_id, action, after, reason)
  values (d.business_id, null, 'reminder', d.reminder_id, 'whatsapp_delivery_failed',
          jsonb_build_object('delivery_id', d.id, 'code', p_code, 'to', d.recipient), left(coalesce(p_title, ''), 300));
  return jsonb_build_object('applied', true, 'failed', true, 'code', p_code, 'business_id', d.business_id,
                            'reminder_id', d.reminder_id, 'recipient', d.recipient);
end $$;
revoke all on function private.whatsapp_delivery_status(text, text, int, text) from public;
grant execute on function private.whatsapp_delivery_status(text, text, int, text) to nochase_api;

-- complete_delivery: the same as before, but the failure wording names the right channel.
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
         error = left(p_error, 500), completed_at = now() where id = p_delivery;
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
