# NoChase

*Zero Chasing. Faster Payments.*

NoChase is an invoice follow-up assistant for small B2B service businesses worldwide. It imports invoices and payments, works out the exact balance, decides whether a reminder is appropriate today, prepares one fact-checked reminder per client, gets a person's approval, re-checks everything just before sending, and tracks the reply or payment until the invoice is settled.

- **Status:** planning complete; the build has not started (Milestone 1 is waiting for design approval and decisions; see `docs/implementation/00-planning-report.md`).
- **Project:** supervised internship at Webverse Arena OPC Private Limited. Developer: Nasreen Banu A. Reviewer and approver: Razeen Shaheed.
- **Data:** synthetic only. No real customer data or real sending.

## Where things are

| Folder | Contents |
|---|---|
| `docs/prd/` | PRD v2.2 (`nochase-prd-v2.md`), Complete PRD v1.2 (`complete/` sources, built to `nochase-complete-prd-v1.pdf`), acceptance criteria |
| `docs/implementation/` | Implementation plan: planning report, decisions, architecture, integrations, risks, testing strategy, 7 milestone folders |
| `docs/design/` | Wireframes W1–W12, flowcharts, dashboard mockup (`ui/nochase-dashboard.html`) |
| `docs/architecture/` | Task 4 architecture, ERD and sequence diagram |
| `docs/research/` | Market, competitor, legal and change-request research |
| `docs/daily-reports/` | Task 1–4 reports (as submitted) |
| `docs/prompts/` | Prompt 1: PRD-to-implementation planning protocol |
| `fixtures/` | 20 synthetic invoices used as golden test data |
| `scripts/` | Reference rules, check scripts and PDF builders |

## Checks

Run from this folder (Python 3 with `reportlab` and `pypdfium2` for the PDF builders):

```
python scripts/check_task02.py
python scripts/check_task03.py
python scripts/check_task04.py
python scripts/check_nochase_prd.py
python scripts/check_cr09.py
```

## Confirmed tech stack (demo phase, free tiers)

React + Vite + TypeScript, Tailwind + shadcn/ui, Render (static site + free web service), Node.js + Fastify, pg-boss, Supabase Postgres + Auth with row-level security, OpenRouter free models, Resend (email), Twilio (WhatsApp sandbox).
