-- Milestone 10 audit fixes.
-- V10-A3: connecting again keeps the working mailbox until the new sign-in is confirmed (the new id waits here).
-- V10-A6: a recorded email links to a reply of the same business (tenant-safe foreign key).

alter table public.mail_connections
  add column pending_account_id text check (pending_account_id is null or length(pending_account_id) between 1 and 200),
  add constraint mail_connections_pending_unique unique (pending_account_id);

alter table public.customer_responses add constraint customer_responses_business_id_id_key unique (business_id, id);
alter table public.mail_messages
  add constraint mail_messages_response_fk foreign key (business_id, response_id)
    references public.customer_responses (business_id, id) on delete set null (response_id);
