# Migration (migration.md)

**Migration status: Not applicable based on the current PRD.**

- **No existing system:** NoChase is a new product, with no existing application, database, user base or infrastructure to move.
- **CSV import is not a migration:** importing invoices and payments from Tally or Zoho is a product feature (FR-02 to FR-04), handled in Milestone 2 with its own validation and tests.
- **Schema changes are not a migration either:** changes during the build use versioned SQL migration files in the repo (`supabase/migrations/`). This is ordinary schema management.
- **When to revisit:** if a later decision introduces an existing data source or system (for example live Tally/Zoho sync, or moving from the demo Supabase project to a paid or regional one), this file will be rewritten with current state, target state, mapping, backups, rollback and validation.
