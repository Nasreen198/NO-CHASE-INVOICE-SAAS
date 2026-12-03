# Validation note: Xero reader hardening (2026-12-04)

Scope changed during the work: Nasreen said Xero is connected and Zoho Books (or any other tool) isn't needed, so
no Zoho Books connector was built. This note covers only the reader hardening. Sync rules are unchanged.

## What was checked
| Area | Finding | Change |
|---|---|---|
| Answers as JSON text | Only a top-level `data` string was read as JSON; JSON text one level down (`data.data` as text, a list as text) was missed, so the reader saw "nothing" | The finders read JSON text at every level they look at |
| List names | `Invoices` / `Payments` matched only in that exact letter case | Matched in any letter case |
| Organisations | Read only from a bare list, `connections`, `data` or `items` | Any list a few levels down whose rows carry `tenantId` / `tenant_id` |
| `/Date(ms+HHMM)/` | The offset was ignored, so the UTC day was used (a +1300 organisation's 9 December invoice read as 8 December) | The calendar day at the organisation's offset |
| Paging | Stopped at any page shorter than 100, so a smaller page size (for example 50) ended the read after one page and synced only part of the books **without** saying so; a page number Composio ignores would have read the same page 100 times | Xero's `pagination.pageCount` / `pageSize` when sent; a repeated page or the cap stops and is listed as "more invoices than one sync reads"; an answer without the list ends the read |
| Deletion look-up | An unreadable answer to "these invoice ids?" counted every asked invoice as deleted, so the sync would void them | That look-up fails the sync (plain reason, nothing changed) when its answer has no `Invoices` list; an empty list still means deleted |
| Missing amounts | A missing total or amount due was listed as "Amounts don't fit USD (2 decimal places)" | "The total can't be read" / "The amount due can't be read" |
| Missing optional fields | Email, due date (falls back to the invoice date), amounts as text: already fine | Tests added |

QuickBooks shares the finders (JSON text, letter case). Its own paging and look-up weren't changed (not in use;
Nasreen: Xero only). Its deletion look-up has the same "unreadable means deleted" risk; only worth fixing if
QuickBooks is ever offered.

## Checks run (this worktree)
- `npx vitest run test/m11.test.ts test/m11-xero.test.ts test/m11-readers.test.ts` (test project): m11 13/13, m11-xero 3/3,
  m11-readers 8/8. The first run had one failure in M11-T04 that wasn't caused by this change: the test compared the
  payment date (the business's own today, Asia/Kolkata) with today in UTC, so it failed between 00:00 and 05:30 IST.
  The test now uses the business's own today; the rerun passed.
- `npx tsc --noEmit -p .`: clean.
- `node scripts/prepare-edge.mjs`, then `deno check index.ts` in `supabase/functions/api`: clean.

## Still a live test
M11-T11 (Xero Demo Company: connect, first sync, a payment there settles here, void → void) hasn't run against a
real organisation. Nothing was deployed from this branch.
