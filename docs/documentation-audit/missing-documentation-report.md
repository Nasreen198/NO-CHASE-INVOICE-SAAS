# Missing documentation report

**Date:** 2026-12-14. **Status:** findings only; nothing below has been written yet. Each item says where it would go (see `proposed-folder-structure.md`) and what it would be built from. Nothing is to be invented: where a source is missing, the item says so.

## Required by the new standards

| ID | Missing | Proposed home | Built from | Blocked by |
|---|---|---|---|---|
| M-1 | A documentation index ("start here", one line per area, current status) | `docs/README.md` | This audit | Q-28 |
| M-2 | A plain-language project overview, plus a glossary of statuses, holds, promises, Green Gate and kill switch | `docs/overview/project-overview.md`, `glossary.md` | `README.md`, PRD v2 §1, `implementation.md`, PRD state-machine sections | Q-9, Q-13 |
| M-4 | A daily-report template and the written 15-section standard | `docs/daily-reports/templates/` | `proposed-folder-structure.md` §A | Q-6, Q-7 |
| M-5 | A central troubleshooting log | `docs/troubleshooting/troubleshooting-log.md` | issues, validation and implementation reports, the security review, the Task 9 defect log | Q-4 (Task 9 source) |
| M-6 | Client-friendly guides, business and technical | `docs/client-guides/` | PRD, decisions, milestone reports | Q-9, Q-12, Q-14 |
| M-7 | Submission manifests and a ZIP check procedure | `docs/submission/` | `proposed-folder-structure.md` §C | Q-5 (what was submitted) |
| M-8 | The Task 10 report (when Task 10 is done) | `docs/daily-reports/task-10.md` + PDF | The new template | M-4 |

## Gaps in the project record

| ID | Missing | Where it is expected | Notes |
|---|---|---|---|
| M-3 | **"NoChase gap report: Phase 1 audit"**, the source of M12 items A1-A9 | Cited by `milestone-12-gap-fixes/*`, `requirements-traceability.md` and others | Not in the repository (Q-21) |
| M-9 | `milestone.md` and `test.md` for **M12 gap fixes** | `docs/implementation/milestone-12-gap-fixes/` | Only the implementation and validation reports exist. The plan seems to have lived in the M-3 report. The test record is inside the validation report |
| M-10 | `implementation-report.md` for **M10b Outlook** | `docs/implementation/milestone-10b-outlook/` | Every other gated milestone has one. What was built may be recorded in `validation-report.md` |
| M-11 | `issues.md` for **M4b and M8-M12** | Each milestone folder | M1-M7 have one. From M8 on, issues appear to be kept inside `validation-report.md`; this is a change of pattern, not lost data. The troubleshooting log (M-5) would cover it |
| M-12 | **A sub-processor list** (which outside services see which client data) | Named in CHG-22 as a document that "changes after approval" | Not in the repository. `integration.md` has the facts per provider; a list for clients is missing |
| M-13 | **A current data model / ERD** | `docs/implementation/architecture.md` (a "Data model (proposed)" section) | The only ERD is the Task 4 one (`payments-erd.png`), superseded by CHG-01. The live schema is in `supabase/migrations/` only |
| M-14 | **An API route reference** | `docs/implementation/` or `client-guides/technical/` | Only `ai-invoice-draft/README.md` documents a route. Other routes are spread across milestone reports |
| M-15 | **An operations runbook** (deploy, backup, restore, rotating keys, the kill switch, cleaning up test data) | `docs/implementation/` | Parts exist: `milestone-04b.../deploy-guide.md`, `hosting-cloudflare.md`, `demo-checklist.md`, README "Run the tests", `scripts/backup-db.mjs`, `scripts/cleanup-test-data.mjs`. No single runbook; the M12 deploy lesson is only in a milestone report |
| M-16 | **A privacy and data-handling note for clients** (synthetic data now; what would change for real data) | `docs/client-guides/business/` | Facts exist in the PRD, the security review and `proposals/provider-access.md` (undecided, Q-25) |
| M-17 | **The M13 implementation and validation reports** | `docs/implementation/milestone-13-whatsapp/` | Expected: M13 is in progress. They come from the M13 session under the CLAUDE.md workflow, not from this work |
| M-18 | **A record of which files were submitted for each task, and when** | `docs/submission/` | Needed to know which files are frozen (Q-5, Q-24) |
| M-19 | **An evidence index of screenshots** | `docs/daily-reports/` or `docs/submission/` | No screenshots are kept in the repository for Tasks 5-9 or the milestones. Evidence is quoted test output. The new standard asks for labelled screenshots |

## Documents that exist but are incomplete (to update, not create)

These are listed in full in `documentation-audit.md` as "outdated":
- `README.md`
- `implementation.md`
- `requirements-traceability.md`
- `risk-register.md`
- `architecture.md`
- `integration.md`
- `NOCHASE PRD.pdf`

Each is waiting on a question (Q-8 to Q-14, Q-26).
