# Proposed documentation folder structure

**Date:** 2026-12-14. **Status:** proposal, waiting for Nasreen's approval (Q-28). Nothing here has been created except this audit folder.

## 1. Where the audit lives, and why
The five audit files are in a **new folder, `docs/documentation-audit/`**. No existing folder fits: `docs/implementation/` holds the product build and milestone records, and the audit is about the documents themselves. The folder is a record of this audit and stays as it is after approval.

## 2. Recommendation: Option A (keep every path, add what is missing)
Most existing paths are load-bearing:
- `CLAUDE.md` and both prompts name `docs/prompts/` and `docs/implementation/`.
- `README.md` links the deploy guide and the hosting doc.
- The PRD v2 header, every milestone report and every daily report link `docs/implementation/decisions.md` and the milestone folders.
- Many of those files are submitted or historical, so their links **cannot be edited**.

Moving them would break links that may not be repaired. Option A therefore keeps every existing file where it is, adds **one index**, and adds **four new folders** for what is missing. Every one of the twelve required areas then has exactly one home, with no duplicate folders.

```
README.md                         project front page (status line to update, Q-13)
CLAUDE.md                         agent rules (unchanged)
docs/
├── README.md                     NEW  index: one line per area below, "start here", current status
├── overview/                     NEW  project overview
│   ├── project-overview.md       NEW  what NoChase is, who it is for, where it stands (plain language)
│   └── glossary.md               NEW  statuses, holds, promises, Green Gate, kill switch ...
├── prd/                          product and requirements (unchanged)
├── product/                      product brief (unchanged; Option B would merge it into prd/)
├── research/                     research, Day 1 originals included (unchanged)
├── design/                       flowcharts, wireframes, ui/, logo/ (unchanged)
├── architecture/                 Task 4 architecture record (unchanged)
├── engineering/                  task engineering notes (unchanged)
├── qa/                           Task 9 QA and security (arrives when Task 9 is merged, Q-4)
├── implementation/               milestones, decisions, change log, roadmap, current architecture,
│   │                             integrations, testing strategy, risk register (unchanged)
│   ├── decisions.md              the single decision register
│   ├── changelog.md              the single specification change log
│   └── milestone-NN-*/           one folder per milestone
├── daily-reports/                task-0N.md + task-0N-complete-report.pdf (unchanged)
│   └── templates/                NEW  daily-report-template.md, report standard (§A)
├── troubleshooting/              NEW  central troubleshooting log (§B)
│   └── troubleshooting-log.md
├── client-guides/                NEW  guides for clients, reviewers and maintainers (§D)
│   ├── business/                 one guide per feature, no technical detail
│   └── technical/                the same features, for developers and maintainers
├── submission/                   NEW  final submission: manifests and checklists only (§C)
│   └── final-submission-manifest.md
├── prompts/                      agent prompts (unchanged; CLAUDE.md depends on the path)
└── documentation-audit/          this audit (new, already created)
```

### How the twelve required areas map

| Area | Home | New or existing |
|---|---|---|
| Project overview | `docs/README.md` (index) and `docs/overview/` | New |
| Product and requirements | `docs/prd/` (+ `docs/product/`, see Option B) | Existing |
| Research | `docs/research/` | Existing |
| Design | `docs/design/` | Existing |
| Architecture | `docs/implementation/architecture.md` and `integration.md` (current); `docs/architecture/` (Task 4 record) | Existing; the index explains the split |
| Engineering | `docs/engineering/`, `docs/qa/`, `docs/implementation/testing-strategy.md`, `security-review-2026-12/` | Existing |
| Milestones | `docs/implementation/milestone-*`, `ui-v7-redesign/`, `ui-redesign/` | Existing |
| Decisions | `docs/implementation/decisions.md` (+ `changelog.md`) | Existing; one register, no copy |
| Daily reports | `docs/daily-reports/` (+ `templates/`) | Existing (+ new subfolder) |
| Troubleshooting | `docs/troubleshooting/` | New |
| Client guides | `docs/client-guides/` | New |
| Final submission | `docs/submission/` (manifests); the ZIPs themselves are built outside git | New |

## 3. Option B (cleaner tree, more risk; not recommended now)
- Merge `docs/product/` into `docs/prd/`.
- Move `architecture.md`, `integration.md` and `hosting-cloudflare.md` into `docs/architecture/`.
- Move `docs/qa/` and `security-review-2026-12/` under `docs/engineering/`.

**Cost:** links inside frozen files break, for example `payments-mvp-prd-v1.md` → `docs/product/...`, and every report → `docs/implementation/architecture.md`. They could not be fixed without editing historical files. Stubs left at the old paths would be duplicates, so they are not proposed. **If Option B is wanted, do it after the final submission, in one reversible commit.**

## 4. Naming rules for new files
- Lower case, hyphens, no spaces (the existing `NOCHASE PRD.pdf` keeps its name: renaming it is out of scope).
- Daily reports: `task-NN.md` and `task-NN-complete-report.pdf`, as now.
- Dates: ISO `YYYY-MM-DD`.
- Any reformatted copy of a submitted file gets the suffix `-reference-copy` and, as its first line: **"Reformatted Reference Copy – Not the Original Submitted Version"**. It is placed next to the original and never replaces it. **None will be made until approved.**

---

## A. Daily report standard (for Task 10 onward; not implemented yet)

**Files per task:** `docs/daily-reports/task-NN.md` (editable source) and `docs/daily-reports/task-NN-complete-report.pdf` (built from it by `scripts/build_report_pdf.py`). A template will be added at `docs/daily-reports/templates/daily-report-template.md` after approval.

**The 15 sections, in order:**
1. Project and task details: project, task number and title, date, developer, reviewer, branch, commit.
2. Objective.
3. Understanding of the requirements, including the original task brief copied word for word.
4. Planned work.
5. Actual work: planned versus done, with reasons for any difference.
6. Implementation details: key design choices explained.
7. Deliverables and filenames: a table of path, purpose, and new or changed.
8. Testing and verification: commands, real output and totals. **"My verification (developer)"** sits here as a sub-section left for Nasreen (Q-7).
9. Evidence and screenshots: numbered "Figure N: caption" labels, each pointing to its file.
10. Errors and resolutions: each one also gets an entry ID in the troubleshooting log (§B).
11. Pending work and blockers.
12. Next day's plan.
13. Self-assessment with justification, written by Nasreen. **"My explanation of a key decision"** sits here as a sub-section (Q-7). Whether this section applies to earlier reports is Q-6.
14. Actual time spent: a table of activity and hours, filled by Nasreen.
15. Final submission checklist: the tick list in §C below.

**PDF requirements:** body type of at least 10.5 pt in a readable serif or sans-serif; headings numbered like the sections; **page numbers** ("Page N of M") in the footer; a header with the project and task number; tables with repeated header rows, borders and no clipped columns; screenshots scaled to the page width with their caption underneath; a contents list for reports over 8 pages. This needs changes to `scripts/build_report_pdf.py`. That script is documentation tooling, but it is code, so the change is a separate step needing approval (migration plan, step 7).

**Rules kept from now:** no secrets; synthetic data only; test totals copied from real output; nothing claimed as done that was not run.

## B. Central troubleshooting log (not implemented yet)

**File:** `docs/troubleshooting/troubleshooting-log.md`, one table with one row per problem. Long entries get a sub-section below the table under their ID.

| Field | Content |
|---|---|
| ID | `TS-001`, ... (never reused) |
| Date | When first seen (ISO) |
| Milestone | M1..M13, Task N, or "Redesign D77" |
| Component | API, web, database, jobs, Edge, CI, tests, docs, provider (Composio, Resend, Meta ...) |
| Symptom | What was seen, in plain words |
| Reproduction and evidence | Steps or test name; where the output is recorded (a file and section) |
| Impact | Who or what was affected; severity as given by the source |
| Root cause | Marked **Confirmed** or **Suspected**, exactly as the source says. Left empty if the source gives none |
| Fix or workaround | As recorded; "None yet" if open |
| Verification | The test or check that proved the fix, from the source |
| Status | Open / Fixed / Workaround / Won't fix (with who decided) |
| Related files or commits | Paths and commit hashes |

**Sources, in this order:** `milestone-*/issues.md`; the "Issues Found / Fixed" parts of every `validation-report.md`; the "Found and fixed while building" parts of every `implementation-report.md`; `security-review-2026-12/report.md` (open P3 items); `docs/qa/task-09-defect-log.md`; the M12 deploy lesson (`milestone-12-gap-fixes/implementation-report.md`); and the flaky-test and shared-database notes recorded in `testing-strategy.md`.

**Rules:**
- **Never invent a cause or a fix.** If the source does not say, the field says "Not recorded".
- No secrets, keys, tokens, real e-mail addresses or project passwords; project refs only where they are already in the docs.
- Every row cites its source file.
- The log is **kept during development**, and a row is added when a problem is found.
- The consolidated, cleaned package of the log is made **once, for the final submission**, not every day.

## C. Flat submission ZIPs (not implemented yet)

- **The repository stays organised in folders.** ZIPs are built from it and are **not committed**. They go to a git-ignored output folder, such as `submission-build/`; adding that ignore line is a small step needing approval.
- **Flat:** every file sits at the ZIP root, with no folders inside.
- **Unique, clear names:** `NoChase_<Area>_<Short-Name>.<ext>`, for example `NoChase_Task10_Daily-Report.pdf`, `NoChase_Task10_Daily-Report-Source.md`, `NoChase_M12_Validation-Report.md`, `NoChase_Decisions-Register.md`. No two files may share a name. Where a name would clash, the area prefix tells them apart.
- **A manifest per package** at `docs/submission/<package>-manifest.md` lists each file in the ZIP: the ZIP name, its repository path, the git commit it came from, and its SHA-256.
- **Verified before "ready":**
  1. list the ZIP and confirm there are no folders and no duplicate names;
  2. confirm every manifest file is present and no extra file is;
  3. compare the checksums with the repository files;
  4. open every PDF;
  5. search the extracted contents for secret patterns (`.env`, `sk_`, `service_role`, keys) and the demo project ref;
  6. confirm that the original submitted files are byte-identical to their committed versions.
  Only then is the manifest marked **Ready**, with the date and who checked it.
- **Final submission checklist (also §A, section 15):** report Markdown and PDF present; PDF pages numbered; screenshots labelled; tests re-run and totals match; troubleshooting entries added; no secrets; manifest verified.

## D. Client-friendly guides (not implemented yet)

**Readers:** business owners and their clients, reviewers, developers and future maintainers.

**Two kinds, kept apart:**
- `docs/client-guides/business/<feature>.md` uses plain language only: no code, table names or API paths.
- `docs/client-guides/technical/<feature>.md` is for developers and maintainers: routes, tables, jobs, tests, and links to the milestone and decision records.

**Every guide has the same four headings:** **What it does**, **Why it exists**, **How it works** and **Limits** (what it does not do, test-only restrictions and known open issues). Each fact is taken from the PRD, `decisions.md` or a milestone report and cites it, so no guide adds a new claim.

**First guides proposed (one business and one technical file each):**
1. Getting started (sign-up, business profile, roles).
2. Bringing invoices in (CSV import, creating invoices, accounting sync).
3. Balances, statuses and holds.
4. Who to remind and why (priority list).
5. Reminders: draft, approval, final re-check, sending.
6. The safety switches (kill switch, test inboxes, daily limit).
7. Client replies and promises.
8. Client email inside NoChase (Gmail and Outlook).
9. Accounting tools (Xero, QuickBooks; Zoho Books dropped per D78, Q-12).
10. Currency display.
11. The dashboard.
12. WhatsApp, once M13 has passed its gate.
