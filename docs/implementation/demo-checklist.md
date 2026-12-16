# Demo checklist (M7, NFR-BACKUP)

Run through this before showing NoChase to anyone. About 10 minutes.

## A day before
| # | Check | How | OK when |
|---|---|---|---|
| 1 | **Supabase demo project is awake** | Open the Supabase dashboard (project `ikaavqmrfbjlokujauag`). Free projects **pause after 7 days without use** | Status "Active"; if paused, press "Restore" (takes a few minutes) |
| 2 | **Backup taken** | `node scripts/backup-db.mjs demo` | A new folder in `backups/` (git-ignored; may contain contact emails: keep it off shared drives) |
| 3 | **Live site and API answer** | Open https://nochase.pages.dev; the API health is checked by the app on sign-in | Sign-in page loads; signing in shows the dashboard |
| 4 | **Synthetic data only** | Clients page | Only demo clients; no real company or person |

## On the day
| # | Check | How | OK when |
|---|---|---|---|
| 5 | **Payments up to date** (G9) | Dashboard or Import payments: "Payments are up to date" (or import today's payments) | No "payments are out of date" warning; otherwise reminders are refused |
| 6 | **Sending switch** (kill switch) | Settings → Sending | **On** only if you will show a real send; otherwise **Off** |
| 7 | **Test inbox only** | `EMAIL_ALLOWLIST` in the demo function's secrets (Nasreen) | Only the test inbox; any other address is refused ("Live sending not enabled") |
| 8 | **Daily check** | Dashboard → "Daily check" card | Ran this morning with no failures; Admin can "Run it now" |
| 9 | **AI help** | Paste a reply → "Suggest with AI" | Works, **or** shows "AI help isn't set up" (fine: the manual form works) |
| 10 | **Staff health** | Menu → NoChase health (staff only) | No "job failures"; sending and payment dates as expected |
| 11 | **Demo notice** | Sign-in page and sidebar | "Demo mode: test inboxes only, synthetic data" visible (AS-11 text) |

## Showing WhatsApp (simulator)
1. Settings → Sending: an Admin switches **WhatsApp simulation mode** on. Nothing can reach Meta while it is on.
2. Open a client: add a phone number, **Record WhatsApp opt-in**, then **Reminders go by: WhatsApp**.
3. Prepare the reminder, approve it, press Send. It appears on the phone under Settings → WhatsApp simulator.
4. On that phone press "I will pay". The automatic question comes only if an Admin has switched automatic replies on; otherwise the tap goes straight to Replies for a person.
5. Replies: approve or reject what the client said. Nothing is recorded before that.
6. STOP on the simulated phone switches WhatsApp off for that contact. Record a new opt-in to use it again.

## After
- Switch **simulation mode off** again.
- Switch **sending off** again if you turned it on.
- If you showed a real send: check exactly **one** email arrived in the test inbox.

## Not part of the demo
- **Real WhatsApp messages:** Meta has locked delivery (error 131031) until it verifies the business. Show the simulator instead.
- **Real clients, real money, real phone numbers:** never.
