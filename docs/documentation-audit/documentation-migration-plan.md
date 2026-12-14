# Documentation migration plan

**Date:** 2026-12-14. **Status:** plan only. **No step has been carried out.** Each step needs Nasreen's approval, and the steps marked **[Razeen]** need his answer first.

## Ground rules for every step
- **Additive first:** new files before any edit, and edits before any move. No deletions are planned.
- **Frozen files are never edited, moved or renamed.** That covers Tasks 1-5 (Markdown and PDF), the Day 1 research (`docs/research/01-*`), the Task 3 and Task 4 records, every milestone `validation-report.md`, `implementation-report.md`, `issues.md` and `test.md` of a gated milestone, and any later task Nasreen confirms as submitted (Q-5).
- **Historical facts stay:** dates, test results, completion claims and reviewer decisions are never changed. An update to a current document adds a dated line, such as "Updated 2026-12-NN: ...". It does not rewrite what was recorded.
- **One step = one commit** on a documentation branch made from `main` (for example `docs/documentation-reorg`), never on a milestone branch. Each step can be undone with `git revert <commit>`.
- **Before and after every step**, run the preservation check:
  ```powershell
  git diff --stat main -- docs/daily-reports/task-01* docs/daily-reports/task-02* docs/daily-reports/task-03* docs/daily-reports/task-04* docs/daily-reports/task-05* docs/research/01-* docs/engineering/day-05-foundation.md
  ```
  It must print nothing. The same check, extended to the full frozen list in `documentation-audit.md` (the "Must remain unchanged" column), is run before step 9 and step 11.
- No code, schema, test or business-logic change is part of this plan. Where a step touches a script, it says so and is flagged.

## Steps

| # | Step | Touches | Risk | Reversible by | Waits on |
|---|---|---|---|---|---|
| 0 | **Approval.** Nasreen reads the five audit files and answers or forwards the questions in the conflict report | Nothing | None | n/a | Nasreen |
| 1 | **Keep the audit.** Commit `docs/documentation-audit/` (five new files) on a docs branch made from `main` | 5 new files | Low | `git revert` | Step 0 |
| 2 | **⚠ Settle the branches. [Razeen] for Q-1.** Decide the D79 number, the M12 numbering, and whether Task 9 and the xero branch are merged (Q-1 to Q-4, Q-26). The merges and any renumbering are done by the sessions that own those branches under the CLAUDE.md Green-Gate workflow, **not** by this plan | `decisions.md`, `changelog.md`, M12/M13 folders, Task 9 files | **High:** two approved decisions share one ID; a wrong merge could overwrite a register row | `git revert` of the merge; the registers are append-only, so nothing is lost | Razeen, Nasreen |
| 3 | **Record the answers.** Add the outcomes of the questions to `decisions.md` as **new rows**, with name and date, including the open items from Q-25. Earlier rows are not rewritten. A replaced decision gets a "replaced by Dnn" note, the way D70 already does | `decisions.md` | Medium: the register is the source of truth | `git revert` | Step 2 |
| 4 | **Add the index and overview.** Create `docs/README.md`, `docs/overview/project-overview.md` and `docs/overview/glossary.md` (M-1, M-2) | New files only | Low | Delete the new files / `git revert` | Step 3 (for the status facts) |
| 5 | **Add the daily-report template.** Create `docs/daily-reports/templates/daily-report-template.md` with the 15 sections (`proposed-folder-structure.md` §A) | New file | Low | `git revert` | Q-6, Q-7 |
| 6 | **Start the troubleshooting log.** Create `docs/troubleshooting/troubleshooting-log.md` from the listed sources only. Each row cites its source; unknown causes say "Not recorded" | New file | Medium: accuracy. Every row is checked against its source before commit; no secrets | `git revert` | Step 2 (so the Task 9 defects are on `main`) |
| 7 | **⚠ Improve the PDF builder.** Add page numbers, a header, repeating table headers and figure captions to `scripts/build_report_pdf.py` | A script (documentation tooling, but code) | **Medium-high:** re-running it over a submitted report would change a submitted PDF. Rule: it builds **only** new reports (Task 10 on) or files with a new name; it never overwrites `task-01..05-complete-report.pdf` or any other submitted PDF. Check with the preservation command | `git revert` | Nasreen's OK for a script change |
| 8 | **⚠ Update the outdated current docs.** `README.md` status, `implementation.md`, `requirements-traceability.md`, `risk-register.md`, `architecture.md`, `integration.md`, each with dated additions only (Q-11 to Q-14, Q-22) | 6 existing current files | **Medium:** these are the docs people read first. Old statements are marked "superseded on <date> by <decision>", not erased | `git revert` per file (one commit each) | Steps 2-3 |
| 9 | **Optional reference copies.** If approved, create cleaned-up copies of chosen submitted reports. Each is a **new file** named `...-reference-copy.md` (and `.pdf`) whose first line is **"Reformatted Reference Copy – Not the Original Submitted Version"**. Originals untouched | New files | Low-medium: risk of confusing a copy with the original, handled by the label and the name. The preservation check must be empty | `git revert` | Nasreen names which reports |
| 10 | **Client guides.** Create `docs/client-guides/business/` and `technical/`, one pair per feature in §D, each citing its sources. WhatsApp only after M13's gate | New files | Low-medium: accuracy. Each claim is checked against the PRD, decisions and milestone reports | `git revert` | Steps 3, 8 |
| 11 | **Final submission package.** Add `docs/submission/final-submission-manifest.md`; add one `.gitignore` line for the ZIP output folder; build the flat ZIP outside git; run the six checks in §C; mark "Ready" only when all pass | New manifest, one `.gitignore` line | Medium: a wrong file or a secret in a ZIP leaves the repository. The secret scan and the check that originals are byte-identical are mandatory | Delete the ZIP; `git revert` the manifest | Q-5, the last task done |
| 12 | **⚠ Optional Option B moves (after the final submission only).** Merge `product/` into `prd/`; move the architecture files; group QA under engineering (`proposed-folder-structure.md` §3), with `git mv` in a single commit | Existing paths | **High:** breaks links inside frozen files that cannot be edited; breaks the `CLAUDE.md` paths if `prompts/` or `implementation/` move (they are excluded) | `git revert` of the one commit | Q-28; after submission |

## What this plan will not do
- Rename `day-05-foundation.md`, `NOCHASE PRD.pdf`, the milestone 7 folder, or anything in a submitted task (Q-17, Q-18).
- Fix links inside historical files (the link findings in `documentation-audit.md` are all left as they are).
- Move `apply-migration-test.mjs` out of `docs/` (code, Q-27).
- Resolve any question in the conflict report without an answer from Nasreen or Razeen.

## Order of approval needed now
1. Q-28 (Option A or B) and step 1.
2. Razeen: Q-1, Q-9, Q-19, Q-20, Q-25.
3. Nasreen: Q-2 to Q-8, Q-10 to Q-18, Q-21 to Q-24, Q-26, Q-27.
