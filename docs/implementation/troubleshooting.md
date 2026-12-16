# Errors and troubleshooting register

One place to look first when something goes wrong. It covers problems that can happen again, and what is still open. Each milestone's own `issues.md` or `validation-report.md` keeps the full history; nothing is repeated here beyond what you need to act. Started 2026-12-16.

**Cause:** *confirmed* means shown by evidence; *suspected* means the best explanation so far.

## A. Outside NoChase: blocked or limited by a provider
| Symptom | Evidence | Cause | What to do | Still open |
|---|---|---|---|---|
| WhatsApp messages are accepted by Meta, then fail with **131031** "Business Account locked" | Live sends on 2026-12-16 (M13-44, M13-45) | Confirmed: Meta locks the account. The reason is suspected: business verification is pending and the payment card is new | Wait for the verification result. Never resend automatically. Email and the simulator work meanwhile | **Yes:** Meta |
| A WhatsApp reminder waits outside the 24-hour window | Settings tile; `WHATSAPP_TEMPLATE_REMINDER` not set | Confirmed: Meta allows only an approved template there | Submit the reminder template once the account is unlocked | **Yes:** Meta |
| Supabase demo project doesn't answer | Dashboard says "Paused" | Confirmed: free projects pause after 7 days without use | Press Restore, wait a few minutes | Each time it happens |
| A reminder says "waiting for quota" | `private.messages_sent_today()` | Confirmed: email and WhatsApp share one daily limit (default 100) | Send the rest tomorrow. Simulated messages don't count | Working as designed |

## B. When using the app
| Symptom | Cause | What to do |
|---|---|---|
| "Payments are out of date" and reminders are refused | Rule G9: payment data is older than allowed (confirmed) | Import payments, or confirm they are up to date. The To do item opens that page |
| "Sending is switched off" | The kill switch is off, which is the default (confirmed) | An Admin turns it on in Settings → Sending |
| "Live sending not enabled" for an address or phone | It isn't on the test allowlist (confirmed) | Use the test inbox or test phone. Real clients are out of scope |
| Every reminder to one client is blocked for its wording | The client's or business's own name contains a word on the blocked list (confirmed, D9-02) | **Open, needs Razeen:** leave names out of the word check? |
| A WhatsApp tap shows "no question was sent" | Automatic replies are off by default (D87), or the window, cap or allowlist said no; the note gives the reason | Contact the client yourself |
| An approved reminder was never sent | Approve and Send are separate on purpose. Until 2026-12-16 it also left the counts (confirmed, CHG-26, fixed) | Open Approvals and press Send. An approval lasts 48 hours |

## C. Running tests
| Symptom | Evidence | Cause | What to do |
|---|---|---|---|
| Tests hang, then fail together with `ECONNRESET` or `ENOTFOUND` | Windows power log shows standby during the run (M13-14, 21, 32, 38) | Confirmed: the laptop slept | Keep the lid open, run the file again |
| `m1` job tests or `m13` 2A/2B fail with "no draft prepared" | `pg-boss` queue on TEST: 52 to 239 jobs due (M13-37, 40) | Confirmed: the shared queue is full | Let the queue empty, run the file alone |
| `m5` sends stay `queued` | Today's count on TEST is over the limit (M13-19) | Confirmed: many test runs on one day | Run it the next day, or use the raised test limit |
| `ai_limit … used up for today` | AI counter on TEST at 45 (M13-16) | Confirmed | Wait for the next day |
| `429 rate_limited` in `m13` 2B | 5 calls a minute allowed (M13-33) | Confirmed: test helper timing | Run the file again |
| Scattered 500s in tests that send many requests at once | `task09` M11, 2026-12-16 (M13-67) | Suspected: too many test runs share the database's connections | Run at most two files at once; run the failed file again |
| `UnicodeEncodeError` in the Python checks | Traceback on "₹" (M13-22) | Confirmed: Windows console encoding | Set `PYTHONUTF8=1` |

## D. Deploying
| Symptom | Evidence | Cause | What to do |
|---|---|---|---|
| A route that works on this computer answers 500 on Supabase | Meta's handshake crashed, 2026-12-16 (M13-42) | Confirmed: `Buffer` is a Node global, not a Deno one | Import it. `edge-globals.test.ts` now checks this |
| Drafting, sending or Settings fail right after a deploy | Review RV-7 | Confirmed by code: new code on an old database | **Always** apply the migrations first, then the API, then the web app |
| A live route disappears after a deploy | `GET /payments` gave 404 for 5 minutes (M13-17) | Confirmed: deployed from a branch without `main`'s newer code | Deploy only a branch that contains `main` |
| The function's version number jumps | M13-43 | Confirmed: saving a secret also counts | Compare `updated_at`, not the version |
| The web app can't reach the API from a Cloudflare preview address | `hosting-cloudflare.md` | Confirmed, on purpose: only exact addresses are allowed | Use https://nochase.pages.dev |

## E. Defects found and fixed on 2026-12-16
Details and tests are in `milestone-13-whatsapp/issues.md` (M13-50 to M13-67) and `milestone-14-xero-invoice-push/validation-report.md`. CHG-26 lists the gaps fixed in the rest of the app. Not seen on a live site before the fix: none of these was reported by a user.
