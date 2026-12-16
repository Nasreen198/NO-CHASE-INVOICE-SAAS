# Milestone 13 test plan: WhatsApp

All tests run on the **test** Supabase project with `FakeWhatsApp` and `FakeEmail`; nothing ever reaches Meta or Resend. Synthetic data only. Every client reply is sent through the real webhook as a **signed** payload. One file per process, computer awake and plugged in (see issues.md).

| File | What | Needs the database |
|---|---|---|
| `apps/api/test/m13-unit.test.ts` | provider shapes, signature, payload reader, STOP words, button codes, date reader, configuration | no |
| `apps/api/test/m13.test.ts` | the reminder and each of the five client choices, end to end | yes |
| `apps/api/test/m13-edge.test.ts` | duplicates, delays, unknown invoices, shared gap and limit, final checks, fallback, kill switch, failures, permissions | yes |
| `apps/web/src/components/WhatsApp.test.tsx` | contact card, replies, Settings tile, draft options (with axe-core) | no |
| `apps/api/test/m13-fixes-unit.test.ts` | audit fixes V13-08 and V13-24: unsafe characters in client text, the debug flag | no |
| `apps/api/test/m13-fixes.test.ts` | audit fixes V13-03, V13-05, V13-06, V13-08, V13-11, end to end | yes |
| `apps/api/test/m13-autoreplies.test.ts` | D82 conditions 2 and 4: the per-business off-switch for the automatic replies, and the STOP confirmation that always goes. No test uses the job queue | yes |

## The customer journey (m13.test.ts)
| Group | Proves |
|---|---|
| 1. The reminder | a WhatsApp draft has fixed wording with the business, invoice, amount + currency, due date and overdue days, no subject; outside the window the approved template goes out with four option payloads that decode to this reminder; inside the window an interactive list with exactly the four options in order; the wording can't be edited or AI-reworded |
| 2A. I will pay | the tap asks for a date; the date becomes a **proposal** (nothing confirmed, nothing paused); it shows in Replies with the client and invoice; approval records the promise through the existing rules, pauses reminders, is audited; a viewer can't approve; after the grace days the daily check saves it as broken and prepares a **fresh draft** (not sent) |
| 2B. Need more time | date and reason become a hold *request*; accepting creates a dated hold; when it ends and it is unpaid a fresh draft is prepared; rejecting creates nothing; a second decision is refused |
| 2C. I have a query | saved against the invoice; reminders pause at once; no reminder can be prepared; resolving **without** resuming keeps the pause; Resume is a separate step; "resolve and resume" works in one |
| 2D. Already paid | "More options" shows exactly *Already paid* and *Stop WhatsApp*; the report pauses reminders but the invoice stays unpaid with no payment; "verified" is refused until the payment is recorded; "can't verify" is refused before the check date (the existing no-override rule) and allowed after it, with a note |
| 2E. Stop | the Stop button switches WhatsApp off at once, keeps the evidence (time, message id, earlier opt-in), leaves email alone, can't be undone by a person, next reminder is email; STOP typed by a contact never messaged is honoured and withdraws an approved waiting reminder; "please don't stop" is not a stop |

## The edge cases (m13-edge.test.ts)
| ID | Proves |
|---|---|
| E1 | the same webhook twice changes nothing; the same option tapped again asks nothing twice; unsigned, wrongly signed, cut-off, strange and empty payloads are refused or ignored without a crash; a stranger's number stores nothing; a **delayed** tap (3 days old) is placed by when it happened, our question waits ("window closed") and the client's next message carries on; words with no open question are a note for a person |
| E2 | a tap that belongs to another client's reminder, an unreadable code, free words (named invoice attached only if written as a whole token) go to **manual review** with no guess; a promise with no invoice needs a person to pick one, and only this client's; a note is closed with Resolve; one reminder for two invoices gives one reply covering both and a promise on each |
| E3 | after a WhatsApp reminder an email reminder is refused ("Reminded recently") and the other way round |
| E4 | at the daily limit a WhatsApp reminder, an email reminder **and our own reply** all wait, with the reason recorded |
| E5 | a payment after approval that settles the invoice blocks the send ("Settled", nothing sent); a part payment gives a new WhatsApp draft with the new amount |
| E6 | an opted-in contact set to email gets an email draft; no phone: WhatsApp can't be chosen or recorded |
| E7 | kill switch off: reminder waits, our question is skipped with the reason, STOP still works; phone off the allowlist: blocked; no provider: waits "not set up" |
| E8 | sent / delivered / read update the delivery and never go backwards; unknown ids change nothing; **131031** after Meta accepted it turns the reminder to failed, gives the 7-day window back and shows the error to the team; **131026** moves the contact to email and cancels the undeliverable reminder |
| E9 | a lost answer is "unknown"; pressing Send again sends nothing and says to check the phone |
| E10 | the status never contains a secret; Meta's handshake only for the right token; a viewer can read but not act; another business sees and changes nothing |
| E11 | opt-in needs a phone, a known source and the wording; Remind by WhatsApp needs an opt-in; a withdrawal is final; the audit trail has each step |

## The audit fixes (m13-fixes-unit.test.ts, m13-fixes.test.ts)
Each approved fix of the post-audit pass has a regression test. Results are in `validation-report.md`, "Fix verification".
| Fix | Proves |
|---|---|
| V13-03 | after Meta reports a failure and a person re-approves and sends again, the retry starts with a clean delivery row, and Meta's later `delivered`, `read` and a second `failed` are applied (the second failure fails the reminder again and gives the 7-day window back); a first send is unchanged |
| V13-05 | with no app secret the approved reminder waits ("queued", reason names the secret), nothing is sent and no delivery row is started; with the secret set it goes |
| V13-06 | after the client's own STOP, the STOP confirmation is still sent but a later tap and a later message get no reply (recorded as "skipped" with the reason) and still reach a person; the same after a person withdrew WhatsApp |
| V13-08 | NUL, other control characters and lone surrogate halves are removed or repaired in every client-supplied string; words in any language are unchanged; a signed payload with a NUL answers 200 (it used to fail for ever) and a Meta retry changes nothing |
| V13-11 | approve, reject, resolve and resume with another business's item id answer 404 and write `cross_tenant_access_refused` in the caller's business; an id that exists nowhere is a plain 404 |
| V13-24 | `M13_DEBUG` is on only for the exact value `1`, and never in production |

## Simulation mode (`apps/api/test/m13-simulation.test.ts`, 11 tests)
The provider in these tests is the **real** Meta class with a made-up token, and `fetch` is watched: after every test, the number of calls to Meta must be 0.
- The whole story with sending off, no test phone allowed and a used-up daily limit: reminder, "I will pay", a date, the proposal, a person's approval.
- A query pauses reminders; More options then Stop opts the contact out and shows the confirmation.
- Never mixed: the real 24-hour window, the routing of real messages, real messages during the mode, and every gate back when it is off.
- Roles: only an Admin switches it; a Viewer can look but not press; another business gets 404; only a button on the screen can be pressed.

Web: two tests in `a11y.test.tsx` (the switch, and the simulator page with no accessibility violations).

## The daily limit in tests (a trap to know about)
The limit counts **email, WhatsApp and our own replies together, account-wide, per UTC day**, and every test file shares the one test project. M13's own tests send hundreds of messages a day there. A test that starts the app with a small `dailyLimit` (the old files used 100) will find its sends waiting in `queued` once the day's counter is high (it read 196 on 2026-12-14; see issues.md M13-19). So:
- Tests that are **not** about the limit start the app with `dailyLimit: 1_000_000`.
- Tests that **are** about the limit (`M5-T10`, `M13-T10` / E4) set their own value and restore it.
- The limit is read live (`dailyLimit: () => number`), so a test can change it after the app has started.

## Kapso's sandbox (D88)
- `m13-kapso-unit.test.ts` (K1 to K4): the request, refusals and unsure answers, settings, signature, payloads. No network.
- `m13-kapso.test.ts` (K5): the real Kapso class with its address faked. The tester writes first, the reminder goes, the report and the tap come back; STOP; every gate; wrong signatures; another customer's number on the shared sandbox.
- Regression with Kapso added, 2026-12-16 (TEST project): m13, m13-fixes, m13-simulation, m13-autoreplies and m13-approved-rules, 68 of 68; the three offline M13 files pass; web 95 of 95. m13-edge and m5, 56 of 56. Not re-run: the other API files.
- With the real sandbox, 2026-12-17 (TEST v51): the 4-choice list, the read report, "I will pay", "Need more time" with a date, "More options" and "Already paid" work. A query and STOP are still to try for real.

## Run record
Actual results are in `implementation-report.md` (what ran, how many passed). A test that has not run is not claimed.

## Regression
Every earlier API test file (38 before M13, one process each), the web tests, both type-checks, the production build, the edge bundle and the Python reference checks. Email behaviour is covered by the unchanged earlier files (`m4`, `m5`, `m12`, `task06` to `task08`).
