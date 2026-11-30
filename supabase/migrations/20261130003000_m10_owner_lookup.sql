-- Milestone 10: owner lookup for mail markers, so another business's ids answer 404 and are logged (FR-01 AC3).
create or replace function private.mail_message_business(x uuid) returns uuid
  language sql stable security definer set search_path = '' as $$ select business_id from public.mail_messages where id = x $$;
revoke execute on function private.mail_message_business(uuid) from public, anon, authenticated;
grant execute on function private.mail_message_business(uuid) to api_user;
