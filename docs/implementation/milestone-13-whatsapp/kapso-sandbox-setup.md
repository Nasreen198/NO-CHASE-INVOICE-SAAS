# Kapso sandbox: set-up (testing and demo only, D88)

Nasreen does these steps. Keys are typed only into Supabase secrets, never into chat or git.

1. **Kapso:** sign in at app.kapso.ai. Switch off "use content to improve features". Look at the project's credits (each delivered message uses some).
2. **Join your phone:** WhatsApp, Sandbox, Add Test Number. Send the 6-character code from that phone within 15 minutes.
3. **Collect two values:** the project API key, and the sandbox number's `phone_number_id`.
4. **Invent a webhook secret** (a long random text).
5. **Supabase, the project being used** (TEST `mpdnixnagdmbesrpcbcn` first), Edge Functions, Secrets:

   | Name | Value |
   |---|---|
   | `WHATSAPP_PROVIDER` | `kapso` |
   | `KAPSO_API_KEY` | the API key |
   | `KAPSO_PHONE_NUMBER_ID` | the sandbox number's id |
   | `KAPSO_WEBHOOK_SECRET` | the secret from step 4 |
   | `KAPSO_DISPLAY_NUMBER` | the sandbox number, as shown |

   `WHATSAPP_ALLOWLIST` must already hold the tester's phone.
6. **Deploy** this branch to the TEST function (after a yes from Nasreen).
7. **Kapso, Sandbox WhatsApp, Manage Webhooks:** address `https://mpdnixnagdmbesrpcbcn.supabase.co/functions/v1/api/webhooks/whatsapp/kapso`, the same secret, events: message received, sent, delivered, read, failed. Buffering off.
8. **Test:** write "hi" from the tester's phone, then approve and send one reminder to that contact in NoChase.

## Moving to the demo
One project at a time (M13-75): a tap or a STOP reaches only the project whose webhook is active.
1. The demo has the migration and the code. **Done 2026-12-17:** backup `demo-2026-12-16T21-42-06`, migration `20261217120000`, PR #21 (`471bec2`), demo function v36. Checked: health 200, unsigned calls 401, 12 pages load signed in, no failed jobs. Steps 2 to 5 done the same night: the first reminder on the demo was sent at 03:36 IST and read on the tester's phone. If "hi" does not arrive, compare the webhook secret in Kapso and Supabase first.
2. **TEST:** delete `WHATSAPP_PROVIDER`, so TEST stops sending through Kapso.
3. **Demo project** (`ikaavqmrfbjlokujauag`): the same five values, and `WHATSAPP_ALLOWLIST` with the test phones only.
4. **Kapso:** change the address of the existing webhook to `https://ikaavqmrfbjlokujauag.supabase.co/functions/v1/api/webhooks/whatsapp/kapso`. Don't add a second one.
5. Write "hi" from the test phone again, then send one reminder.
6. Try STOP with a phone you don't need for the demo: it can't be undone in the app.

## Back to Meta
Delete `WHATSAPP_PROVIDER`. Keep the other Kapso values, so a STOP sent to the test number is still heard.
