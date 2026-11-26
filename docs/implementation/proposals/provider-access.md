# Proposal: NoChase provider access (support and monitoring)

- **Date:** 2026-11-24
- **Raised by:** Nasreen ("as the software provider we should be able to check problems and work on them")
- **Decision needed from:** Razeen (D37)
- **Status:** **Decided 2026-11-26 by Nasreen: A + B** (decisions.md D37). Not built yet: A with Milestone 6, B after it

## The need
When something goes wrong for an agency (an import fails, a reminder is blocked, a page errors), the NoChase team must be able to find out why and fix it.

## The constraint
The product's first non-negotiable rule is **tenant isolation**: nobody sees another business's data (PRD; audit prompt §2 rule 1). Agencies' invoices and their clients' names and emails are personal and business data, so **unlimited "see everything" access would break that promise**. It also creates privacy-law risk worldwide (GDPR, India's DPDP Act, etc.) and makes any staff account a target.

**Today, by default:** the database owner login (Supabase dashboard) can technically read everything. That is "break-glass" engineering access and should stay rare and recorded.

## Options

| Option | What NoChase staff can do | Customer data visible? | Effort | Risk |
|---|---|---|---|---|
| **A. Operations console** (recommended, first) | See system health per business: errors, failed imports, blocked drafts, job status and versions. Totals and counts only (e.g. "Orbit Digital: 21 invoices, 3 failed imports today, last error X") | **No**: no invoice details, names or emails | Small | Low |
| **B. Support access with permission** (recommended, second) | The agency's Admin clicks "Allow NoChase support for 72 hours". Staff then see that business **read-only**. Every page viewed is logged and shown to the agency ("NoChase support viewed Invoices on 24 Nov"). The Admin can revoke at any time | Yes, but only with the agency's permission, read-only, time-limited and audited | Medium | Low–medium |
| **C. Full access to everything** | Staff can see and change all data of all businesses at any time | Yes, always | Small | **High**: breaks the isolation promise, privacy risk, staff accounts become high-value targets |

## Recommendation
- **Build A, then B.** Together they cover "check problems and work on them" without breaking trust.
- **Writes (fixing data) stay with the agency.** Or, in an emergency, through engineering break-glass with a written reason, recorded in the audit log.
- **Not C.**

## Questions for Razeen
1. Approve **A** (operations console, counts only)?
2. Approve **B** (support access only when the agency allows it: read-only, 72 hours, audited and visible to them)?
3. Who on the NoChase team gets staff access? (Proposed: Nasreen and Razeen only, with two-factor sign-in.)
4. When is it built? (Proposed: A with Milestone 6 (jobs, audit and dashboard); B in Milestone 7.)
