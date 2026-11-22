# NoChase: working rules for coding agents

## Milestone workflow (standing rule, set by Nasreen on 2026-11-23)
1. **Plan:** `docs/prompts/01-nochase-prd-to-implementation-planning-prompt.md`, with the output in `docs/implementation/`.
2. **Build a milestone** on its own branch (`milestone-0N-<name>`) and write `implementation-report.md`.
3. **After every milestone, before any work on the next one,** run the audit in `docs/prompts/02-nochase-milestone-audit-prompt.md`:
   - an independent review
   - fixes for anything that needs no product decision
   - `validation-report.md` with exactly one Green-Gate status
4. **Start the next milestone only after the gate** (🟢, or 🟡 with non-blocking issues). Never after 🔴.

## Safety
- Synthetic data only.
- Tests run against the **test** Supabase project (`apps/api/.env.test`), never the demo project (`ikaavqmrfbjlokujauag`).
- No real sending. The kill switch defaults to off. Only test inboxes and sandbox phones.
- Never commit, log or paste secrets. `.env*` files stay git-ignored; the browser gets only the publishable key.
- Database changes go in **new** migration files. Apply them to the test project first, and to the demo project only after the tests pass.
- Nasreen creates accounts and enters credentials; agents never do. Razeen Shaheed approves product decisions.

## Git
- Commit and push after every finished and verified step.
- Feature work goes on a branch; merge to `main` after the Green Gate.
