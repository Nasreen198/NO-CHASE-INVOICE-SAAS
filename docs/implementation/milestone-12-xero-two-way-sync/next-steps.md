# M12 next steps: execution checklist (2026-12-09)

Payment push is **not** started. D69 #1 (read only) stays in force while D79 is open. Companion documents in this
folder: the plan (`milestone.md`) and Razeen's one-page review (`d79-decision-review.md`).

## 0. Prioritised checklist

### P0: unblocks everything, start now
| # | Who | Task | Done when |
|---|---|---|---|
| 1 | **Nasreen** | Question C (§2): what access the current Xero connection grants. If it includes any write scope, switch to a read-only auth config (security review 2026-12, "Xero (read only)") | ✅ **Done 2026-12-10 for the existing Xero auth config:** Nasreen checked; "no scope is of write". That config isn't in the test Composio project (`NOCHASE_TEST` has no Xero auth config yet), so it belongs to another project. The new test config is created read-only (§1 A.2) |
| 2 | **Nasreen** | M11-T11 set-up (§1 A): Xero app, Composio auth config, function secrets on the **test** project, Demo Company | Settings listed by name; sign-in works |
| 3 | **Razeen** | D79 #1 (write at all) and #2 (manual approval, never automatic). `d79-decision-review.md` | ✅ **Done 2026-12-10:** approved by Razeen (relayed by Nasreen); recorded in `decisions.md` |
| 4 | **Claude** | Keep the write-back lock (§5): `m12-readonly-guard.test.ts` in every test run | Passing on `main` |

### P1: after P0
| # | Who | Task | Done when |
|---|---|---|---|
| 5 | **Nasreen + Claude** | Run M11-T11 (§1 B). Nasreen signs in and acts in Xero; Claude checks the results read-only on the TEST project | `milestone-11-accounting-sync/test.md` M11-T11 PASS or FAIL with evidence |
| 6 | **Nasreen** | Questions A and B (§2): Xero app plan; Composio plan and API key permissions | Answers noted here |
| 7 | **Razeen** | D79 #3–#14 | Recorded in `decisions.md` |
| 8 | **Claude** | Read-only raw-request route probe on the Demo Company (§3, evidence E1–E6). Needs #5 passed and #6 answered | Evidence table filled in; route approved or rejected by Nasreen |

### P2: only after D79 #1 and #2 are approved and #5 passed
| # | Who | Task |
|---|---|---|
| 9 | **Nasreen** | A separate write-enabled Composio auth config (`accounting.payments`, `accounting.settings.read`, read scopes, `offline_access`) on the **test** project; sign in to the Demo Company with it |
| 10 | **Claude** | Build to `milestone.md` §4–§5 on a `milestone-12-…` branch: migration on TEST first, writer, routes, job, tests M12-T01..T24. Change `m12-readonly-guard.test.ts` in the same commit, visibly |
| 11 | **Claude** | Post-approval route evidence E7–E8 (§3), then live test M12-L01 on the Demo Company |
| 12 | **Claude** | Prompt 2 audit, `validation-report.md` with one Green-Gate status. Demo project only after the gate |

---

## 1. M11-T11: the live pull test on the Xero Demo Company

M11-T11 is "NOT RUN" (`milestone-11-accounting-sync/test.md`). It must pass before any push work. It is the evidence that the read side is right, and the push design depends on it.

### A. Set-up (Nasreen; credentials never go through Claude)
1. **Xero app.** At developer.xero.com → My Apps: a **Web app** whose redirect URI is Composio's callback (the exact address Composio shows when you create the auth config).
2. **Composio auth config** (Auth Configs → Create → Xero → use your own app), with read-only scopes:
   `openid profile email offline_access accounting.invoices.read accounting.payments.read accounting.contacts.read`.
   - The reader uses only `XERO_GET_CONNECTIONS`, `XERO_LIST_INVOICES` and `XERO_LIST_PAYMENTS`.
   - `accounting.settings.read` isn't needed until push (bank accounts).
   - Copy the auth config id (`ac_…`).
3. **Function secrets on the TEST project** (not demo):
   - `COMPOSIO_API_KEY`;
   - `COMPOSIO_XERO_AUTH_CONFIG_ID`;
   - `WEB_APP_URL` (the web app the sign-in returns to).

   None of these are in the local `apps/api/.env*` files (checked by name only, 2026-12-09). They live as function secrets. Check them with `npx supabase secrets list --project-ref <test-ref>`, which shows names and digests, never values.
4. **The test function runs the current code.** `GET /health` answers 200, and the Xero page of the test web app offers "Connect Xero".
   - **Done 2026-12-10:** branch `milestone-12-xero-two-way` at c8e8a37 deployed to the TEST function only, with Nasreen's OK. TEST already had both M12 migrations. Checks: `/health` 200, `/accounting/connection` 401, `/accounting/push` 401 (404 before, so the M12 code is live), and the CORS preflight allows DELETE.
   - **Push stays off:** `ACCOUNTING_PUSH_ENABLED` and `COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID` are not set on TEST. The demo project is untouched.
   - **The deploy fixes V12-A20:** "Disconnect" failed on TEST with "The request could not be read", because the Edge Runtime sends a body-less DELETE as a chunked request with no content type, which Fastify refused (415). Every DELETE button was affected. To be confirmed by Nasreen clicking Disconnect: I can't send a DELETE to the server myself.
   - **Deploy note:** `supabase functions deploy` reads the git-ignored `supabase/signing_keys.json` (a local-dev file). A worktree has none, so it was copied in from the main checkout for the deploy and deleted straight after.
   - **First connection was to the wrong organisation.** On 2026-12-10 business "SVT Logistics" was connected to Nasreen's test organisation "Nochase", which the demo site also uses and which has no sales invoices: the first sync was ok, with 0 added. Per D79 #13, and to keep test pushes out of the demo site's books, the TEST project uses the **Demo Company**: Disconnect, then reconnect choosing it.
5. **A synthetic Admin** of a test business on the TEST project. Never a real person's account.
6. **The Xero Demo Company** in Nasreen's Xero login (My Xero → Demo Company; reset it first if its data should be fresh). At sign-in, choose **only** the Demo Company.

### B. Run and check
| Step | Who | Action | Pass when |
|---|---|---|---|
| 1 | Claude | Before anything: note the TEST business's invoices, clients and payments (read-only query) | Baseline saved |
| 2 | Nasreen | In Xero, note 3–5 sample sales invoices. Include:<br>- an open one;<br>- one part-paid;<br>- one paid in the last 90 days;<br>- one voided;<br>- one in another currency, if the Demo Company has one.<br>For each: number, contact, total, amount due, due date | List in the test note |
| 3 | Nasreen | Xero page → **Connect Xero** → sign in → Demo Company → Allow | "Xero connected: Demo Company…"; **Check the connection** shows the organisation |
| 4 | Nasreen | **Sync now** | Run `ok` or `partial`; counts shown; each problem has a reason |
| 5 | Claude | Compare the samples (read-only SQL on TEST) | Totals and balances match to the cent (minor units, right exponent); due dates as in Xero (organisation's day, not UTC); drafts and bills absent; clients created or matched |
| 6 | Nasreen | **Sync now** again, no changes in Xero | "No changes"; nothing new in `payments` or `audit_events` beyond `books_synced` |
| 7 | Nasreen | In Xero: a part payment on the open sample; Sync now | NoChase balance drops by that amount (one `sync` payment) |
| 8 | Nasreen | In Xero: pay it in full; Sync now | Invoice settled; no reminder drafted for it |
| 9 | Nasreen | In Xero: change a due date; void an unpaid invoice; Sync now | Due date updated; invoice void here; audit `updated_by_sync` with before and after |
| 10 | Claude | Next morning: check the scheduled run | A `sync_runs` row with trigger `daily` before that day's daily check |
| 11 | Nasreen | **Disconnect** (or keep it for M12; say which) | Status "disconnected"; synced invoices stay |
| 12 | Claude | Write the results in `milestone-11-accounting-sync/test.md` (M11-T11) and a short validation note with screenshots | PASS or FAIL recorded honestly, with what failed |

Data rule: the Demo Company is Xero's own sample data, so it is synthetic. Nasreen's actions in Xero's own screens (steps 7–9) are a person's test entries in the Demo Company, not NoChase writing to the books.

---

## 2. Three technical questions for Nasreen (safe ways to check)

| | Question | Why it matters | How to check safely | Don't |
|---|---|---|---|---|
| A | **Which Xero developer plan is the NoChase app on?** | Free plans allow **1,000 API calls per organisation per day**; paid plans 5,000. This sets the daily push cap and how often the pull may run | developer.xero.com → My Apps → the NoChase app → its plan or billing page. Note the plan name only | Don't change or upgrade the plan (a paid plan is Razeen's call) |
| B | **Which Composio plan, and may our API key use the raw-request route?** | Writes need Xero's `Idempotency-Key` header and Xero's rate-limit headers. Only the raw-request ("proxy") route carries them. Composio's limits also depend on the plan (Hobby 2,000 requests a minute, Pro 10,000) | Composio dashboard → Settings → billing: the plan name. API keys: whether the key NoChase uses is a full key or a scoped one, and if scoped, whether it lists "Proxy execute" or "Session tool execution". Note the names only | Never paste, screenshot or rotate the key in chat or docs. Don't create a broader key until the route is approved (§3) |
| C | **What access does the current Xero connection grant?** | If the connection already has write scopes (`accounting.transactions`, `accounting.payments`, `accounting.invoices` without `.read`), then anyone holding the Composio key could write to the connected books through Composio. NoChase's code can't (§5), but the scopes are the lock Xero itself enforces | 1. Composio → Auth Configs → the Xero config → Scopes: copy the scope names. 2. developer.xero.com → My Apps → the app: the scopes assigned. 3. In the Demo Company: Settings → Connected apps shows the app | Don't change scopes on a live connection without planning a reconnect. A narrower config means a new auth config, a new secret on test, then signing in again |

---

**Answers so far:**
- **C (2026-12-10):** the existing Xero auth config has no write scope (Nasreen: "no scope is of write"). It isn't in the test Composio project, which has no Xero auth config yet (Nasreen, same day). The test one is created read-only, as §1 A.2 says. The write-enabled config for push stays a **separate** auth config, created only for M12-L01 on the test project.
- **A (2026-12-10):** the NoChase Xero app is on the **free** developer plan (Nasreen), with 1,000 API calls per organisation per day. The push's daily cap (100 sends, each up to about 4 calls) and the daily pull fit inside that. A paid plan is Razeen's call and isn't needed for the tests.
- **B (2026-12-10, part 1):** Composio is on the **free** plan (Nasreen).
  - **Answered (Nasreen's dashboard screenshot, 2026-12-10).** The test project (Composio project `NOCHASE_TEST`) uses a **scoped** key, "NoChase test server", created 2026-11-30, with 12 scopes.
  - Write: Session tool execution, Tool execution (Legacy) and **Proxy execute (Legacy)**.
  - Read & Write: Connected accounts and Triggers.
  - Read only: Tools, Session management, Auth configs, Toolkits, Webhooks, Observability and MCP (Legacy).
  - IP allowlist: no restriction.
  - **So the raw-request route is allowed (E2), and no new key is needed for the push test.**
  - Note for later: "Tool execution (Legacy): Write" lets this key run any Composio tool, so the Xero connection's own scopes are the real lock (Question C: read-only today). Once the separate write-enabled auth config exists on test, anyone holding this key could write to the Demo Company through Composio. That's acceptable on test. Before push is used on any real organisation, consider a narrower key.
  - Composio's docs: a default project key keeps full access. A scoped key needs "Proxy execute (Legacy) → Write only" for the raw-request route (`POST /tools/execute/proxy`). "Session tool execution → Write only" covers only the session route. Permissions are fixed when a key is created. Source: docs.composio.dev/reference/authenticating-to-composio/project-api-key-permissions.

---

## 3. Evidence needed before approving Composio's raw-request route

The route sends our own method, path, body and headers to Xero with the connection's token. Composio documents
two forms:
- `POST /api/v3.1/tool_router/session/{id}/proxy_execute` (current);
- `POST /api/v3.1/tools/execute/proxy` (marked legacy).

Nasreen approves the route only after the evidence below. Reads (E1–E6) are allowed under D69. Writes (E7–E8) wait for D79.

**Decision, 2026-12-14 (Nasreen):** "Approve proceeding with raw-request route validation, but do not enable payment push yet." So:
- validation goes on (E7–E9), on the TEST project and the Demo Company only;
- payment push stays **off**: `ACCOUNTING_PUSH_ENABLED` is not set on TEST (nor on demo), and NoChase's own push buttons answer "push off";
- E7 creates nothing. E8 creates one real payment in the Demo Company, so it waits for Nasreen's separate go-ahead;
- the route is approved for push only after E7–E9, as a separate decision.

**Route decision, 2026-12-15 (Nasreen):** "approve the route, e1 and e9 noted as risks". Composio's raw-request route (`POST /api/v3.1/tools/execute/proxy`) is **approved** for the push writer. Accepted on E2–E8 passing (§3, §3a). Two known risks are accepted, not resolved:
- **E1, the route's lifespan:** no end date is announced in the docs, but Composio hasn't confirmed one. If the route is removed, push fails safe: "couldn't reach Xero", nothing written. NoChase would then move to `tool_router/session/{id}/proxy_execute`.
- **E9, retries by Composio:** not documented, and Composio hasn't confirmed. Mitigated by the Idempotency-Key: E8 showed Xero keeps one payment for one key. Composio's logs showed one attempt per call, even after Xero refused (E6).
- The support email (to support@composio.dev, drafted for Nasreen) is still worth sending; answers are recorded here when they come.

**Not decided by this:** push stays **off** until Nasreen sets `COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID` and `ACCOUNTING_PUSH_ENABLED=true` on the TEST project for M12-L01. Any real organisation also needs M12-L01 passed, the Green Gate updated and Razeen's approval (D79 #14).

**Deployed to TEST, 2026-12-15 (Nasreen's OK):** branch `milestone-12-xero-two-way` at 47c2af4, with the writer reading Composio's documented answer first (ed8f400). Before the deploy: writer, read-only guard, Edge DELETE and M11 reader tests passed (28/28), and the type check was clean. After it: `/health` 200; `/accounting/connection` and `/accounting/push` 401 (sign-in needed). Push is still off: no `ACCOUNTING_PUSH_ENABLED` or `COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID` on TEST. The database-backed M12 suite wasn't rerun for this parsing-only change.

**M12-L01 set-up, 2026-12-15:**
- Nasreen added `ACCOUNTING_PUSH_ENABLED=true` and `COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID` on the TEST project. Push is **on for TEST only**.
- The web app must run from this branch: the main checkout was on the M13 branch, which has no push panel. Claude started it on port 5173 from this worktree, with a copy of the git-ignored `apps/web/.env.local` (publishable key only).
- "Set up push" worked: SVT Logistics `push_status` connected, with its own push connection, separate from the read-only one. On Xero's consent screen, "NoChase Push (test)" asked for: manage Payments; view Organisation settings and Invoices. The Demo Company was already connected from E7/E8.
- **V12-A21, found and fixed:** "Choose bank account" failed with "Can't reach the NoChase server". The browser refused `PUT /accounting/push/settings` because CORS allowed only GET, POST, PATCH and DELETE. Fixed in 1d7739a: PUT allowed, and a new test checks every route's method passes the preflight (it fails without the fix). Deployed to TEST the same day; the preflight now answers 204 with `GET, POST, PUT, PATCH, DELETE`.

| # | Evidence | How it's gathered | Accept when |
|---|---|---|---|
| E1 | **Which form, and how long it lasts** | Composio docs and changelog; ask Composio support whether the legacy form has an end date | One form chosen, with no announced removal within 12 months, or the session form is used. **2026-12-10, docs only:** the endpoint page (`reference/api-reference/tools/postToolsExecuteProxy`, API v3.1) shows no deprecation or removal text; the key-permissions page labels the group "Proxy execute (Legacy)", the only place the word appears. Composio's changelog page answered 404, so it wasn't read. The endpoint page documents the answer as `data`, `status` ("the HTTP status code returned from the proxied API") and `headers`; it doesn't say whether Xero's 4xx comes back inside a 200. Retries aren't documented. Still open: ask Composio support about an end date |
| E2 | **Our key may call it** | Question B | Allowed without a broader key, or Nasreen creates a scoped key for exactly this. ✅ **2026-12-10:** the test key has "Proxy execute (Legacy): Write" |
| E3 | **A read works and names the organisation** | `scripts/m12-route-probe.mjs` (GET only; Nasreen runs it with the key in her own terminal, so the key never reaches Claude). One-off script outside `apps/api/src` (the guard test keeps the app read only), TEST project, Demo Company: `GET /Invoices?page=1&pageSize=5` with header `Xero-tenant-id` | 200, and the same invoices as `XERO_LIST_INVOICES`. **✅ PASS 2026-12-14** (Nasreen ran `scripts/m12-route-probe.mjs` with the key in her terminal; SVT Logistics → Demo Company (Global), GET only): Composio 200, Xero `status` 200 in 1.2 s; first five open sales invoices INV-0012, 0016, 0024, 0025, 0026, the same as NoChase's pull (INV-0006 is paid, INV-0017 void) |
| E4 | **No silent default organisation** | The same call without `Xero-tenant-id` | Refused (4xx), not answered with "the first organisation". **✅ PASS 2026-12-14:** Composio 200 carrying Xero `status` **403** `AuthenticationUnsuccessful`, no invoices. No silent default. **Note:** Xero's 4xx arrives inside Composio's 200, so the writer must read the inner `status` (it does; the documented shape is now read first, with tests) |
| E5 | **Xero's headers come back** | E3's response | `X-MinLimit-Remaining` and `X-DayLimit-Remaining` present, with Xero's own status code. **✅ PASS 2026-12-14:** answer shape `{ data, status, headers }` as documented; `X-MinLimit-Remaining` 59, `X-DayLimit-Remaining` 996, `Xero-Correlation-Id` present, Xero's own status code |
| E6 | **Errors are honest** | E3 against a disconnected or INACTIVE account | Clear 401 or Composio error; no retry by Composio (one call shown in Composio's logs). **✅ PASS 2026-12-14:** through a connection that doesn't exist, Composio answers 404 `ConnectedAccount_ResourceNotFound` with a plain message in 0.4 s; the writer treats it as "no answer" (it may exist), never success. A disconnected *Xero* account wasn't tried. **Composio's tool logs** (NOCHASE_TEST, screenshot from Nasreen; times shown in IST): exactly one `XERO_PROXY_EXECUTE` entry per probe call: 12:20:50 Success (E3, 559 ms) and 12:20:51 **Failed** (E4, Xero's 403, 206 ms). No repeats, so Composio didn't retry a Xero 4xx. The missing-connection call isn't in the tool logs (refused before anything ran). What this can't show: whether Composio retries after a Xero 5xx or a timeout; that stays with E9 (ask Composio support). Also seen: the daily pull at 07:04 IST (01:34 UTC) on 11–14 Dec |
| E7 | **`Idempotency-Key` reaches Xero** (after D79) | A request that can't create anything: `PUT /Payments` with an invalid body and a 200-character key | Xero's own 400 "… with length 200 is too long", so the header arrived. Nothing created. **Ready 2026-12-14:** `node scripts/m12-route-probe.mjs e7 <connected_account_id> <business_id> <tenant>` sends `PUT /Payments` with an **empty** list (fixed in the script) and a 200-character key. First tried through the read-only connection (it can't write; if Xero answers 401/403 before reading the key, the result is inconclusive and E7 needs the write connection, made in Composio's dashboard while push stays off). **Try 1, 2026-12-14 10:14 UTC, read-only connection: inconclusive.** Composio 200 carrying Xero `status` **401** `AuthorizationUnsuccessful` (with `www-authenticate`); 0 payments in the answer, nothing created. Xero checks the scope before the key, so E7 needs the write connection. Side result: Xero itself refuses a write through the read-only pull connection. **✅ PASS 2026-12-14 13:45 UTC, write connection:** Composio 200 carrying Xero `status` **400**, Xero's message names the `Idempotency Key` and refuses it as too long; 0 payments in the answer, nothing created; `X-MinLimit-Remaining` 59, `X-DayLimit-Remaining` 999. So the header reaches Xero unchanged. Set-up (Nasreen): a **second Xero app** "NoChase push (test)" (the first app already had Xero's maximum of two client secrets, and deleting one could have broken the pull), a Composio auth config "Xero push (test)" with `openid profile email offline_access accounting.invoices.read accounting.payments accounting.settings.read`, and connected account `ca_wZr0-e3Mcng5` made in Composio's dashboard on the Demo Company. Push still off: the connection isn't known to NoChase and `ACCOUNTING_PUSH_ENABLED` isn't set. **Also found:** Composio refuses the route when `user_id` isn't the connection's owner (`ExternalProxy_UserIdMismatch`, 400, before Xero is called). The dashboard saved this connection under its own made-up user id (`pg-test-…`), so E7 used that; NoChase's own push sign-in creates the connection under the business id, which the writer sends |
| E8 | **Same key, same answer** (after D79, Demo Company) | A real partial payment sent twice with one key | One `PaymentID`, returned twice; one payment in Xero. **✅ PASS 2026-12-14** (Nasreen's go-ahead, Demo Company only). Full record: §3a below |
| E9 | **Fallback check** | Composio support or docs: does Composio ever retry a **tool** call (`XERO_CREATE_PAYMENT`) by itself? | A written answer. If "yes" or unknown, the fallback path is not used for writes |


### 3a. E8 run record (2026-12-14, TEST project, Xero Demo Company (Global))

**Approval (Nasreen, 2026-12-14):** E8 in the Demo Company only: 1.00 on INV-0012 after checking it is open with enough balance, the same Idempotency-Key for both requests, then delete the test payment and confirm the balance is restored. `ACCOUNTING_PUSH_ENABLED` stays off.

**How:** `scripts/m12-e8-idempotency.mjs` (commit b49b94a). It isn't part of the app, and it sends through Composio's raw-request route, as the push writer does. Fixed in the script, never taken from the command line:
- the organisation must be a "Demo Company";
- the invoice is INV-0012 and the amount 1.00;
- the reference starts "NoChase E8".

It refuses to run if the invoice isn't AUTHORISED, has less than 1.00 due, or already has an E8 payment. Connection: `ca_wZr0-e3Mcng5` (write auth config "Xero push (test)", Composio user `pg-test-…`). Nasreen ran it with the key in her own terminal; Claude read the output and checked NoChase read-only.

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| Baseline, Xero (`check`) | 13:51:37 | Demo Company (Global); INV-0012 AUTHORISED, USD total 216.50, paid 0.00, due 216.50; 0 E8 payments | Open, enough balance |
| Baseline, NoChase | 13:48 | INV-0012 open, balance 216.50, no payments | Same as Xero |
| Run: request 1 | 13:51:46 | Idempotency-Key `nochase-e8-20261214135146253-5a8de3b7`; bank account "Business Bank Account (090)"; Xero 200, PaymentID `dbb12b1e-27c4-4f27-a105-767f4b569055` | Payment created |
| Run: request 2, same key and body | 13:51:47 | Xero 200, PaymentID `dbb12b1e-27c4-4f27-a105-767f4b569055` | **Same PaymentID** |
| After the run, Xero | 13:51:49 | INV-0012 paid 1.00, due 215.50; payments on INV-0012 with reference "NoChase E8": **exactly 1** (`dbb12b1e…`, 1.00) | **No duplicate.** Due fell by exactly 1.00 |
| Accidental third run | 13:52:10 | Script stopped: "An E8 payment already exists … Nothing was sent." Xero still shows one E8 payment | Guard works |
| NoChase sync | 14:43:02 | Run `manual`, ok, 1 payment recorded, 0 problems; audit `recorded` payment 1.00 source sync | **NoChase balance 215.50** (down 1.00) |
| Cleanup: delete in Xero (`delete`) | 14:50:18 | `POST /Payments/dbb12b1e…` Status DELETED: Xero 200, DELETED; INV-0012 paid 0.00, due 216.50; 0 E8 payments left | **Xero balance restored** |
| NoChase sync after cleanup | 14:55:04 | Run ok, 1 entry, 0 problems; audit `recorded` **reversal** 1.00 (source sync) and `hold_added` "reopened, needs review" | **NoChase balance 216.50** (`invoice_balances`; entries: payment 1.00, reversal 1.00) |
| Push still off | 14:58 | TEST function secrets have no `ACCOUNTING_PUSH_ENABLED` or `COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID`; SVT Logistics `push_enabled` false, `push_status` none, no push connection | Off |

**Verdict: E8 PASS.**
- The same Idempotency-Key gave the same PaymentID twice, and Xero holds exactly one payment.
- NoChase's sync picked it up, and the balance fell by 1.00.
- After the delete, Xero and NoChase are both back at 216.50.

**Left behind, by design:**
- INV-0012 has a "reopened, needs review" hold: the sync adds it whenever the books show less paid than before, and it pauses reminders for that invoice. Nasreen can release it on the invoice page; it is Demo Company data.
- The deleted payment stays in Xero's history as DELETED.
- NoChase keeps the payment and reversal pair, which is its audit trail.

**Errors and set-up problems on the way:** none in the tested behaviour.
1. **The first "Sync now" didn't reach the test server.** Another session (milestone 13) had started its own web preview on port 5173. It ran from the main checkout with no `apps/web/.env.local`, so it pointed at the local API (`127.0.0.1:8787`), which has no Xero settings. Fixed: Nasreen stopped it and started `npm run dev:web` in `D:\NoChase`. The test function's CORS allows only port 5173, so only one web app can use it at a time.
2. **The first `delete` attempt ran without the key.** The desktop app's Run button opened a new terminal tab for each command, and a new tab doesn't inherit `COMPOSIO_API_KEY`; the script refused with nothing sent. Fixed: all commands pasted into one tab.

**Route approved 2026-12-15 with these as accepted risks (see §3):** E1 (whether the legacy route has an end date) and E9 (whether Composio ever retries by itself) wait for Composio support's answer. The route is approved for push only after those, as a separate decision.

### 3b. M12-L01 run record: push through NoChase (2026-12-15 IST / 14 Dec UTC, TEST project, Demo Company (Global))

**Set-up:**
- Push is on for TEST only (`ACCOUNTING_PUSH_ENABLED=true`, write auth config "Xero push (test)").
- The web app runs from this branch on port 5173.
- SVT Logistics: push access set up (its own connection), bank account "Business Bank Account" (USD), pushing switched on by Nasreen (Admin). V12-A21 (CORS refused PUT) was fixed on the way (§3, deploy notes).

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| Record 1.00 on INV-0027 in NoChase | 19:49 | Payment, source manual, paid on 2026-12-15; NoChase balance 396.00 → 395.00 | Recorded |
| Prepare for approval | 19:50:00 | Push attempts: `check` 200 ok, `lookup` 200 ok (invoice read, no matching payment in Xero) | Waiting for approval |
| Approve and send | 19:51:03 | `check` 200 ok, `lookup` 200 ok, `send` 200 ok, with the Idempotency-Key; push item `sent`, `sends` = 1, Xero PaymentID `19911081-f4f4-45a5-b78b-5c09351c54c9`; Xero limits left 57/min, 971/day | **Sent once** |
| Seen in Xero (Nasreen's screenshot) | — | Transaction `19911081-f4f4-45a5-b78b-5c09351c54c9`: Payment, reference **NoChase P-VA6UGHVG**, INV-0027 Marine Systems, 1.00 of 396.00, Business Bank Account 090, date 15 Dec 2026; history "Created by System Generated", 1 entry. Exactly one 1.00 payment on INV-0027 | **One payment, with the marker** |
| Pull after the push | 19:55:19 | Sync ok, 0 payments recorded, 0 problems; INV-0027 still 395.00 with one entry | **Not counted twice** (the marker and the push record are recognised) |
| Same approval again | — | "Payments that can be pushed" no longer offers it; the push item is `sent` (an approval can't be re-sent) | **No second payment** |
| Removed in Xero (Nasreen: Options → Remove and Redo) | ~20:03 | Xero INV-0027 due 396.00 again | Removed |
| Pull after the removal | 20:04:11 | Sync **partial**, 1 problem on INV-0027: "NoChase has payments recorded that Xero doesn't show yet; check they're entered there"; no reversal; NoChase still 395.00 | **As designed** (see below) |
| Tidy-up in NoChase | 20:06 | Nasreen recorded a reversal of 1.00 (manual, "payment bounced") on INV-0027; not pushed (reversals never are); still one push item | NoChase 396.00 |
| Pull after the tidy-up | 20:06:47 | Sync ok, 0 problems | **Xero and NoChase both 396.00** |

**Verdict: M12-L01 PASS.**
- One approval gave exactly one payment in Xero, with NoChase's marker.
- The pull didn't count it twice.
- Removing it in Xero made NoChase flag the difference for a person instead of guessing.
- The cleanup left Xero and NoChase equal.

**Correction to the plan's expectation:** `milestone.md` said "delete it in Xero; pull: reversal recorded". That holds only for payments the **sync** brought in (as INV-0012 showed in E8). A pushed payment was recorded by a **person** in NoChase, and a sync never takes back a person's entry (M11 rule): it lists the difference instead. The row is corrected in `milestone.md`.

**Findings for later (not fixed):**
- **V12-F1, product decision:** after a pushed payment is removed in Xero, the Pushes list still says "In Xero". NoChase doesn't re-check a push after it's sent; the sync's problem list is the only signal. Options: mark the push "removed in Xero" when a pull no longer finds its PaymentID, or leave as is. For Razeen.
- **V12-F2, minor:** the two calls made when preparing (19:50) stored no Xero limit counts, while the send-time calls did. To check whether the prepare path reads the headers.
- **V12-F3, display, pre-existing (M11):** the Xero invoice list shows a voided invoice (INV-0017) with "Owing 21.70". It should show nothing owing.

**State left on TEST:**
- push is still **on** for SVT Logistics, with the write connection kept for further tests; switch it off with "Switch pushing off", or remove `ACCOUNTING_PUSH_ENABLED`, when no longer needed;
- the Composio dashboard connection `ca_wZr0-e3Mcng5` (E7/E8) can be deleted;
- INV-0012 still has the "reopened, needs review" hold from E8.
---

## 4. Duplicate-payment protection: review result

The design (`milestone.md` §4.4) was reviewed for uncertain outcomes on 2026-12-09. The plan is updated.

| Finding | Severity | Change made in the plan |
|---|---|---|
| The look-up used `Reference=="NoChase P-<code>"` (exact match), but the reference can also hold the person's own text, so the look-up would miss NoChase's own payment and allow a second create | **High** | Look up by invoice (optimised filter), then find the marker in code; marker always first (§4.6 step 3; test M12-T21) |
| A payment found but **deleted** in Xero wasn't handled; the old wording would have created it again | **High** | All statuses are read; DELETED → `failed` for a person, never re-created (4b; M12-T19) |
| An unreadable look-up answer could count as "not found" and lead to a new create (the same trap as the M11 deletion look-up) | **High** | Strict: no list → stays `unknown` (step 3; M12-T20) |
| A new key could be used while the first request might still be running | Medium | Wait until 7 minutes after the last send (past Xero's 6-minute key life) before looking up and using a new key (step 2; M12-T24) |
| A row could be cancelled after a send attempt, then the payment prepared again with a new marker | Medium | Cancel only before any send attempt (guard 5; M12-T22) |
| A duplicate that got into Xero anyway would be silently recorded by the pull as a `sync` payment, and could stop reminders | Medium | Pull safety net: "Possible duplicate payment in Xero" instead (M12-T23) |
| Without `Idempotency-Key` (fallback tool), there is no same-key retry | Medium | Fallback must reconcile before every retry; not used until E9 is answered |
| Manual entry in Xero between the last check and the send | Low (accepted) | Stated as a remaining risk; caught by the pull safety net |

---

## 5. Write-back lock while D79 is open: confirmed 2026-12-09

| Check | Result |
|---|---|
| Composio tools in `apps/api/src` | Accounting: only `XERO_GET_CONNECTIONS`, `XERO_LIST_INVOICES`, `XERO_LIST_PAYMENTS`, `QUICKBOOKS_GET_COMPANY_INFO`, `QUICKBOOKS_QUERY_ENTITIES`. `tool()` only accepts `ReadTool` |
| Composio paths | `/tools/execute/{read tool}` and `/connected_accounts` (link, status, revoke). No raw-request route; no direct `api.xero.com` |
| Push code, tables, jobs, switches | None in `apps/api/src` or `supabase/migrations` |
| Web | The Push panel has no buttons. The web app calls only the five existing `/accounting` endpoints |
| Guard test | `apps/api/test/m12-readonly-guard.test.ts` (new, no database): 3/3 pass. With a planted `XERO_CREATE_PAYMENT` and a proxy path in a new `src` file, 2 of 3 fail, as they should (probe removed). M11-T07 covered only `accounting.ts`; this covers all of `src` and the web app |
| What it can't cover | (1) Anyone with the Composio API key can call write tools through Composio itself if the connection's scopes allow writes; only read-only scopes stop that (Question C). (2) The deployed functions are checked through `main`, not by reading the deployed bundle |

Activating write-back would need all of these, none of which exists:
- D79 approved and recorded;
- new code;
- a migration;
- the server flag `ACCOUNTING_PUSH_ENABLED`;
- a write-enabled auth config;
- an Admin switching push on.

---

## 6. Documents kept consistent
- **D69 is not changed.** Its row in `decisions.md` is as decided on 2026-11-30. D79 is a separate "Open: needs Razeen" row. If Razeen approves, D69's status becomes "Replaced by D79 #1 (Razeen, <date>)", visibly, in the same commit that records his answer.
- `implementation.md`: M12 is "plan only"; D79 is under "Waiting on Razeen".
- `risk-register.md`: R-21 to R-24.
- `milestone-11-accounting-sync/test.md`: M11-T11 stays "NOT RUN" until it runs.
