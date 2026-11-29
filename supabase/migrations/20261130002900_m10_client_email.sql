-- Milestone 10 (D67): client email inside NoChase through Composio. One business mailbox, read only.
-- NoChase keeps NO email content: only the connection (Composio's id, the mailbox address) and small markers for
-- new client emails (message id, sender, time, client). Tokens stay at Composio.

create table public.mail_connections (
  business_id uuid primary key references public.businesses (id) on delete cascade,  -- one mailbox per business
  provider text not null check (provider in ('gmail', 'outlook')),
  connected_account_id text not null check (length(connected_account_id) between 1 and 200),
  mailbox_email text check (mailbox_email is null or length(mailbox_email) <= 254),
  status text not null check (status in ('pending', 'connected', 'failed', 'disconnected')),
  connected_by uuid references auth.users (id),
  connected_at timestamptz,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  unique (connected_account_id)
);
alter table public.mail_connections enable row level security;
revoke all on public.mail_connections from anon, authenticated, api_user;
create policy "members read own rows" on public.mail_connections for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: admins write own rows" on public.mail_connections for insert to api_user
  with check (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin');
create policy "api: admins update own rows" on public.mail_connections for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) = 'admin')
  with check (business_id = (select private.my_business_id()));
grant select on public.mail_connections to authenticated;
grant select, insert, update on public.mail_connections to api_user;

create table public.mail_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null,
  provider_message_id text not null check (length(provider_message_id) between 1 and 300),
  thread_id text check (thread_id is null or length(thread_id) <= 300),
  from_email text not null check (length(from_email) <= 254),
  received_at timestamptz not null,
  status text not null default 'new' check (status in ('new', 'recorded', 'dismissed')),
  response_id uuid,
  handled_by uuid references auth.users (id),
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, provider_message_id),          -- a repeated webhook changes nothing
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete cascade
);
create index mail_messages_new_idx on public.mail_messages (business_id, received_at desc) where status = 'new';
alter table public.mail_messages enable row level security;
revoke all on public.mail_messages from anon, authenticated, api_user;
create policy "members read own rows" on public.mail_messages for select to authenticated, api_user
  using (business_id = (select private.my_business_id()));
create policy "api: members update own rows" on public.mail_messages for update to api_user
  using (business_id = (select private.my_business_id()) and (select private.my_role()) in ('admin', 'member'))
  with check (business_id = (select private.my_business_id()));
grant select on public.mail_messages to authenticated;
grant select, update on public.mail_messages to api_user;

-- The signed webhook (no signed-in user) records a new email: it finds the business by Composio's connection id,
-- keeps it only if the sender is one of that business's client contacts, and ignores repeats. Returns the marker id
-- (null when ignored). Only the API's worker login may call it.
create or replace function private.mail_event(p_connected_account text, p_message_id text, p_thread_id text,
                                              p_from text, p_received timestamptz)
returns uuid
language plpgsql security definer set search_path = '' as
$$
declare biz uuid; cust uuid; mid uuid; sender text := lower(trim(p_from));
begin
  if coalesce(length(p_message_id), 0) = 0 or length(p_message_id) > 300 or coalesce(length(sender), 0) = 0 or length(sender) > 254 then
    return null;
  end if;
  select business_id into biz from public.mail_connections
   where connected_account_id = p_connected_account and status = 'connected';
  if biz is null then return null; end if;
  update public.mail_connections set last_event_at = now() where business_id = biz;
  select c.customer_id into cust from public.contacts c
   where c.business_id = biz and lower(c.email) = sender
   order by c.is_billing desc, c.created_at limit 1;
  if cust is null then return null; end if;           -- not a client: not kept
  insert into public.mail_messages (business_id, customer_id, provider_message_id, thread_id, from_email, received_at)
  values (biz, cust, p_message_id, nullif(left(p_thread_id, 300), ''), sender, coalesce(p_received, now()))
  on conflict (business_id, provider_message_id) do nothing
  returning id into mid;
  return mid;
end $$;
revoke all on function private.mail_event(text, text, text, text, timestamptz) from public;
grant execute on function private.mail_event(text, text, text, text, timestamptz) to nochase_api;
