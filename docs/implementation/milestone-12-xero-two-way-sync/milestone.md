# Milestone 12 (plan): Xero two-way sync

Branch `xero-two-way-plan`. Written 2026-12-09. Builds on M11 (`milestone-11-accounting-sync/`).

> **Status (2026-12-10): built on branch `milestone-12-xero-two-way`, switched off, tested on the TEST project with stand-ins.
> Audited (Prompt 2): 🟡 conditionally verified; see `validation-report.md`.**
> D79 items 1–14 were approved as recommended by Nasreen (developer) on 2026-12-10, who asked for the build; Razeen approved, as relayed by Nasreen in chat on 2026-12-10: "approved by razeen"
> (D79: "approved by Razeen 2026-12-10"). Both switches stay off: the server flag
> `ACCOUNTING_PUSH_ENABLED` is unset everywhere and no business has push switched on. Nothing is deployed to the demo
> project; the live test (M12-L01) waits for M11-T11 and the write-enabled auth config. What was built and what differs
> from this plan: `implementation-report.md`.
>
> *Written 2026-12-09, before the build (kept for the record):* D69 #1 ("read only") was decided by Nasreen on 2026-11-30;
> D78 repeats it; no approval from Razeen to replace it was recorded, so no write-back code was to be written until D79.

## Contents
1. What exists today (audit)
2. What the Xero API and Composio allow (research, 2026-12-09)
3. Product decisions needed (D79)
4. Design: database, API, idempotency, conflicts, audit
5. Retry and error handling
6. The Xero Sync Centre (UI)
7. Test plan
8. Order of work, and what needs Nasreen and Razeen

---

## 1. What exists today (audit, 2026-12-09, `origin/main` a4508bf)

### Pull sync (M11, D69, D71): read only
| Part | Where | What it does |
|---|---|---|
| Reader | `apps/api/src/accounting.ts` (`ComposioXero`) | Composio tools `XERO_GET_CONNECTIONS`, `XERO_LIST_INVOICES`, `XERO_LIST_PAYMENTS`, sent through `POST /api/v3.1/tools/execute/{slug}`. Every call names the tenant. `READ_TOOLS` is the allowlist, and M11-T07 checks that no other tool is called |
| Sync | `apps/api/src/accounting-sync.ts` (`runSync`, `applySnapshot`) | Three steps: (1) a short transaction starts a `sync_runs` row (one running per business, stale after 30 min) and works out `since` (last good run − 1 day; first run: 90 days); (2) Composio is read with no database connection held; (3) one transaction writes the invoices, clients and payments, then finishes the run |
| Routes | `apps/api/src/routes-m11.ts` | `GET /accounting/connection` (every role: status and last 5 runs), `POST /accounting/connect`, `POST /accounting/connection/confirm`, `DELETE /accounting/connection` (Admin), `POST /accounting/sync` (Admin and Accounts team) |
| Morning job | `private.enqueue_daily_jobs()` (migration 3200) → pgmq job `accounting_sync` → `makeAccountingSyncJob` | Runs before each connected business's daily check (`daily.ts` waits while a sync runs, `jobs.ts`). Acts as the business's earliest Admin. One retry on `accounting_unavailable` |
| Tables | migrations `20261130003200`, `20261130003300` | `accounting_connections` (one per business; `org_id` = Xero tenant), `sync_runs` (counts, `problems` ≤ 200), `invoices.external_provider/external_id` and `customers.external_*` (links are `<tenant>:<Xero id>`), `payments.source` gains `sync` |
| Web | `apps/web/src/pages/Xero.tsx`, `components/Accounting.tsx` (`useBooks`) | Connection panel, key figures, **Pull** (invoices, contacts, payments, credit notes), **Push** (a locked panel: "Not available"), Needs attention, Sync activity (last 5 runs) |
| Tests | `m11.test.ts` (13), `m11-xero.test.ts` (3), `m11-readers.test.ts` (8) | Stand-ins (`FakeBooks`, a stand-in `fetch`); TEST project |

### Findings that shape this plan
1. **Credit notes and contacts are not read on their own.** Contacts come from each invoice's `Contact`. Credit notes have no reader: a credit applied in Xero lowers `AmountDue`, so it arrives as part of the "sync" payment difference, recorded with kind `payment`, not `credit_note`. The page says this ("Counted with the payments"). The brief's "imports credit notes" means this.
2. **Payments are matched by difference, not one by one.** NoChase compares Xero's received amount (Total − AmountDue) with its own net paid, and records the difference as one `sync` payment. M11's plan listed `payments.external_id`, but it was not built. A pushed payment therefore needs its own link to Xero's `PaymentID` (section 4).
3. **The payments table is a ledger** (D26): `api_user` has no update or delete right, and mistakes are fixed with reversals. Xero works the same way: "Payments cannot be modified, only created and deleted". The push design never edits a payment row.
4. **A gap is already reported:** when NoChase has more paid than Xero, the sync lists "NoChase has payments recorded that Xero doesn't show yet; check they're entered there" (V11-A2). This is the case a payment push would close.
5. **The pull ignores Xero's HTTP headers.** The tool path returns no `Retry-After` or `X-*Limit-Remaining`. A 429 becomes `BooksServiceError(429)` → `accounting_unavailable`, and the job retries once.
6. **Invoice editing:** only NoChase-made drafts can be edited (`PATCH /invoices/:id`, `routes-m9.ts`). Synced invoices follow Xero (D71 #3).
7. **The live Xero test has not run:** M11-T11 is "NOT RUN" in `milestone-11-accounting-sync/test.md`. Push work must not start before the pull is proven against the Demo Company.
8. **D69 is not replaced.** D69 row in `decisions.md`: decided by Nasreen; "Both ways" is listed as a rejected alternative. D78 says "both read only through Composio". Nothing from Razeen. **Gate closed.**

---

## 2. What the Xero API and Composio allow

Read on Xero's developer pages and Composio's docs on 2026-12-09. Xero's pages need a browser (the text is drawn by JavaScript).

### Xero API
| Topic | Fact | Source |
|---|---|---|
| Create a payment | `PUT /Payments` with `Invoice.InvoiceID`, `Account` (`AccountID` or `Code`), `Date`, `Amount`, optional `Reference`. The account must be type BANK or have "enable payments" on. Several payments can go in one call (`SummarizeErrors=false` gives per-item errors) | developer.xero.com/documentation/api/accounting/payments |
| Which invoices | Payments apply to **approved** (AUTHORISED) AR invoices. Fully paid → PAID | payments; invoices "Invoice Status Codes" |
| Partial payments | Allowed: `Amount` "must be less than or equal to the outstanding amount owing" | payments |
| Overpayment | Not through a payment: `Amount` must not be above the amount owing (the page doesn't give the error text; we expect a 400 validation error, to confirm on the Demo Company). Overpayments are their own documents | payments |
| Change or undo | "Payments cannot be modified, only created and deleted": `POST /Payments/{PaymentID}` with `{"Status":"DELETED"}`. Batch payments and receipts can't be deleted this way | payments |
| Foreign currency | `Amount` is in the invoice's currency. `BankAmount` (preferred) or `CurrencyRate` when the bank account is in another currency | payments |
| Find payments | `GET /Payments` with `If-Modified-Since`; optimised `where` on `Invoice.InvoiceID`, `Reference`, `Status`, `Date`, `PaymentType`; ordered by `UpdatedDateUTC`; `page` + `pageSize` up to 1000 | payments |
| Idempotency | `Idempotency-Key` header on POST, PUT, PATCH. Xero returns the cached response for a repeat. **Keys are kept for only 6 minutes.** Same key with a different request → 400. Max 128 characters. A cached error is returned again, so after repeated errors do a GET before trying with a new key. If Xero can't check keys it answers 500. Repeats still count against rate limits | developer.xero.com/documentation/guides/idempotent-requests/idempotency |
| Update an invoice | `POST /Invoices/{id}`. Unpaid AR invoice: updatable. **Part- or fully-paid AR:** only Reference, DueDate, InvoiceNumber, BrandingThemeID, Contact (unless paid by credit note), Url, LineItems, Description, AccountCode, Tracking. **Locked period: no updates.** Status changes allowed: DRAFT→SUBMITTED/AUTHORISED/DELETED, SUBMITTED→AUTHORISED/DRAFT/DELETED, AUTHORISED→VOIDED (only with no payments). Line items left out of an update are deleted. Sending contact details other than ContactID changes the contact record | developer.xero.com/documentation/api/accounting/invoices |
| Change detection | Every invoice and payment has `UpdatedDateUTC`. `If-Modified-Since: yyyy-mm-ddThh:mm:ss` (UTC) returns records "created or modified since". Default order `UpdatedDateUTC ASC` + id, stable across pages | invoices, payments |
| Rate limits (per tenant) | 5 calls at once; 60 per minute; **1,000 per day on free plans, 5,000 on paid plans** (the brief's 5,000 is the paid figure). 10,000 per minute per app across tenants. Headers `X-DayLimit-Remaining`, `X-MinLimit-Remaining`, `X-AppMinLimit-Remaining`. Over a limit → 429 with `X-Rate-Limit-Problem`, plus `Retry-After` (seconds) for the minute and day limits | developer.xero.com/documentation/guides/oauth2/limits/ |
| Tokens | Access token 30 minutes; refresh token 60 days. Each refresh returns a new pair; the old refresh token still works for a 30-minute grace period, then the user must sign in again. Needs `offline_access` | developer.xero.com/documentation/guides/oauth2/auth-flow/ |
| Scopes | Broad `accounting.transactions` is deprecated (available until **September 2027**). Since March 2026 Web apps have **granular** scopes: `accounting.invoices` / `.read`, `accounting.payments` / `.read`, `accounting.contacts` / `.read`, `accounting.settings.read` (bank accounts). Scopes are added by sending the user through sign-in again, and can't be removed from a token except by revoking it | developer.xero.com/documentation/guides/oauth2/scopes/ |
| Other limits | 10 MB per request (about 50 items per call recommended). Organisations on Xero's "Early" plan can approve only 20 AR invoices a month | limits |

### Composio (Xero toolkit, version 20261208_00)
| Topic | Fact | Source |
|---|---|---|
| Tools | 109 Xero tools; no Composio-managed Xero app (we use our own, as today). Write tools include `XERO_CREATE_PAYMENT`, `XERO_DELETE_PAYMENT`, `XERO_POST_INVOICE_UPDATE`, `XERO_CREATE_INVOICE`, `XERO_UPDATE_CONTACT`, `XERO_ALLOCATE_CREDIT_NOTE`. Read tools include `XERO_GET_INVOICE`, `XERO_GET_PAYMENT`, `XERO_GET_CONTACTS`, `XERO_LIST_CREDIT_NOTES`, `XERO_LIST_ACCOUNTS`, `XERO_GET_RECORD_HISTORY` | docs.composio.dev/toolkits/xero |
| `XERO_CREATE_PAYMENT` | `InvoiceID`, `AccountID`, `Amount`, `Date`, `Reference`, `CurrencyRate`, `tenant_id`. **No idempotency key and no headers.** `tenant_id` defaults to the first tenant (NoChase always sends it) | same |
| Idempotency in tools | Some tools take `idempotency_key` (sent as `Idempotency-Key`), such as `XERO_DELETE_PAYMENT` and `XERO_CREATE_BATCH_PAYMENT`. Not `XERO_CREATE_PAYMENT`, `XERO_CREATE_INVOICE` or `XERO_POST_INVOICE_UPDATE` | same |
| Raw requests ("proxy") | Composio can send our own path, method, body and **extra headers** to Xero with the connected account's token. The current form is `POST /api/v3.1/tool_router/session/{id}/proxy_execute`; the older `POST /api/v3.1/tools/execute/proxy` (with `connected_account_id`) is marked legacy. The session form returns Xero's status, headers and body. **Composio sends a proxied call once and never retries.** On 429: "Honor the Retry-After header" | docs.composio.dev/docs/extending-sessions/proxy-execute.md |
| Tokens | "Composio automatically handles token refresh". Documented account states: ACTIVE, INACTIVE (can't run tools), REVOKED. An expired or revoked token answers 401; the fix is to sign in again | docs.composio.dev/docs/auth-configuration/connected-accounts.md |
| Scopes | The auth config's scopes can be changed. With our own Xero app we choose them | docs.composio.dev/toolkits/xero, custom auth configs |
| Composio's own limit | Per Composio organisation: Hobby 2,000 requests/minute, Pro 10,000 (separate from Xero's limits) | docs.composio.dev/reference/rate-limits.md |

### What this means for NoChase
- **Xero's idempotency key alone is not enough.** Keys last 6 minutes; a job retried after that would create a second payment. NoChase keeps its own durable guard: a unique push row per NoChase payment, plus a marker in the Xero payment's `Reference` (`NoChase P-<code>`). Before any new attempt, NoChase looks the marker up (`where=Reference==…`).
- **Proxy for writes, tools for reads.** Only the proxy carries `Idempotency-Key` and returns `Retry-After`. Recommendation: send writes through the proxy, after a first read-only proxy call on the Demo Company proves the route. Fallback if the proxy can't be used: `XERO_CREATE_PAYMENT` with the reference-marker look-up before every retry (no Xero key; the marker is the only guard).
- **Call budget.** On a free Xero app plan a tenant has 1,000 calls a day. A pull uses about 4–12 calls (our estimate: open invoices, changed invoices, look-ups by id and payments, a page each, more for large books). A payment push uses about 3 (read the invoice, look up the marker, create). A daily cap of 100 pushes per business keeps far below the limit.
- **Write scopes need a new sign-in.** The connection today should ask only for read scopes (`accounting.invoices.read`, `accounting.payments.read`, `accounting.contacts.read`, `offline_access`); this needs checking in the Composio auth config. Push adds `accounting.payments` (and `accounting.settings.read` to list bank accounts). Recommendation: a **separate write-enabled auth config**, connected only when an Admin switches push on, so read-only businesses never grant write access.

---

## 3. Product decisions needed (D79, for Razeen Shaheed)

Recorded in `decisions.md` as **D79: Open, needs Razeen**. Each item has a recommendation.

| # | Decision | Recommendation | Alternatives |
|---|---|---|---|
| 1 | **Replace D69 #1** (read only) | Allow NoChase to **push approved items** to Xero. Pull stays as it is (D69 #2–#4, D71) | Keep read only (then this milestone stops here) |
| 2 | **Push policy** | **Manual approval for every item, never automatic.** No job, rule or AI ever creates or approves a push. A push happens only after a person presses Approve | Approve in batches; automatic push of person-recorded payments |
| 3 | Who prepares and who approves | Admin and Accounts team prepare; **only an Admin approves**. One Admin may prepare and approve their own (small teams) | Two different people (four eyes); Admin only for both |
| 4 | What can be pushed first | **Payments only:** payments a person recorded in NoChase (`manual`; `csv` one by one) on invoices linked to the connected Xero organisation. Never `sync` payments (they came from Xero). Credit notes, reversals and invoice changes are not pushed in this release | Also credit notes; also due-date changes |
| 5 | Reversals of a pushed payment | **Not pushed.** NoChase shows "Delete this payment in Xero" as a task and the pull confirms it. A delete changes the books, can't be undone from NoChase, and may touch a bank reconciliation, which is the bookkeeper's call | Push a delete (`Status: DELETED`) after its own approval |
| 6 | Invoice updates (later release) | Only **due date and reference** on AUTHORISED invoices, each approved, after payments are proven. Never amounts, lines, contact or status (Xero stays the system of record, D71 #3) | Also void; also contact changes |
| 7 | New invoices made in NoChase | **Not pushed** (out of scope; would make NoChase an invoicing system of record) | Push as DRAFT invoices in Xero |
| 8 | Conflicts | **Xero wins.** If the invoice changed in Xero after the push was prepared (new `UpdatedDateUTC`, lower amount due, voided, paid), the push is **blocked** until a pull and a new approval | NoChase wins after a warning |
| 9 | Overpayment | **Never.** The amount must be ≤ Xero's amount due at the moment of sending | Push up to the amount due and list the rest |
| 10 | Bank account | An Admin picks **one Xero bank account** for pushed payments in the Sync Centre (from Xero's BANK accounts or accounts with payments enabled, in the invoice's currency) | Choose per payment |
| 11 | Switches (kill switch) | Two switches, both **off** by default: the server flag `ACCOUNTING_PUSH_ENABLED` (per project, test first), and a per-business "Push to Xero" switch set by an Admin. Either off → nothing is sent and approved items wait | One switch |
| 12 | Scopes and sign-in | A separate Composio auth config with write scopes; switching push on asks the Admin to sign in to Xero again; switching it off falls back to the read-only connection | One auth config with write scopes for everyone |
| 13 | Where it runs | **Xero Demo Company only** (connected by Nasreen) until Razeen approves real data. Never a real organisation's books | — |
| 14 | Payment reference text | `NoChase P-<8-character code>`, plus the person's own reference if they typed one (Xero shows it on the payment; NoChase needs it to find the payment again) | No marker (then duplicates can't be ruled out after 6 minutes) |

Questions only Nasreen can answer (not product decisions): the Xero app plan (free: 1,000 calls/day per tenant), the Composio plan, and whether the current auth config requests read or write scopes. Safe ways to check them: `next-steps.md` §2. Razeen's one-page version of this table: `d79-decision-review.md`.

---

## 4. Design (built only after D79 is approved)

### 4.1 The flow
```
Ready to push  ──Prepare──▶  waiting_approval  ──Approve (Admin)──▶  approved  ──job──▶  sending
     ▲                              │ Cancel                             │ switches off: waits
     │                              ▼                                    ▼
     │                          cancelled                     sent ◀── checks pass, Xero says OK
     │                                                        failed   (Xero refused: needs a person)
     └──────── pull confirms ◀─────────────────────────────── blocked  (changed in Xero: pull, re-approve)
                                                               unknown  (no answer: look up before any resend)
```
- **Prepare** takes a picture: the NoChase payment (amount, currency, date), the invoice link, and the invoice as Xero has it now (one read: amount due, `UpdatedDateUTC`, status). The pull doesn't keep `UpdatedDateUTC` today, so this read is needed.
- **Approve** reads the invoice in Xero live and compares it with that picture (section 4.4). It moves the row from `waiting_approval` to `approved` in one statement (`where status = 'waiting_approval'`), so two clicks approve once.
- **Send** is a pgmq job (`accounting_push`, one business per job, like `accounting_sync`). It never runs during that business's pull, and the pull never starts while a push is `sending`. It checks again, then sends.
- **Confirm:** the next pull sees Xero's amount due drop by the pushed amount. NoChase's net already includes the payment, so the difference is 0 and nothing is recorded twice. The V11-A2 "Xero doesn't show yet" problem disappears for that invoice.

### 4.2 Database: one new migration (e.g. `20261210000100_m12_xero_push.sql`; test project first)
```sql
-- push settings on the connection
alter table public.accounting_connections
  add column push_enabled boolean not null default false,
  add column push_account_id text check (push_account_id is null or length(push_account_id) <= 100),
  add column push_account_name text check (push_account_name is null or length(push_account_name) <= 200),
  add column push_connected_account_id text unique,     -- the write-enabled Composio connection (decision 12)
  add column push_enabled_by uuid references auth.users (id),
  add column push_enabled_at timestamptz;

-- one row per thing to push
create table public.accounting_push_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  provider text not null check (provider = 'xero'),
  org_id text not null,                                 -- the Xero tenant at prepare time
  kind text not null check (kind in ('payment')),       -- 'invoice_update' added only after decision 6
  code text not null check (code ~ '^[A-Z0-9]{8}$'),    -- the marker in Xero's Reference
  payment_id uuid references public.payments (id),
  invoice_id uuid not null references public.invoices (id),
  external_invoice_id text not null,                    -- Xero InvoiceID (without the tenant prefix)
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  paid_on date not null,
  reference text check (reference is null or length(reference) <= 255),
  seen_amount_due_minor bigint,                         -- Xero at prepare time (last pull or live read)
  seen_updated_utc timestamptz,
  status text not null default 'waiting_approval' check (status in
    ('waiting_approval','approved','sending','sent','failed','blocked','unknown','cancelled')),
  prepared_by uuid not null references auth.users (id), prepared_at timestamptz not null default now(),
  approved_by uuid references auth.users (id), approved_at timestamptz,
  attempts int not null default 0 check (attempts between 0 and 10),
  next_attempt_at timestamptz,
  idempotency_key text check (length(idempotency_key) <= 128),
  key_first_used_at timestamptz,                        -- keys are reused only within 5 minutes (Xero keeps them 6)
  external_id text,                                     -- Xero PaymentID once known
  last_error text check (last_error is null or length(last_error) <= 300),
  finished_at timestamptz,
  unique (business_id, code)
);
-- a NoChase payment is pushed at most once (a cancelled row doesn't count)
create unique index push_one_per_payment on public.accounting_push_items (business_id, payment_id)
  where status <> 'cancelled';
create unique index push_one_external on public.accounting_push_items (business_id, external_id) where external_id is not null;
create index push_due on public.accounting_push_items (business_id, next_attempt_at) where status in ('approved', 'unknown');

-- every call to Xero for a push: append-only (as payments and audit_events)
create table public.accounting_push_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  item_id uuid not null references public.accounting_push_items (id) on delete cascade,
  at timestamptz not null default now(),
  step text not null check (step in ('check', 'lookup', 'send')),
  idempotency_key text,
  http_status int,
  outcome text not null check (outcome in ('ok', 'refused', 'rate_limited', 'auth', 'no_answer', 'conflict', 'duplicate_found')),
  detail text check (detail is null or length(detail) <= 300),   -- Xero's short message; never tokens
  min_remaining int, day_remaining int
);
```
- **RLS** as in M11: members read their business's rows; `api_user` inserts and updates; approving is checked in the API and by a policy (`my_role() = 'admin'` when `status` moves to `approved`). `accounting_push_attempts`: insert only (`revoke update, delete`).
- `private.enqueue_daily_jobs()` is **not** changed: pushes never run on a schedule of their own. A per-minute check queues `accounting_push` only for rows that a person already approved and whose retry time has come (decision 2).
- Nothing in `payments` or `invoices` changes. The push row holds the link to Xero's `PaymentID`.

### 4.3 API (Admin = A, Accounts team = M, Viewer = V)
| Method and path | Who | What |
|---|---|---|
| `GET /accounting/connection` (extended) | A M V | Adds `push: { available, enabled, account_name, counts by status }` |
| `GET /accounting/xero/accounts` | A | Bank accounts that can take payments (read tool `XERO_LIST_ACCOUNTS`, filtered to BANK or payments enabled) |
| `PUT /accounting/push/settings` | A | `{ enabled, account_id }`. Refused (503) while `ACCOUNTING_PUSH_ENABLED` is off. Switching on starts the write-enabled sign-in (decision 12) |
| `GET /accounting/push/candidates` | A M V | Payments that could be pushed: person-recorded, on a Xero-linked invoice of the connected tenant, not reversed, not pushed yet, on invoices the last pull listed as "Xero doesn't show yet" first |
| `POST /accounting/push` | A M | `{ payment_ids: [...] }` (≤ 50) → `waiting_approval` rows. Running it twice returns the same rows (unique index) |
| `POST /accounting/push/:id/approve` | A | Live check (4.4), then `approved` and the job is queued. Answers `blocked` with the reason when the check fails |
| `POST /accounting/push/:id/cancel` | A, or who prepared it | Only before `sending` |
| `POST /accounting/push/:id/retry` | A | For `failed` and `blocked` only: back to `waiting_approval` (a new approval is needed) |
| `POST /accounting/push/:id/mark-in-xero` | A | When the check found the same payment already in Xero: link it (`external_id`) instead of sending |
| `GET /accounting/push?status=&cursor=` | A M V | The list, each with its attempts |
| `GET /accounting/imported/invoices`, `/accounting/imported/contacts` | A M V | Read-only lists of what came from Xero (`external_provider = 'xero'`). These need no D79 approval |

- **Code shape:** a separate `accounting-push.ts` with a `BooksWriter` interface (`readInvoice`, `findPaymentByReference`, `createPayment`), given only when `ACCOUNTING_PUSH_ENABLED=true`. `accounting.ts` stays read only, so M11-T07 keeps guarding the reader. A new test checks that the writer uses only `PUT /Payments`, `GET /Invoices/{id}` and `GET /Payments` (or `XERO_CREATE_PAYMENT`, `XERO_GET_INVOICE`, `XERO_LIST_PAYMENTS` on the fallback path).
- No Composio call while a database connection is held (V10-A1), as in M11.
- Rate limits on the routes as M11 (`WRITE_LIMIT`).

### 4.4 Idempotency, duplicates and conflicts
**Five guards against paying twice:**
1. **One row per NoChase payment** (`push_one_per_payment`). A second Prepare finds the first row.
2. **One send at a time per row.** The job claims a row with `update … set status = 'sending' … where status in ('approved','unknown') and next_attempt_at <= now() returning *` inside `for update skip locked`. A repeated or overlapping job finds nothing to claim.
3. **Xero's `Idempotency-Key`** (proxy path). The key is made from four random UUIDs (Xero's advice), stored on the row before the call, and reused only within 5 minutes of its first use (Xero keeps it 6).
4. **The marker in `Reference`** (`NoChase P-<code>`), always at the **start** of the reference so a length limit can't cut it off. The code is fixed for the row's whole life, across every attempt and every re-approval. A row that has had any send attempt **must reconcile** (4.6) before it sends with a new key. If the payment is found, NoChase adopts its `PaymentID` and marks the row `sent`. No second create.
5. **A row can't be cancelled once a send was attempted.** Its payment may exist in Xero. Only a row with no send attempt can be cancelled, so a cancelled row can never have a twin in Xero.

### 4.6 Uncertain outcomes: reconcile before any retry (review of 2026-12-09)
An outcome is **uncertain** when NoChase sent a create and can't know whether Xero made the payment. This covers:
- no answer, a timeout or a reset;
- a 5xx;
- a Composio failure after the call left;
- the Edge worker stopping mid-call, which leaves a row in `sending` for more than 10 minutes;
- the same error coming back twice for the same key (Xero caches errors).

| Step | Rule |
|---|---|
| 1. Same key first | Within 5 minutes of the key's first use, retry with the **same** key only. Xero replays its stored answer, or makes the payment once. Same-key requests sent at the same time are also deduplicated |
| 2. Wait out the key | After 5 minutes, send nothing until **at least 7 minutes after the last send**. By then the key has expired and any request still in progress has finished |
| 3. Look up, strictly | `GET /Payments?where=Invoice.InvoiceID==guid("…")` (an optimised filter), **all statuses including DELETED**. NoChase then looks for the marker in each `Reference` itself. An exact `Reference==` filter would miss "NoChase P-ABC12345 · the person's text". If the answer can't be read (no `Payments` list), that is **not** "none": the row stays `unknown` and the look-up is retried later. This is the same lesson as the M11 deletion look-up |
| 4a. Found once, AUTHORISED | Adopt its `PaymentID` → `sent` |
| 4b. Found, DELETED | Someone deleted it in Xero → `failed` with "Deleted in Xero after NoChase recorded it; decide before sending again". **Never re-created automatically** |
| 4c. Found more than once | → `failed` with "More than one payment in Xero carries this marker". An Admin is alerted. Nothing is sent |
| 4d. Not found | Read the invoice. If `AmountPaid` went up by exactly this amount since the snapshot, with no marker payment, it is ambiguous → `blocked` for a person. Otherwise send once with a **new** key (back to step 1) |
| 5. Give up | After 5 send attempts → `failed` with "Xero didn't answer; check Xero, then Retry". **Retry** goes through approval again and reconciles again (the code stays) |

**Fallback path without `Idempotency-Key`** (`XERO_CREATE_PAYMENT`): step 1 is not available. Every retry after an uncertain outcome goes through steps 2–4. Before relying on it, NoChase must know whether Composio ever retries a tool call by itself (`next-steps.md` §4, evidence for the raw-request route).

**Pull safety net:** after a push, the pull compares totals. If Xero shows **more** received than NoChase on an invoice that has a pushed payment, the pull lists "Possible duplicate payment in Xero". It doesn't silently record a `sync` payment, which would hide the duplicate and could stop reminders.

**Remaining risk (accepted, visible):** a person types the same payment into Xero by hand between the last check and the send. If the two together are more than the invoice total, Xero refuses the second. Otherwise both exist. The pull safety net then lists it, and a person deletes one in Xero.

**Checks before Approve and again before Send** (live `GET /Invoices/{id}`):
| Check | If it fails |
|---|---|
| Connection connected, tenant = the row's `org_id`, push switched on, account chosen | Waits (`approved`), says why |
| Invoice `Status` = AUTHORISED, same currency | `blocked`: "Paid, voided or changed in Xero" |
| `UpdatedDateUTC` = the one seen at prepare | `blocked`: "Changed in Xero since this was prepared. Pull, then check again" |
| `AmountDue ≥ amount` | `blocked`: "Xero shows less owing than this payment (would overpay)" |
| A Xero payment on this invoice with the same amount and date but no marker (possible double entry) | `blocked`: "Xero may already have this payment"; an Admin can **Mark as already in Xero** |
| NoChase payment not reversed, invoice not void, still linked to this tenant | `cancelled` with the reason |

**Conflicting edits:** NoChase never pushes amounts, lines or contacts, so the only conflict is "Xero changed after we looked". Xero wins (decision 8). For later invoice updates (decision 6): field by field, using `UpdatedDateUTC` as the version. The update is sent only if Xero still has the value NoChase saw; otherwise `blocked`.

### 4.5 Audit
- `audit_events` (append-only) gets: `push_settings_changed`, `push_prepared`, `push_approved`, `push_blocked`, `push_sent` (with Xero `PaymentID`), `push_failed`, `push_cancelled`, `push_marked_in_xero`. Each has the actor, the invoice number, the amount and currency, and the reason.
- `accounting_push_attempts` keeps every call (step, key, HTTP status, outcome, Xero's short message, remaining limits). No tokens and no Composio ids are stored or logged.
- Audit filter: Activity log → `action=push_*`; the Sync Centre links to it, as it does for `books_synced`.

---

## 5. Retry and error handling (push)

| What happened | Status after | Automatic retry |
|---|---|---|
| 2xx with a `PaymentID` | `sent` | — |
| No answer, timeout, connection reset, 5xx (also Xero's 500 when it can't check keys) | `unknown` | Yes, by the reconcile rules in 4.6: the same key within 5 minutes; then wait until 7 minutes after the last send; look up (strict); a new key only if nothing is found. At most 5 send attempts; then `failed` ("Xero didn't answer; check Xero, then retry") |
| 429 minute limit | stays `approved` | After `Retry-After` seconds (proxy path) or 60 s (tool path) |
| 429 day limit | stays `approved` | After `Retry-After`; the Sync Centre says "Xero's daily limit is reached; it continues tomorrow" |
| 400 validation (overpayment, invoice not AUTHORISED, bad account, locked period, Starter plan limit) | `failed` with Xero's message | No: a person fixes it and presses Retry (new approval) |
| 400 "Idempotency Key … is used with a different request" | `failed` | No: a bug; reported as such |
| 401/403, Composio account INACTIVE or REVOKED (expired refresh token after 60 days unused, access removed in Xero) | stays `approved`; the connection becomes `failed` ("Reconnect Xero") | No retries until an Admin reconnects; then the rows continue |
| Push switched off (server flag or business switch) mid-way | stays `approved` | Nothing is sent; continues when switched on |
| The same error repeated with the same key (Xero caches errors) | `unknown` → reconcile (4.6) → new key only if nothing is found | Once; then `failed` |

**Pull sync (unchanged rules, small fixes that need no decision):** the pull keeps its one retry. When D79 is approved and the proxy is proven, the pull can also read `Retry-After` and the remaining-limit headers and show them in the Sync Centre.

---

## 6. The Xero Sync Centre (UI)

The existing `/integrations/xero` page grows into the Sync Centre. Same midnight blue and gold palette (D56, D77; the dark theme is the default), the existing `ui.tsx` pieces (Panel, Pill, EmptyState, ErrorState, SkeletonRows), no sideways scroll at 375 px, and every control does something real.

```
┌ Connection overview ───────────────────────────────────────────────────────────────┐
│ Xero · Demo Company (Global)            [Connected]  [Push: off | on, approval]    │
│ Organisation · Connected since · Last pull · Last push · Morning pull · Bank acct  │
│ [Sync now] [Check the connection] [Disconnect]   Admin: [Push settings…]           │
└────────────────────────────────────────────────────────────────────────────────────┘
┌ Pull  Xero → NoChase ─────────────────┐ ┌ Push  NoChase → Xero ────────────────────┐
│ Invoices · Contacts · Payments ·      │ │ Before D79: today's locked panel          │
│ Credit notes (as today)               │ │ After D79 and switched on:                │
│ Last pull: counts                     │ │  Ready to push (n)    [Prepare selected]  │
│ [Sync all from Xero]                  │ │  Waiting for approval  Xero now vs NoChase│
│                                       │ │                       [Approve] [Cancel]  │
│                                       │ │  Blocked / failed      reason  [Retry]    │
└───────────────────────────────────────┘ └───────────────────────────────────────────┘
┌ Needs attention (pull problems + blocked/failed pushes) ──────────────────────────┐
┌ Sync activity: one timeline of pulls and pushes, filter [All|Pull|Push|Failed] ──┐
│ time · Pull/Push · result · what changed · who approved · Xero PaymentID (push)  │
│ "Every step is in the Activity log" link                                          │
└──────────────────────────────────────────────────────────────────────────────────┘
┌ Imported from Xero (read only), tabs [Invoices | Contacts] ──────────────────────┐
│ Invoices: number · client · total · amount due · due · status · last from Xero    │
│ Contacts: name · billing email · invoices · linked since                          │
│ Rows open the NoChase invoice or client page; no edit controls here               │
└──────────────────────────────────────────────────────────────────────────────────┘
```
- **Approve** shows the facts side by side: NoChase payment (amount, date, who recorded it) and Xero now (amount due, last changed, status), plus the bank account. The button says what it does: "Record £250.00 in Xero".
- Viewers see everything and act on nothing. The Accounts team prepares, and an Admin approves (decision 3).
- While D79 is not approved, the Push panel stays as it is today ("Not available: NoChase only reads your books").
- Read-only parts that need no D79 (the merged activity timeline, the Imported invoices and contacts tabs) can be built first, if Nasreen wants them.

---

## 7. Test plan

Automated tests run against the **TEST** Supabase project with Xero as a stand-in (`FakeBooks` + a `FakeWriter`, and a stand-in `fetch` for the Composio paths, as `m11-readers.test.ts`). Live tests use the **Xero Demo Company only**, connected by Nasreen. Never real books.

| ID | Case | Expected |
|---|---|---|
| M12-T01 | **Payment push success**: prepare → approve → job | One `PUT /Payments` with InvoiceID, AccountID, amount, date, `Reference` "NoChase P-<code>" and an `Idempotency-Key`; row `sent` with `external_id`; audit `push_prepared`, `push_approved`, `push_sent` |
| M12-T02 | **Duplicate prevention**: Prepare twice; Approve twice at once; two jobs at once; a retry after the key expired | One row; one approval; one send; after 6 minutes the marker look-up finds the payment and no second `PUT` is made |
| M12-T03 | **Partial payment**: invoice 1,000.00, push 400.00 | Sent; the next pull records nothing new (difference 0); NoChase balance 600.00 = Xero amount due |
| M12-T04 | **Overpayment refused** | Amount > Xero's amount due → `blocked` before sending; no `PUT` |
| M12-T05 | **Failed push and safe retry**: timeout after Xero created the payment | `unknown` → same key within 5 minutes → Xero's cached answer → `sent`; after 5 minutes: look-up finds the marker → `sent`; exactly one payment in the stand-in |
| M12-T06 | **Failed push, Xero refused** (400 invoice not AUTHORISED, locked period) | `failed` with Xero's message; no automatic retry; Retry needs a new approval |
| M12-T07 | **Expired token** (401 / Composio INACTIVE) | Row stays `approved`; connection `failed` ("Reconnect Xero"); no further calls; after reconnect the row is sent once |
| M12-T08 | **Rate limit**: 429 minute with `Retry-After: 30`; 429 day | Next attempt not before 30 s; day limit → waits and says so; no row lost or sent twice |
| M12-T09 | **Invoice changed in Xero before push** (new `UpdatedDateUTC`, a payment added there, voided) | `blocked` with the reason; after a pull and re-approval it sends (or cancels if the invoice is no longer open) |
| M12-T10 | **Conflicting edits**: the same payment typed into Xero by hand | "Xero may already have this payment" → `blocked`; **Mark as already in Xero** links it; nothing sent; the pull shows no gap |
| M12-T11 | **Repeated job**: the `accounting_push` job delivered twice; a worker stopped during `sending` | The second job claims nothing; a stale `sending` becomes `unknown` → look-up before any resend |
| M12-T12 | **Audit history** | Every step has an `audit_events` row with actor, invoice, amount and reason; `accounting_push_attempts` has every call; both are append-only (update and delete refused for `api_user`) |
| M12-T13 | **Approval only**: no job, rule or AI creates or approves a push; Members can't approve; Viewers can't prepare; another business can't see or act on rows (RLS) | 403s; RLS isolation as M11-T08 |
| M12-T14 | **Kill switches**: server flag off; business switch off; switched off mid-way | 503 on settings; nothing sent; approved rows wait and continue when on |
| M12-T15 | **Writer allowlist**: the reader still calls only `READ_TOOLS` (M11-T07); the writer only the listed paths or tools | Static test, as M11-T07 |
| M12-T16 | **Pull and push don't overlap** | A push waits while a pull runs and the other way round; the daily check still waits for the pull |
| M12-T17 | **Foreign currency**: invoice in USD, bank account in GBP | Sent with `BankAmount` or `CurrencyRate` per decision; or blocked when the chosen account's currency doesn't match (if decided so) |
| M12-T18 | **Reversal of a pushed payment** | Not pushed (decision 5); a "Delete it in Xero" task appears; the pull then records the reversal from Xero's side |
| M12-T19 | **Uncertain outcome, payment deleted in Xero**: timeout, then the marker payment is found with status DELETED | `failed` ("Deleted in Xero…"); no second create |
| M12-T20 | **Uncertain outcome, unreadable look-up**: the look-up answer has no `Payments` list | Stays `unknown`; nothing sent; retried later |
| M12-T21 | **Marker with the person's own reference**: reference "NoChase P-ABC12345 · BACS 991" | The look-up by invoice finds it; no exact-match miss |
| M12-T22 | **Cancel after a send attempt** | Refused (409); only rows with no send attempt can be cancelled |
| M12-T23 | **Pull safety net**: Xero shows more received than NoChase on an invoice with a pushed payment | Listed as "Possible duplicate payment in Xero"; no `sync` payment recorded for the excess |
| M12-T24 | **Wait-out rule**: after 5 minutes with no answer | No send before 7 minutes after the last send; then look-up, then at most one new key |
| M12-R00 | **Write-back lock while D79 is open** (`m12-readonly-guard.test.ts`, added 2026-12-09) | Every accounting tool in `apps/api/src` is in `READ_TOOLS`; no Composio proxy or direct Xero calls; no push route, job or switch; no web call to a push endpoint. Changed only in the same commit as approved push code |
| M12-R01 | **Regression: existing pull sync** | `m11.test.ts` 13/13, `m11-xero.test.ts` 3/3, `m11-readers.test.ts` 8/8 unchanged; the whole API suite and web 37/37 pass |
| M12-R02 | **Regression: pull with push data present** | A pull after pushes records no duplicate payments; V11-A2 gap disappears only for pushed invoices; the problems list is unchanged otherwise |
| M12-L01 | **Live, Demo Company** (after M11-T11 passes) | Connect with write scopes; push a partial payment; see it in Xero with the marker; pull: balances match; repeat the same approval: no second payment; delete it in Xero; pull: the difference is listed for a person (a person's payment is never taken back by a sync; corrected 2026-12-15 after the live run) |
| M12-W01 | **Web** | Sync Centre at 1440, 1100 and 375 px; keyboard and screen reader (a11y tests as `a11y.test.tsx`); approve dialog focus; empty, loading and error states |

---

## 8. Order of work, and what needs Nasreen and Razeen

The detailed, prioritised checklist (M11-T11 steps, Nasreen's questions, the evidence for the raw-request route, and the write-back lock) is in `next-steps.md`.

| Step | What | Needs |
|---|---|---|
| 0 | This plan and D79 | Done (this PR) |
| 1 | **Razeen decides D79** (items 1–14) | Razeen |
| 2 | M11-T11: the live pull test on the Xero Demo Company | Nasreen (connect the Demo Company) |
| 3 | Read-only Sync Centre parts (imported invoices and contacts, merged activity) | Nasreen's OK on the UI; no D79 needed |
| 4 | Prove the Composio proxy with a read-only GET on the Demo Company | Nasreen (Composio key scope for proxy execution) |
| 5 | Migration (test first), writer, routes, job, tests M12-T01..T18, R01, R02 | D79 approved |
| 6 | Write-enabled auth config (`accounting.payments`, `accounting.settings.read`) on the test project; M12-L01 on the Demo Company | Nasreen creates the auth config and signs in |
| 7 | Prompt 2 audit, `validation-report.md` with one Green-Gate status; then the demo project | — |
| 8 | Invoice field updates (decision 6), only if approved | Razeen |

**Risks** (also in `risk-register.md`): R-21 a payment recorded twice in the books; R-22 writing to a real organisation's books; R-23 Composio's proxy route changes or isn't available on our plan; R-24 a free Xero plan's 1,000 calls a day.
