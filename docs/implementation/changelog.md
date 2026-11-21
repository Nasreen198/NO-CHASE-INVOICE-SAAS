# Change Log (changelog.md)

Changes to the specification found during planning. **None is applied yet.** Each needs approval before implementation. Numbering continues the change-request series (CR-1 to CR-5 in doc 09) as CHG-xx for implementation-level changes.

| ID | Original requirement | Proposed change | Reason | Impact | Affected milestones | Risk if not changed | Recommendation | Approval |
|---|---|---|---|---|---|---|---|---|
| CHG-01 | ERD (Task 4) table names and structure | Use PRD §10 names; keep draft↔invoice join table; add followup_tasks; drop invoice_lines; contacts as a table | ERD and PRD disagree (audit H5) | One schema; migrations and tests written once | M1–M6 | Double work, wrong tables | Approve | **Approved** by the developer, 2026-11-22 (D13) |
| CHG-02 | PRD §9.7: "inbound replies arrive by webhook" with Reply-To = business | Remove email inbound from the MVP; keep manual/paste a reply; keep Twilio WhatsApp webhooks | The two statements contradict; Resend inbound needs a NoChase address (audit H3) | FR-17 unchanged (P0 manual); §9.7 and §11 text change | M6 | A promised feature cannot work | Approve | Pending (D12) |
| CHG-03 | FR-16 / FR-27: WhatsApp uses approved utility templates | Demo sends free-form messages inside the 24 h window, labelled demo-only; templates only with a registered sender later | Twilio sandbox forbids custom templates (audit H2) | WhatsApp demo possible at $0; production path unchanged | M7 | WhatsApp demo fails | Approve | Pending (D11) |
| CHG-04 | Task 4 architecture: Apps Script, Render Cron, A7–A10 | Mark superseded; `architecture.md` becomes current | Stack replaced 2026-11-21 (audit H4) | Documentation only | M1 | Building the wrong stack | Approve | **Approved** by the developer, 2026-11-22 (E8). Task 4 files themselves are kept unchanged as the Task 4 record |
| CHG-05 | FR-21: computed fields from views/functions | Views must be `security_invoker = true`; tests through every view | Views bypass RLS by default (audit C1) | Schema rule; extra tests | M1, M3, M6 | Cross-tenant leak | Implement (enforces an approved rule) | Not required; recorded for visibility |
| CHG-06 | PRD: "test inboxes" | Test inbox = Resend account's own email + simulation addresses | Resend sandbox restriction (audit H1) | FR-16 tests adjusted | M5 | 403 errors | Approve | Pending (D10) |
