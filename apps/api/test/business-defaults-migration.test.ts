import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218000700_new_business_sending_defaults.sql", import.meta.url), "utf8");
const businessRoute = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");

describe("new business sending defaults migration", () => {
  it("sets both requested defaults for future business inserts", () => {
    expect(migration).toMatch(/alter\s+table\s+public\.businesses\s+alter\s+column\s+sending_enabled\s+set\s+default\s+true\s*;/i);
    expect(migration).toMatch(/alter\s+table\s+public\.businesses\s+alter\s+column\s+whatsapp_auto_replies\s+set\s+default\s+true\s*;/i);
    // POST /businesses omits these columns, so PostgreSQL supplies the migration defaults.
    expect(businessRoute).toMatch(/insert\s+into\s+public\.businesses\s*\(id,\s*name,\s*time_zone,\s*home_currency,\s*reply_to_email,\s*phone_e164\)/i);
  });

  it("does not rewrite any existing business settings", () => {
    // Changing a column default leaves stored values untouched. Keep this migration free of row-changing SQL.
    expect(migration).not.toMatch(/\b(?:update|insert\s+into|delete\s+from|truncate)\s+public\.businesses\b/i);
  });
});
