-- The business's own contact number (Nasreen, 2026-12-01, D74): Settings > Business profile, with its country code
-- (E.164, as on client contacts). Printed on invoices made in NoChase; WhatsApp later.
alter table public.businesses
  add column phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$');
