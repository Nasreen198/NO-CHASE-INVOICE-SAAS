-- New businesses start with sending and fixed WhatsApp replies enabled.
-- These ALTER DEFAULT statements affect future inserts only; existing businesses keep their saved settings.
alter table public.businesses alter column sending_enabled set default true;
alter table public.businesses alter column whatsapp_auto_replies set default true;

comment on column public.businesses.sending_enabled is
  'Emergency per-business sending switch; defaults on for new businesses. Every reminder still requires explicit human approval and send action.';
comment on column public.businesses.whatsapp_auto_replies is
  'Controls fixed replies to client WhatsApp interactions; defaults on for new businesses. Does not enable automatic reminder sending. STOP confirmation is always sent, even when automatic replies are disabled.';
