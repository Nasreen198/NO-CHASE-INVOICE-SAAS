import { describe, expect, it } from "vitest";
import { createPool } from "../src/db.js";

describe("database pool robustness", () => {
  it("handles dropped idle connections instead of crashing the process (ECONNRESET found 2026-11-22)", async () => {
    const pool = createPool("postgresql://user:pw@127.0.0.1:1/none", 1);
    expect(pool.listenerCount("error")).toBeGreaterThan(0);
    // An 'error' event with a listener does not throw; without one, Node would exit.
    expect(() => pool.emit("error", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }))).not.toThrow();
    await pool.end();
  });
});
