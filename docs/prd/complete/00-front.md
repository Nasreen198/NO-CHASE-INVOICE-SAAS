<!-- cover
org: Webverse Arena OPC Private Limited · Supervised internship project
title: NoChase: Intelligent Invoice Follow-Up & Recovery Management
subtitle: Complete Product Requirements Document (PRD)
lead: **Zero Chasing. Faster Payments.** A non-collecting follow-up system that manages every unpaid invoice from import to settlement, with fact-checked reminders that a person approves and a final re-check before anything is sent.
Document: Complete MVP PRD, consolidating Task 1, Task 2, Task 3 and the NoChase PRD v2
Version: Complete v1.2
Date: 2026-11-19 · updated 2026-11-22
Author: Nasreen Banu A (developer intern)
Reviewer: Razeen Shaheed
Status: Draft: awaiting mentor review and founder approval
Sprint position: End of Task 3 of a 10-working-day project (build planned for Days 4–10)
disclosure: Research and drafting were AI-assisted (Claude). Nothing in this document has been built, deployed or tested with real customers. All companies, people and invoices are fictional. This document is not legal advice.
-->

# Document Control

## Purpose of this document

This is the complete Product Requirements Document (PRD) for **NoChase**. It brings together, in one place, everything produced in the first three tasks of the project and the NoChase PRD v2:

| Task | Phase | Source documents merged into this PRD |
|---|---|---|
| Task 1 | Research: buyers, workflows, competitors | docs/research/01-buyer-and-workflow-research.md, docs/research/01-competitor-comparison.md, docs/research/02-verification-and-extended-competitors.md, docs/daily-reports/task-01.md |
| Follow-up research | Competitors, pains, core and MVP | docs/research/03 to 08, docs/product/core-product-and-features.md |
| Task 2 | Research: invoices, reminders, stop conditions | docs/research/02-invoice-state-machine.md, docs/research/02-safety-and-acceptance-cases.md, fixtures/sample-invoices.csv |
| Task 3 | Product definition | docs/prd/payments-mvp-prd-v1.md, docs/prd/payments-acceptance-criteria.md |
| PRD v2 | NoChase product definition | docs/prd/nochase-prd-v2.md |

It also adds things that did not exist before:
1. **A step-by-step explanation of the workflow**, with a worked example that follows one invoice from import to settlement (Chapters 19 and 20).
2. **A chapter for each of the ten approved features** explaining the problem, the rules, the edge cases and the tests (Chapter 21).
3. **A technology chapter set** saying which technology is used where, and why (Chapters 28 to 33).
4. **Personas and an anti-persona** (Chapter 10).
5. **A traceability matrix** linking every pain point to the feature, requirement, story and test that addresses it (Appendix B).

The source documents stay in the repository. **If this PRD and a source document disagree, this PRD wins for the MVP**, because it was written last and resolves the conflicts listed in Appendix A.

## Status of approvals

| Item | Status |
|---|---|
| Mentor review of Task 1 research | Pending |
| Mentor review of Task 2 research | Pending |
| Mentor review of Task 3 PRD and this document | Pending |
| Founder approval checklist (Chapter 46) | Not yet signed |
| Customer interviews | Not conducted (need founder approval) |
| Legal review (each launch region) | Not conducted |
| Live email sending | Not allowed: test inboxes only |

## Version history of this document

| Version | Date | Change |
|---|---|---|
| Complete v1.0 | 2026-11-19 | First consolidated PRD: Task 1–3 content, NoChase v2 decisions, detailed workflow, worked example, feature chapters, technology, personas, traceability |
| Complete v1.1 | 2026-11-21 | Confirmed free demo stack (developer-confirmed; founder sign-off pending): Resend email and Twilio WhatsApp replace Apps Script/MailApp; pg-boss replaces Render Cron; direct Supabase reads with RLS; OpenRouter free models; all ISO currencies. Chapters 1.8, 1.9, 17, 19, 26–33, 35, 38, 42, 44, 46, 47 updated; Section 34.14 UX reference images added |
| Complete v1.2 | 2026-11-22 | Launch market changed to worldwide (small B2B businesses anywhere): India-specific framing, defaults, legal items and examples generalised |

## Conventions used

| Convention | Meaning |
|---|---|
| F1–F10 | The ten approved product features (Chapter 21) |
| P1–P10 (pains) | Customer pain points (Chapter 7) |
| G1–G11 | Checks in the chase gate (Chapter 12) |
| FR-nn | Functional requirement (Chapter 22) |
| NFR | Non-functional requirement (Chapter 27) |
| US-nn | User story in Given/When/Then form (Chapter 37) |
| AT-xx-nn, EC-nn | Acceptance tests and edge cases (Chapter 38) |
| inv-nnn | Synthetic invoice fixture (Chapter 39) |
| RK-nn | Risk in the risk register (Chapter 41) |
| C1–C8, D1–D9 | Confirmed and proposed decisions (Chapter 46) |
| `code_style` | A status, field, event or file name written exactly as the software will use it |
| *(design choice)* | A decision we made, not a legal requirement |

**Evidence grades used throughout:**

| Grade | Meaning | Example |
|---|---|---|
| A | Statute, regulator, platform rule, or a vendor's own documentation | Google Apps Script quotas page, EU Late Payment Directive, Zoho Books help |
| B | Real-user reviews or community forums | QuickBooks community threads, G2 snippets |
| C | Vendor marketing or blogs | Vendor feature pages, vendor blogs |
| — | Assumption: not yet evidenced | "Owners record promises in memory" |

# How to Read This Document

This PRD is long because it is meant to be self-contained: a new team member should understand the market, the users, the rules, the workflow and the technology without opening another file. You do not need to read it front to back.

## Reading paths by role

| If you are… | Read these chapters first | Why |
|---|---|---|
| The founder deciding whether to approve | 1, 17, 21, 42, 46 | Summary, scope, features, build plan, sign-off checklist |
| The mentor reviewing the intern's work | 1, 7, 11, 12, 19, 38, 44 | Evidence, state machine, safety gate, workflow, tests, assumptions |
| A developer about to build | 11–14, 19–26, 28–33 | Rules, workflow, features, requirements, data, technology |
| A tester | 36–39, 41 | Edge rules, stories, acceptance tests, fixtures, risks |
| A designer | 10, 19, 20, 34 | Personas, workflow, worked example, screens |
| Someone new to accounts receivable | 3, 4, 5, 6, 7 | Glossary, market, customers, jobs, pains |

## How the chapters are grouped

| Part | Chapters | What it answers |
|---|---|---|
| Part A: Background and research (Task 1 and follow-up) | 1–10 | Who are we building for, what hurts them, who else serves them, who will use NoChase? |
| Part B: Invoices, money and safety rules (Task 2) | 11–16 | How does an invoice move, when may we remind, what must never happen, which laws apply? |
| Part C: Product definition (Task 3 and v2) | 17–27 | What is in the MVP, how does the workflow run, what must the software do? |
| Part D: Technology | 28–35 | Which technologies, where, and why; how it is tested and deployed |
| Part E: Quality and risk | 36–41 | How do we know it works, and what could go wrong? |
| Part F: Plan and governance | 42–47 | Build plan, business offerings, open questions, interviews, sign-off, sources |
| Appendices | A–B | Document history and traceability matrix |

## Three ideas that explain the whole product

1. **Rules decide, AI assists.** Balances, statuses, holds, sending permission and the final check are exact code. AI only drafts wording and suggests what a client reply means, and a person confirms both (Chapters 12 and 30).
2. **A person approves every message, and the system checks again before sending.** Approval is bound to the exact text and facts; any change needs re-approval. A payment, dispute or hold that arrives after approval blocks the send (Chapters 21 and 26).
3. **Never ask for money that is not owed.** A client's "I've paid" pauses reminders until the payment is recorded; partial payments change the amount asked; disputes and opt-outs stop everything (Chapters 13 and 21).
