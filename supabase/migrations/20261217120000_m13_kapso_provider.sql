-- M13, D88: Kapso's sandbox as a second way to send WhatsApp, for tests and the demo only (approved by Razeen, relayed by
-- Nasreen, 2026-12-16). The only change: the two send records may name it. TEST project first.
alter table public.deliveries drop constraint if exists deliveries_provider_check;
alter table public.deliveries add constraint deliveries_provider_check check (provider in ('resend', 'twilio', 'meta', 'kapso', 'fake', 'simulation'));
alter table public.whatsapp_outbound drop constraint if exists whatsapp_outbound_provider_check;
alter table public.whatsapp_outbound add constraint whatsapp_outbound_provider_check check (provider in ('meta', 'kapso', 'fake', 'simulation'));
