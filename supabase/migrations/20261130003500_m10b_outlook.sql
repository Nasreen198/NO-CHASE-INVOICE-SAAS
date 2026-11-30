-- Milestone 10b (D72 #7): Outlook beside Gmail. One business mailbox, Gmail or Outlook (mail_connections.provider
-- already allows 'outlook'). Outlook's new-message alert carries only the message id, so the webhook first finds
-- which business a connection belongs to, reads the sender from Outlook, then records the marker as for Gmail.

create or replace function private.mail_account_business(p_connected_account text)
returns uuid
language sql stable security definer set search_path = '' as
$$
  select business_id from public.mail_connections
   where connected_account_id = p_connected_account and status = 'connected'
$$;
revoke all on function private.mail_account_business(text) from public;
grant execute on function private.mail_account_business(text) to nochase_api;
