-- M13: the rules Razeen approved on 2026-12-16 (relayed by Nasreen): D83, D84, D86, and Nasreen's direction of
-- 2026-12-16/17 that automatic WhatsApp replies stay OFF until they are explicitly switched on.
-- A NEW file; the earlier M13 migrations are applied and stay as they are. TEST project first; the demo project only
-- after the tests pass and the Green Gate.

-- ---------------------------------------------------------------------------------------------------------------------------
-- 1. Automatic replies: OFF by default, for existing businesses too. An Admin switches them on in Settings (audited).
--    The STOP confirmation is not governed by this switch (D82 condition 4).
alter table public.businesses alter column whatsapp_auto_replies set default false;
update public.businesses set whatsapp_auto_replies = false where whatsapp_auto_replies;

-- ---------------------------------------------------------------------------------------------------------------------------
-- 2. D83: STOP belongs to the PHONE NUMBER, not to one contact of one business.
create table private.whatsapp_suppressed_phones (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  stopped_at timestamptz not null default now(),
  message_id text check (message_id is null or length(message_id) <= 300)
);
revoke all on private.whatsapp_suppressed_phones from public, anon, authenticated, api_user;

create or replace function private.whatsapp_phone_suppressed(p_phone text)
returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.whatsapp_suppressed_phones where phone = p_phone) $$;
revoke all on function private.whatsapp_phone_suppressed(text) from public;
grant execute on function private.whatsapp_phone_suppressed(text) to api_user, nochase_api;

-- Records the STOP at once (a later step that fails can't undo it) and returns every contact with this number, so the API
-- can withdraw waiting reminders and write the audit entry inside each business. Strangers' numbers are not stored.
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
  return query select c.business_id, c.customer_id, c.id, private.daily_job_actor(c.business_id)
                 from public.contacts c where c.phone_e164 = p_phone order by c.business_id, c.id;
end $$;
revoke all on function private.whatsapp_stop_phone(text, text) from public;
grant execute on function private.whatsapp_stop_phone(text, text) to nochase_api;

-- People who already sent STOP (real messages only; a simulated STOP concerns one contact of one business).
insert into private.whatsapp_suppressed_phones (phone, stopped_at, message_id)
select distinct on (phone_e164) phone_e164, whatsapp_opted_out_at, whatsapp_opt_out_message_id from public.contacts
 where whatsapp_opted_out_source = 'customer_stop' and phone_e164 is not null and coalesce(whatsapp_opt_out_message_id, '') not like 'sim.%'
 order by phone_e164, whatsapp_opted_out_at
on conflict (phone) do nothing;

-- The database keeps the rule, whatever the code does: a contact with a stopped number is opted out, also when the number is
-- typed into a new contact later, and an opt-out that came from the client can't be cleared.
create or replace function private.contacts_whatsapp_guard()
returns trigger language plpgsql security definer set search_path = '' as
$$
begin
  if tg_op = 'UPDATE' and old.whatsapp_opted_out_source = 'customer_stop' and old.phone_e164 is not distinct from new.phone_e164
     and old.phone_e164 is not null and new.whatsapp_opted_out_at is null then
    new.whatsapp_opted_out_at := old.whatsapp_opted_out_at;
    new.whatsapp_opted_out_source := old.whatsapp_opted_out_source;
    new.whatsapp_opt_out_message_id := old.whatsapp_opt_out_message_id;
    new.preferred_channel := 'email';
  end if;
  if new.phone_e164 is not null and new.whatsapp_opted_out_at is null
     and (tg_op = 'INSERT' or new.phone_e164 is distinct from old.phone_e164 or new.whatsapp_opt_in_at is distinct from old.whatsapp_opt_in_at
          or new.preferred_channel is distinct from old.preferred_channel)
     and private.whatsapp_phone_suppressed(new.phone_e164) then
    new.whatsapp_opted_out_at := now();
    new.whatsapp_opted_out_source := 'customer_stop';
    new.preferred_channel := 'email';
  end if;
  return new;
end $$;
revoke all on function private.contacts_whatsapp_guard() from public;
create trigger contacts_whatsapp_guard before insert or update of phone_e164, whatsapp_opt_in_at, whatsapp_opted_out_at, preferred_channel
  on public.contacts for each row execute function private.contacts_whatsapp_guard();

-- ---------------------------------------------------------------------------------------------------------------------------
-- 3. D83: typed words go to a business only when exactly ONE business can be the answer.
--    a) a tap carries its reminder: that reminder's business (unchanged);
--    b) words: the business with an open question for this number; else the only business that has messaged it; else the only
--       business with a recorded opt-in. More than one at a step = {"ambiguous": true}: held, shown to no business.
create or replace function private.whatsapp_route(p_phone text, p_reminder uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as
$$
declare biz uuid; cust uuid; rem uuid; con uuid; found_biz uuid[];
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
    select array_agg(distinct w.business_id) into found_biz from public.whatsapp_reply_items w
     where w.from_phone = p_phone and w.status = 'collecting' and (w.expires_at is null or w.expires_at > now())
       and coalesce(w.source_message_id, '') not like 'sim.%';
    if cardinality(found_biz) > 1 then return jsonb_build_object('ambiguous', true); end if;
    if cardinality(found_biz) = 1 then
      select w.business_id, w.customer_id, w.reminder_id, w.contact_id into biz, cust, rem, con from public.whatsapp_reply_items w
       where w.business_id = found_biz[1] and w.from_phone = p_phone and w.status = 'collecting' and (w.expires_at is null or w.expires_at > now())
         and coalesce(w.source_message_id, '') not like 'sim.%'
       order by w.created_at desc limit 1;
    end if;
  end if;
  if biz is null then
    select array_agg(distinct d.business_id) into found_biz from public.deliveries d
     where d.channel = 'whatsapp' and d.recipient = p_phone and d.result::text in ('sent', 'unknown') and d.provider <> 'simulation';
    if cardinality(found_biz) > 1 then return jsonb_build_object('ambiguous', true); end if;
    if cardinality(found_biz) = 1 then
      select d.business_id, r.customer_id, r.id into biz, cust, rem
        from public.deliveries d join public.reminders r on r.id = d.reminder_id
       where d.business_id = found_biz[1] and d.channel = 'whatsapp' and d.recipient = p_phone and d.result::text in ('sent', 'unknown') and d.provider <> 'simulation'
       order by d.attempted_at desc limit 1;
    end if;
  end if;
  if biz is null then
    select array_agg(distinct c.business_id) into found_biz from public.contacts c
     where c.phone_e164 = p_phone and c.whatsapp_opt_in_at is not null and c.whatsapp_opted_out_at is null;
    if cardinality(found_biz) > 1 then return jsonb_build_object('ambiguous', true); end if;
    if cardinality(found_biz) = 1 then
      select c.business_id, c.customer_id, c.id into biz, cust, con from public.contacts c
       where c.business_id = found_biz[1] and c.phone_e164 = p_phone and c.whatsapp_opt_in_at is not null and c.whatsapp_opted_out_at is null
       order by c.whatsapp_opt_in_at desc limit 1;
    end if;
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

-- The messages held because more than one business could be meant. NoChase staff only; no business can read them.
-- The client's words are erased when the message is handed to a business or dismissed.
create table private.whatsapp_held_messages (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  provider_message_id text not null unique check (length(provider_message_id) between 1 and 300),
  kind text not null check (kind in ('text', 'tap', 'other')),
  body text check (body is null or length(body) <= 4096),
  received_at timestamptz not null default now(),
  status text not null default 'held' check (status in ('held', 'assigned', 'dismissed')),
  assigned_business uuid references public.businesses (id) on delete set null,
  decided_by uuid references auth.users (id),
  decided_at timestamptz
);
create index whatsapp_held_open_idx on private.whatsapp_held_messages (received_at) where status = 'held';
revoke all on private.whatsapp_held_messages from public, anon, authenticated, api_user;

create or replace function private.whatsapp_hold_message(p_phone text, p_message_id text, p_kind text, p_body text, p_at double precision)
returns boolean language plpgsql volatile security definer set search_path = '' as
$$
declare n int;
begin
  insert into private.whatsapp_held_messages (phone, provider_message_id, kind, body, received_at)
  values (p_phone, p_message_id, p_kind, left(p_body, 4096), coalesce(to_timestamp(p_at), now()))
  on conflict (provider_message_id) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function private.whatsapp_hold_message(text, text, text, text, double precision) from public;
grant execute on function private.whatsapp_hold_message(text, text, text, text, double precision) to nochase_api;

-- The businesses a held message could be for, with the client it would be filed under.
create or replace function private.whatsapp_held_candidates(p_phone text)
returns table (business_id uuid, business_name text, customer_id uuid, contact_id uuid, reminder_id uuid)
language sql stable security definer set search_path = '' as
$$
  select distinct on (x.business_id) x.business_id, b.name, x.customer_id,
         (select c.id from public.contacts c where c.business_id = x.business_id and c.customer_id = x.customer_id and c.phone_e164 = p_phone order by c.is_billing desc, c.created_at limit 1),
         x.reminder_id
    from (
      select d.business_id, r.customer_id, r.id as reminder_id, d.attempted_at as at, 1 as pri
        from public.deliveries d join public.reminders r on r.id = d.reminder_id
       where d.channel = 'whatsapp' and d.recipient = p_phone and d.result::text in ('sent', 'unknown') and d.provider <> 'simulation'
      union all
      select c.business_id, c.customer_id, null::uuid, c.whatsapp_opt_in_at, 2 from public.contacts c
       where c.phone_e164 = p_phone and c.whatsapp_opt_in_at is not null
    ) x join public.businesses b on b.id = x.business_id
   order by x.business_id, x.pri, x.at desc
$$;
revoke all on function private.whatsapp_held_candidates(text) from public;

create or replace function private.whatsapp_held_list()
returns jsonb language plpgsql stable security definer set search_path = '' as
$$
begin
  if not private.is_staff() then raise exception 'NoChase staff only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'phone_end', right(h.phone, 4), 'kind', h.kind, 'body', h.body, 'received_at', h.received_at,
      'businesses', coalesce((select jsonb_agg(jsonb_build_object('id', c.business_id, 'name', c.business_name) order by c.business_name) from private.whatsapp_held_candidates(h.phone) c), '[]'::jsonb))
      order by h.received_at)
    from (select * from private.whatsapp_held_messages where status = 'held' order by received_at limit 100) h), '[]'::jsonb);
end $$;
revoke all on function private.whatsapp_held_list() from public;
grant execute on function private.whatsapp_held_list() to api_user;

-- What the API needs to file a held message under the chosen business. Only a business that could be meant is accepted.
create or replace function private.whatsapp_held_open(p_id uuid, p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as
$$
declare h record; c record;
begin
  if not private.is_staff() then raise exception 'NoChase staff only' using errcode = '42501'; end if;
  select * into h from private.whatsapp_held_messages where id = p_id and status = 'held';
  if not found then return null; end if;
  select * into c from private.whatsapp_held_candidates(h.phone) x where x.business_id = p_business;
  if not found then return jsonb_build_object('not_a_candidate', true); end if;
  return jsonb_build_object('message_id', h.provider_message_id, 'phone', h.phone, 'kind', h.kind, 'body', h.body, 'at', extract(epoch from h.received_at),
    'route', jsonb_build_object('business_id', c.business_id, 'customer_id', c.customer_id, 'contact_id', c.contact_id, 'reminder_id', c.reminder_id,
                                'actor', private.daily_job_actor(c.business_id)));
end $$;
revoke all on function private.whatsapp_held_open(uuid, uuid) from public;
grant execute on function private.whatsapp_held_open(uuid, uuid) to api_user;

create or replace function private.whatsapp_held_close(p_id uuid, p_business uuid)
returns boolean language plpgsql volatile security definer set search_path = '' as
$$
declare n int;
begin
  if not private.is_staff() then raise exception 'NoChase staff only' using errcode = '42501'; end if;
  update private.whatsapp_held_messages set status = case when p_business is null then 'dismissed' else 'assigned' end, assigned_business = p_business,
         body = null, decided_by = private.current_user_id(), decided_at = now()
   where id = p_id and status = 'held';
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function private.whatsapp_held_close(uuid, uuid) from public;
grant execute on function private.whatsapp_held_close(uuid, uuid) to api_user;

-- ---------------------------------------------------------------------------------------------------------------------------
-- 4. D86: one client can't use up everyone's messages: how many automatic replies this number got today (all businesses).
create or replace function private.whatsapp_auto_replies_today(p_phone text)
returns int language sql stable security definer set search_path = '' as
$$ select count(*)::int from public.whatsapp_outbound
    where to_phone = p_phone and kind <> 'stop_ack' and provider <> 'simulation' and result in ('sent', 'pending', 'unknown')
      and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' $$;
revoke all on function private.whatsapp_auto_replies_today(text) from public;
grant execute on function private.whatsapp_auto_replies_today(text) to api_user;

-- ---------------------------------------------------------------------------------------------------------------------------
-- 5. V13-04: Meta can report on a message before we have stored its id. Then Meta is asked to repeat the report (it is not lost).
create or replace function private.whatsapp_send_in_progress(p_phone text, p_provider_id text)
returns boolean language sql stable security definer set search_path = '' as
$$ select not exists (select 1 from public.deliveries where provider_message_id = p_provider_id)
   and not exists (select 1 from public.whatsapp_outbound where provider_message_id = p_provider_id)
   and (exists (select 1 from public.deliveries where channel = 'whatsapp' and recipient = p_phone and result::text = 'pending' and provider <> 'simulation'
                     and attempted_at > now() - interval '2 minutes')
       or exists (select 1 from public.whatsapp_outbound where to_phone = p_phone and result = 'pending' and provider <> 'simulation'
                     and created_at > now() - interval '2 minutes')) $$;
revoke all on function private.whatsapp_send_in_progress(text, text) from public;
grant execute on function private.whatsapp_send_in_progress(text, text) to nochase_api;
