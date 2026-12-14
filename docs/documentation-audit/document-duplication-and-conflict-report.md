# Document duplication and conflict report

**Date:** 2026-12-14. **Prepared by:** Claude (documentation-audit session) for Nasreen Banu A and Razeen Shaheed.
**Rule followed:** no conflict below has been resolved, and no file was changed to settle one. Each item is a question with the facts found and who should answer. "Q-n" numbers are used in the other four audit files.

## Duplicates

**No true duplicates were found.** Every pair that looks like one has a different role:

| Looks like a duplicate | What it actually is |
|---|---|
| `docs/prd/complete/00-07*.md` and `docs/prd/nochase-complete-prd-v1.md` | The parts are the **source**, with `{{include}}` markers. The single file is the **built output** of `scripts/build_complete_prd.py`, with the includes expanded (about 2,900 lines differ for that reason). |
| Each `.pdf` next to a `.md` (PRDs, product brief, CR-09, the plan, daily reports) | A PDF export of the Markdown. One pair is out of step: see Q-8. |
| `.png` next to `.html` or `.mmd` (design, logo, diagrams) | A render of the source file. |
| `docs/architecture/payments-architecture.md` and `docs/implementation/architecture.md` | The Task 4 record and the current architecture. CHG-04 makes the second one current and keeps the first unchanged. |
| `docs/design/09-product-flowchart.md` and `09b-flowchart-corrected.md` | A draft and its correction, which is not the same content. Which one is current is still a question (Q-15). |
| Two `implementation-report.md` / `validation-report.md` in `ui-redesign/` and `ui-v7-redesign/` | Two different redesigns: v7 (2026-11-24) and D77 (2026-12-04). |

## Questions

### A. Conflicting decisions and milestone numbers (highest priority)

**Q-1. D79 means two different decisions on two branches.** *For Razeen and Nasreen.*
- On `main` and `milestone-13-whatsapp`, D79 is "**WhatsApp through Meta's Cloud API directly**" (draft for Razeen; CHG-22 says Nasreen approved it on 2026-12-09, "Razeen's OK to be relayed").
- On `milestone-12-xero-two-way` (not merged), D79 is "**push approved items to Xero**", replacing D69 #1 (read only), "approved by Razeen, as relayed by Nasreen in chat on 2026-12-10". `d79-decision-review.md` records the same.
- Both are real approvals, and they cannot keep the same number. **Which decision keeps D79, and what number does the other one get?** Renumbering one will touch `decisions.md`, `changelog.md`, `implementation.md`, the M12/M13 folders and the D79 review file on that branch.

**Q-2. There are two "Milestone 12"s.** *For Nasreen.*
- `main`: `milestone-12-gap-fixes/` (Phase A, A1-A9), gate 🟡 on 2026-12-10, deployed (test v36, demo v25, commit `3995feb`).
- `milestone-12-xero-two-way` branch: `milestone-12-xero-two-way-sync/` (Xero push), gate 🟡 on 2026-12-10, with live evidence added up to 2026-12-14. Not merged.
- CHG-22 and the M13 plan say WhatsApp is built "after the M12 gate". **Which M12 is meant? Should the Xero milestone be renumbered (for example M12b or M14) before it is merged?**

**Q-3. The registers differ between branches.** *For Nasreen.* Beyond Q-1, the xero branch's `decisions.md` has no D80 (Promises menu) and marks D69 #1 as replaced; its `changelog.md` has no CHG-22 and says "D1-D78"; `main` says "D1-D79". **When the branches are merged, which entries win, and should D69 be marked "replaced"?**

**Q-19. D50 (Kapso) and CHG-22 (Meta Cloud API) both describe the WhatsApp route.** *For Razeen.* `implementation.md` still lists "D50: Kapso as the free WhatsApp route, approved by Nasreen" as **waiting on Razeen**, while CHG-22/D79 (main) and M13 move to Meta's Cloud API. **Is D50 withdrawn or replaced? Is Razeen's OK on CHG-22 / D79 (WhatsApp) recorded anywhere?**

**Q-20. Are the "Waiting on Razeen" items still open?** *For Razeen.* D62 (M8 screen changes), D71 (M11 details #1-#6, #8) and D48 (invite-and-accept), D59 (Settings layout) are listed as open in `implementation.md` (2026-12-04). **Has any of them been answered since?**

**Q-23. Is D43 closed?** *For Nasreen.* D43 chose an "Open in Gmail" link; M10 built client email inside NoChase through Composio instead, and `implementation.md` says D43 was "replaced in practice by M10". The register does not mark D43 as replaced. **Should it be marked so?**

**Q-25. Open product questions raised inside reports, not in the register.** *For Razeen.*
- `ui-redesign/new-invoice-report.md`: the contact number stays **required** for a new client (D72); making it optional needs a decision.
- `docs/qa/task-09-defect-log.md` (Task 9 branch): **D9-02**, a blocked word in a client's own name blocks every reminder. It is open, with options for Razeen.
- `proposals/provider-access.md`: the provider-access proposal has no decision.
**Should these be added to `decisions.md` as open items, so that one register holds every open question?**

### B. Which version is authoritative

**Q-4. Task 9 lives only on an unmerged branch.** *For Nasreen.* `task-09-qa-security` (worktree `.claude/worktrees/task-09-qa`, commit `ed290a9`, 2026-12-10) adds `docs/daily-reports/task-09*`, three files in a new `docs/qa/` folder, a test file and a one-line web fix. It branched from `main` on 2026-12-09, before `3995feb`. **Is that branch the authoritative Task 9? Should it be merged to `main` before any reorganisation? Was Task 9 submitted?**

**Q-5. Which Task 5-8 files are the submitted versions, and were Tasks 6-9 submitted?** *For Nasreen.* The PDFs say 2026-12-08; the Markdown and PDFs were committed together on 2026-12-10 in `19d8f55`, inside the M12 commit, and are on `main` (not uncommitted, as the brief said). The brief says Tasks 1-5 were submitted. **Are the committed `task-05*` files exactly what was submitted? Are Tasks 6, 7, 8 and 9 submitted (and so frozen) too?**

**Q-8. The PRD PDF is older than the PRD Markdown.** *For Nasreen and Razeen.* `docs/prd/NOCHASE PRD.pdf` (45 pages, committed 2026-11-23) is PRD v2.3 and says "WhatsApp: ON HOLD (Razeen, 2026-11-23)". `nochase-prd-v2.md` changed again on 2026-11-27 (WhatsApp back in scope, the hold re-attributed to Nasreen). **Which one is the PRD of record: the PDF Razeen approved on 2026-11-23, or the Markdown? Should a new PDF be made from the Markdown, as a new file next to the old one?**

**Q-9. PRD v2 no longer matches later decisions.** *For Razeen.* Its header and body still say:
- the stack is Render plus pg-boss (replaced by D41 and D42);
- "NoChase is not an ... invoice creator" (CHG-21 / D54 #1 added invoice creation);
- "WhatsApp back in scope, built in Milestone 7" (CHG-19 put it on hold; CHG-22 and M13 moved it to Meta).
**Should the PRD be frozen at v2.3 as the approved baseline, with `decisions.md` and `changelog.md` as the record of later change? Or should it be updated to a v2.4 that Razeen approves?**

**Q-10. How do the complete PRD v1 and PRD v2 relate?** *For Nasreen.* `nochase-complete-prd-v1.md` / `.pdf` (136 pages) say "Draft: awaiting mentor review and founder approval". PRD v2.3 says it "supersedes payments-mvp-prd-v1.md" but does not mention the complete PRD v1. `requirements-traceability.md` follows "PRD v2.1 §6". **Is the complete PRD v1 superseded by PRD v2 (historical), or is it a separate submitted deliverable?**

**Q-26. Milestone 11's live Xero test and the risk register differ by branch.** *For Nasreen.* On the xero branch, `milestone-11-accounting-sync/test.md` records M11-T11 as **PASS** (daily sync 11-14 Dec on the Demo Company); on `main` it is still NOT RUN. The xero branch also adds rows to `risk-register.md`, which on `main` has not changed since 2026-11-23. **Will the xero branch's M11 record be merged as the authoritative one?**

### C. Statements that disagree with the record

**Q-11. Who put WhatsApp on hold on 2026-11-23?** *For Nasreen.* `changelog.md` CHG-11 says Nasreen ("first recorded as Razeen's; corrected 2026-11-27"). `integration.md` still says "On hold (Razeen, 2026-11-23)", and so does the PRD PDF. **Is the 2026-11-27 correction (Nasreen) right? If so, may `integration.md` say so, with a note that the correction was made on 2026-11-27?** (The PDF would stay as it is: Q-8.)

**Q-12. Zoho Books.** *For Nasreen.* D78 (2026-12-04) dropped Zoho Books, and the M12 gap fix A9 makes it impossible to choose. `README.md`, `implementation.md` and `requirements-traceability.md` still call it "in progress" or "being built". **May these status lines be updated to follow D78?**

**Q-13. The status lines stop at 2026-12-04.** *For Nasreen.* `README.md`, `implementation.md` and `requirements-traceability.md` do not mention M12 (gated 🟡 and deployed), M13 (in progress), Tasks 5-9, the UI redesigns after 2026-12-04 or the Task 9 test totals. **May they be brought up to date? Should that wait until Q-1/Q-2 settle the milestone numbers?**

**Q-14. Which WhatsApp provider do the architecture docs describe?** *For Nasreen.* `architecture.md` lists "Meta WhatsApp Cloud API, free test number (D50, to confirm)" under "back in M7, CHG-18", but its diagram still shows Twilio. `integration.md` has only a Twilio section, marked on hold. M13 uses Meta's Cloud API. **Should both files describe Meta's Cloud API (M13) as current, with Twilio and Kapso kept as history?**

**Q-16. The Task 9 security review names the wrong host.** *For Nasreen.* `docs/qa/task-09-security-and-safety.md` §6 says provider logs of "Supabase, Vercel/Render" were not inspected. The web app is on Cloudflare Pages (D41); Render was retired (CHG-16); Vercel was never used. **If Task 9 is not yet submitted, may this line say "Supabase, Cloudflare Pages"? If it is submitted, it stays and the correction goes in the troubleshooting log.**

### D. Naming and history

**Q-6. Self-score and time log.** *For Nasreen.* Tasks 1-4 have a "Self-score and time log" section. For Tasks 5-9 Nasreen said "LEAVE THE SELF SCORE PART", so they have none. The new daily-report standard asks for a self-assessment with justification and the actual time spent. **Does the new standard start with Task 10, leaving Tasks 5-9 as they are? Or should unsubmitted reports (6-9, see Q-5) get the two sections, written by Nasreen?**

**Q-7. The new 15-section standard versus the current 12 sections.** *For Nasreen.* Today's reports have "§9 My verification" (left blank for Nasreen) and "§11 My explanation of a key decision" (Nasreen's own words). Neither is one of the 15 required sections. **Should they stay as part of "Testing and verification" and "Self-assessment"? Or should they be added as extra sections 16 and 17? (`proposed-folder-structure.md` §A suggests the first.)**

**Q-15. Which flowchart is current?** *For Nasreen.* `09-product-flowchart.md` is the 2026-11-18 draft; `09b-flowchart-corrected.md` reviews and corrects it; `core-flow-optimised.png/.mmd` and `flowchart-corrected.png/.mmd` have no text saying which they belong to. **Is 09b the approved flowchart, and what is `core-flow-optimised`?**

**Q-17. "day-05" versus "task-0N".** *For Nasreen.* `docs/engineering/day-05-foundation.md` and the heading "Day 05 — Report" / "Day 6 plan" inside `task-05.md` use "day"; every later file uses "task". Task 5 is submitted. **Confirm these stay exactly as they are. The plan does not rename them.**

**Q-18. Milestone 7's folder name.** *For Nasreen.* The folder is `milestone-07-p1-hardening-demo`, the branch was `milestone-07-ai-whatsapp-clients`, and the plan's title is "AI, WhatsApp, Clients page, hardening and demo". **Leave the folder name as it is? (Recommended: yes; links use it.)**

**Q-24. Were Day 1 and Task 4 files edited after submission?** *For Nasreen.* `research/02-verification-and-extended-competitors.md` says two Task 1 statements "are corrected in the 01 docs". `design/payment-wireframes.md` says "Updated 2026-11-22", after its Task 4 date of 2026-11-19. The repository's first commit is 2026-11-22, so git holds no earlier version. **Is there an untouched copy of the Day 1 research and the Task 4 wireframes as submitted (for example the submitted PDFs `task-01-complete-report.pdf`, `task-04-complete-report.pdf`)? Which one counts as "the original"?** Nothing will be changed either way.

**Q-21. The M12 source document is not in the repository.** *For Nasreen.* M12's plan and reports cite the "NoChase gap report: Phase 1 audit" doc for items A1-A9; no such file exists in the repository. **Where is it? Should a copy be added (as a new file) so the M12 record is complete?**

**Q-22. Which test totals should the roadmap show?** *For Nasreen.* `implementation.md` gives "API 517/517 (M11 audit), web 37/37, Python 253/253". Later runs exist (M12 full regression, Task 9 48/48). **Should the roadmap show the latest gated run only, with a date?**

**Q-27. A script lives in `docs/`.** *For Nasreen.* `docs/implementation/security-review-2026-12/apply-migration-test.mjs` is a helper that applies one migration to the test project. Moving it to `scripts/` is a code change, outside this documentation work. **Leave it where it is?**

### E. Folder plan

**Q-28. How much should move?** *For Nasreen.* `proposed-folder-structure.md` recommends **Option A**: keep every existing path, and add an index and four new folders (overview, troubleshooting, client guides, submission). Option B moves files into a cleaner tree, but it breaks links inside submitted and historical files that must not be edited. **Approve Option A, Option B, or a mix?**
