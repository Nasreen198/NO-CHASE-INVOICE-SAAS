# Kapso sandbox: set-up (testing and demo only, D88)

Nasreen does these steps. Keys are typed only into Supabase secrets, never into chat or git.

1. **Kapso:** sign in at app.kapso.ai. Switch off "use content to improve features". Look at the project's credits (each delivered message uses some).
2. **Join your phone:** WhatsApp, Sandbox, Add Test Number. Send the 6-character code from that phone within 15 minutes.
3. **Collect two values:** the project API key, and the sandbox number's `phone_number_id`.
4. **Invent a webhook secret** (a long random text).
5. **Supabase, TEST project only** (`mpdnixnagdmbesrpcbcn`), Edge Functions, Secrets:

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

**Back to Meta:** delete `WHATSAPP_PROVIDER`. Keep the other Kapso values, so a STOP sent to the test number is still heard.
