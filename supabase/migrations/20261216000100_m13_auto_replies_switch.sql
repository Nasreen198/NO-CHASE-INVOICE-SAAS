-- M13, D82 (Razeen approved 2026-12-16, relayed by Nasreen, on four conditions; the second is this switch):
-- a per-business off-switch for the AUTOMATIC fixed-wording WhatsApp replies (a question after a tap, a thank-you,
-- the "More options" menu). A NEW file; the earlier M13 migrations are applied and stay as they are.
-- Applied to the TEST project first; the demo project only after the tests pass and the Green Gate.
--
-- Default ON: that is what Razeen approved (option A), and every other gate still applies (the sending kill switch,
-- the provider, the test-phone allowlist, the 24-hour window, the one daily limit). An Admin can switch it off in
-- Settings. The STOP confirmation is NOT governed by this switch (D82 condition 4: it always goes).
-- The column is read and changed through the existing settings route (Admin only, audited with before and after);
-- api_user already has table-wide update on businesses and authenticated can read it, so no new grant is needed.
alter table public.businesses add column if not exists whatsapp_auto_replies boolean not null default true;
comment on column public.businesses.whatsapp_auto_replies is
  'D82: when false, NoChase sends no automatic fixed-wording WhatsApp reply (a client''s tap becomes a note for a person). The STOP confirmation is always sent.';
