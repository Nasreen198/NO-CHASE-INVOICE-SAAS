/**
 * M7-T18 (carries M6-T12): the worked example S1–S4 in a real browser (Microsoft Edge), at 1440 px and 375 px.
 *   S1 sign in, create a business, import invoices and payments
 *   S2 open the client, prepare a reminder, approve it; "Send now" is refused because sending is off (nothing is sent)
 *   S3 record the client's reply (a promise) from the client page
 *   S4 run the daily check, see it on the dashboard, and find the steps in the audit log
 * TEST project only (the helper refuses the demo project); a new synthetic user and business per run.
 */
import { expect, test, type Page } from "@playwright/test";
import { createUser, ownerPool } from "../../api/test/local.ts";

// Dates in the business's time zone (the browser runs in Asia/Kolkata, which onboarding suggests; audit W18).
const TZ = "Asia/Kolkata";
const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + n * 86_400_000));
/** No sideways scrolling on the page just visited (audit W7). */
async function noSideways(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `sideways scroll on ${page.url()}`).toBe(true);
}
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";

async function upload(page: Page, path: string, name: string, csv: string) {
  await page.goto(path);
  await page.setInputFiles("#csv-file", { name, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Commit import" }).click();
}

test("S1–S4: import, remind (approve, sending off), record a reply, daily check, audit", async ({ page }, info) => {
  const tag = info.project.name.replace(/\W/g, "");
  const u = await createUser(`e2e-${tag}`);

  // ---------------- S1: sign in, business, imports
  await page.goto("/");
  await page.locator("#email").fill(u.email);
  await page.locator("#password").fill(u.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator("#bname").fill(`E2E Studio ${tag}`);
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good (Morning|Afternoon|Evening)/);

  const client = `Brightline ${tag}`;
  await upload(page, "/import", "invoices.csv", [HEAD,
    `E2E-1,${client},AP,ap@brightline.example.com,USD,1200.00,,${day(-30)},,,`,
    `E2E-2,${client},AP,ap@brightline.example.com,USD,300.00,,${day(-12)},,,`].join("\n"));
  await expect(page.getByText(/Imported: 2 new invoice\(s\)/)).toBeVisible();
  await upload(page, "/payments", "payments.csv", `invoice_number,amount,currency,paid_on,reference\nE2E-2,100.00,USD,${day(0)},E2E-PAY`);
  await expect(page.getByText(/Recorded 1 payment row/)).toBeVisible();
  await noSideways(page);

  // ---------------- S2: client page → reminder → approve → send refused (sending is off)
  await page.goto("/clients");
  await page.getByRole("link", { name: new RegExp(client) }).click();
  await expect(page.getByRole("heading", { name: client })).toBeVisible();
  await expect(page.getByText("$1,400.00").first()).toBeVisible(); // 1,200 + (300 - 100), one currency
  await noSideways(page);
  await page.getByRole("button", { name: "Prepare a reminder" }).click();
  await expect(page).toHaveURL(/\/approvals\//);
  await expect(page.getByText(/Every amount, date and invoice matches your records/)).toBeVisible();
  await page.getByRole("button", { name: "Approve this text" }).click();
  await expect(page.getByText("Approved. Check it once more, then press Send.")).toBeVisible();
  await page.getByRole("button", { name: "Send now" }).click();
  // refused by a safety check: no reply-to address yet (new business), the test-inbox allowlist or the kill switch; nothing is sent
  await expect(page.getByText(/No reply-to email is set|Sending is switched off|Live sending not enabled/).first()).toBeVisible();
  // ...and the database agrees: no delivery for this reminder, and it was not marked sent (audit W6)
  const reminderId = page.url().split("/approvals/")[1]!.split(/[?#]/)[0]!;
  const db = ownerPool();
  try {
    const { rows } = await db.query("select r.status::text as status, (select count(*)::int from deliveries d where d.reminder_id = r.id) as deliveries from reminders r where r.id = $1", [reminderId]);
    expect(rows[0]).toEqual({ status: expect.stringMatching(/^(approved|queued|blocked)$/), deliveries: 0 });
  } finally {
    await db.end();
  }
  await noSideways(page);

  // ---------------- S3: record the reply (a promise) from the client page
  await page.goto("/clients");
  await page.getByRole("link", { name: new RegExp(client) }).click();
  await page.getByRole("button", { name: "Record a client reply" }).click();
  await page.locator("#rf-cat").selectOption("promise");
  await page.getByLabel("E2E-1").check();
  await page.locator("#rf-pd").fill(day(5));
  await page.locator("#rf-note").fill("Will pay E2E-1 next week");
  await page.getByRole("button", { name: "Save reply" }).click();
  await expect(page.getByText(/Reply saved\..*[Pp]romise recorded/)).toBeVisible();
  await expect(page.getByText("Will pay E2E-1 next week")).toBeVisible();
  await noSideways(page);

  // ---------------- S4: daily check, dashboard, audit log
  await page.goto("/");
  await page.getByRole("button", { name: "Run it now" }).click();
  await expect(page.getByText(/^Done: /)).toBeVisible();
  await noSideways(page);
  await page.goto("/audit");
  for (const what of ["Client reply recorded", "Promise recorded", "Reminder approved", "Daily check ran"]) {
    await expect(page.getByRole("cell", { name: what }).first()).toBeVisible();
  }
  await noSideways(page);
});
