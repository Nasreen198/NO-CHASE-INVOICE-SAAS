"""Task-03 checks: PRD structure + executable reference tests for acceptance items marked [ref].

Part A checks the PRD and acceptance documents contain what the brief requires.
Part B runs the [ref] user stories, edge cases and acceptance tests against
scripts/reference_rules.py and fixtures/sample-invoices.csv. This is a reference
model, not the product; product tests will be written from the same IDs.

Run from the project folder:  python scripts/check_task03.py
"""
import csv
import re
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reference_rules import (AS_OF, GRACE_DAYS, balance, chase_gate, d, derive_due,  # noqa: E402
                             parse_amount, parse_currency, payment_currency_ok, position)

ROOT = Path(__file__).resolve().parent.parent
PRD = ROOT / "docs/prd/payments-mvp-prd-v1.md"
ACC = ROOT / "docs/prd/payments-acceptance-criteria.md"
FIX = ROOT / "fixtures/sample-invoices.csv"

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))


# ---------------- Part A: documents ----------------
prd = PRD.read_text(encoding="utf-8")
acc = ACC.read_text(encoding="utf-8")

for sec in ["Users and roles", "Goals and non-goals", "Workflow", "Data models", "Invoice statuses and transitions",
            "CSV import", "Overdue calculation", "Partial payment handling", "Promise-to-pay recording",
            "Reminder draft generation", "Approval gates", "No-send safeguards", "Dispute and opt-out holds",
            "Audit log", "Success criteria", "MVP exclusions", "Founder sign-off questions"]:
    check(f"PRD section: {sec}", re.search(rf"^## \d+\. {re.escape(sec)}", prd, re.M) is not None)
for model in ["Business (tenant)", "Customer and contact", "Invoice", "Payment and credit", "Communication (reminder)", "Audit event"]:
    check(f"PRD model: {model}", f"### 6." in prd and model in prd)
excl = re.findall(r"^\d+\. ", prd.split("## 19. MVP exclusions")[1].split("## 20.")[0], re.M)
check("PRD lists precise MVP exclusions (>= 10)", len(excl) >= 10, f"{len(excl)} items")
qs = re.findall(r"^\| Q\d+ \|", prd, re.M)
check("PRD founder sign-off questions (>= 8)", len(qs) >= 8, f"{len(qs)} questions")
sc = re.findall(r"^\| S\d+ \|", prd, re.M)
check("PRD measurable success criteria (>= 6)", len(sc) >= 6, f"{len(sc)} criteria")
check("PRD says not a debt collector", "not a debt collector" in prd.lower())

stories = re.split(r"^### (US-\d+)", acc, flags=re.M)
ids = stories[1::2]
bodies = stories[2::2]
check("15 user stories", len(ids) == 15, f"{len(ids)} found")
gwt_missing = [i for i, b in zip(ids, bodies) if not all(k in b for k in ("**Given**", "**When**", "**Then**"))]
check("every story has Given / When / Then", not gwt_missing, ", ".join(gwt_missing))
ecs = sorted(set(re.findall(r"^\| (EC-\d+)", acc, re.M)))
check(">= 6 edge cases", len(ecs) >= 6, f"{len(ecs)} found")
for grp, name in [("AT-DD", "due-date boundaries"), ("AT-LP", "late partial payments"), ("AT-DS", "disputes"),
                  ("AT-CU", "invalid currencies"), ("AT-XT", "cross-tenant access")]:
    n = len(set(re.findall(rf"^\| ({grp}-\d+)", acc, re.M)))
    check(f"acceptance tests for {name} (>= 3)", n >= 3, f"{n} tests")
no_expected = [r for r in re.findall(r"^\| ((?:AT|EC)-[A-Z]*-?\d+)[^\n]*\|\s*\|\s*$", acc, re.M)]
check("every test row has an expected result", not no_expected, ", ".join(no_expected))

# ---------------- Part B: reference tests for [ref] items ----------------
rows = {r["invoice_id"]: r for r in csv.DictReader(FIX.open(encoding="utf-8"))}


def inv(**over):
    base = {"tenant_id": "t-01", "lifecycle_status": "open", "total_minor": "100000", "paid_minor": "0",
            "credit_minor": "0", "reversed_minor": "0", "due_date": "2026-11-20", "dispute_status": "none",
            "hold_reason": "", "hold_until": "", "promise_date": "", "claimed_paid_on": "",
            "contact_email": "ap@client.example.com", "contact_opted_out": "false",
            "payments_imported_on": "2026-11-19", "last_reminder_on": ""}
    base.update(over)
    return base


# US-01: ready list for t-01
ready = sorted(k for k, r in rows.items() if r["tenant_id"] == "t-01" and chase_gate(r, "t-01")[0])
check("US-01 ready list = inv-004, inv-007, inv-015, inv-016", ready == ["inv-004", "inv-007", "inv-015", "inv-016"], ", ".join(ready))
# US-02: every fixture matches its expected result
mism = [k for k, r in rows.items()
        if chase_gate(r, r["tenant_id"]) != (r["expected_chase_allowed"] == "yes", r["expected_block_reason"])]
check("US-02 all 20 fixtures match expected results", not mism, ", ".join(mism))
# US-05 / AT-DD-01..03
r3 = rows["inv-003"]
check("US-05 inv-003 due today on 2026-11-20 (not eligible)", chase_gate(r3, "t-01", AS_OF) == (False, "Not due"))
check("US-05 inv-003 overdue on 2026-11-21 (eligible)", chase_gate(r3, "t-01", AS_OF + timedelta(days=1))[0])
due = date(2026, 11, 20)
check("AT-DD-01 day before due: not_due", position(due, date(2026, 11, 19)) == ("not_due", 0))
check("AT-DD-02 on due date: due_today", position(due, date(2026, 11, 20)) == ("due_today", 0))
check("AT-DD-03 day after due: overdue, 1 day late", position(due, date(2026, 11, 21)) == ("overdue", 1))
check("AT-DD-04 issue 2026-10-14 + 30 days = 2026-11-13", derive_due(date(2026, 10, 14), 30) == (date(2026, 11, 13), None))
check("AT-DD-05 due and terms disagree -> error",
      derive_due(date(2026, 10, 14), 30, date(2026, 11, 15)) == (None, "due_date and terms_days disagree"))
# payments_imported_on must be fresh on the evaluation date, otherwise G9 (stale data) blocks first
p = inv(due_date="2026-11-01", promise_date="2026-11-25", payments_imported_on="2026-11-28")
check("AT-DD-07 promise held on 2026-11-28", chase_gate(p, "t-01", date(2026, 11, 28)) == (False, "Promised"))
check("AT-DD-07 promise broken on 2026-11-29", chase_gate(p, "t-01", date(2026, 11, 29))[0])
# US-06 / AT-LP
r7 = rows["inv-007"]
check("US-06 inv-007 reminder amount = balance 300000", balance(r7) == 300000 and balance(r7) != int(r7["total_minor"]))
lp = inv(total_minor="400000", paid_minor="100000", due_date="2026-10-31")
check("AT-LP-01 late partial: still overdue, 20 days late, eligible",
      position(d(lp["due_date"]), AS_OF) == ("overdue", 20) and chase_gate(lp, "t-01")[0] and balance(lp) == 300000)
lp_paid = inv(total_minor="400000", paid_minor="400000", due_date="2026-10-31", lifecycle_status="paid")
check("AT-LP-02 fully paid: not eligible", chase_gate(lp_paid, "t-01") == (False, "Not open (paid)"))
# US-07 promise recorded
r4p = dict(rows["inv-004"], promise_date="2026-11-27", payments_imported_on="2026-11-30")
check("US-07 promise 2026-11-27 holds through 2026-11-30",
      chase_gate(r4p, "t-01", date(2026, 11, 30)) == (False, "Promised") and chase_gate(r4p, "t-01", date(2026, 12, 1))[0])
# US-08 broken promise
check("US-08 inv-015 broken promise is eligible", chase_gate(rows["inv-015"], "t-01")[0])
# US-13 payment after approval
r4paid = dict(rows["inv-004"], paid_minor=rows["inv-004"]["total_minor"], lifecycle_status="paid")
check("US-13 payment before send blocks it", chase_gate(r4paid, "t-01") == (False, "Not open (paid)"))
# US-14 / AT-DS
check("US-14 / AT-DS-01 inv-011 disputed is blocked", chase_gate(rows["inv-011"], "t-01") == (False, "Disputed"))
ds = inv(due_date="2026-11-01", dispute_status="resolved_rejected")
check("AT-DS-04 dispute rejected + fresh data: eligible again", chase_gate(ds, "t-01")[0])
ds_opt = inv(due_date="2026-11-01", dispute_status="resolved_rejected", contact_opted_out="true")
check("AT-DS-06 dispute resolved but opted out: still blocked", chase_gate(ds_opt, "t-01") == (False, "Contact opted out"))
# US-15 opt-out
check("US-15 inv-019 opted out is blocked", chase_gate(rows["inv-019"], "t-01") == (False, "Contact opted out"))
check("US-15 new billing contact makes it eligible",
      chase_gate(dict(rows["inv-019"], contact_opted_out="false", contact_email="ap2@graniteworks.example.com"), "t-01")[0])
# EC-01, EC-02, EC-08
check("EC-01 overpaid inv-010 not eligible", chase_gate(rows["inv-010"], "t-01") == (False, "Not open (paid)") and balance(rows["inv-010"]) < 0)
check("EC-02 reversed inv-009 needs review", chase_gate(rows["inv-009"], "t-01") == (False, "Reopened: needs review"))
check("EC-08 2026-11-21 is a Saturday and 2026-11-23 a Monday",
      date(2026, 11, 21).weekday() == 5 and date(2026, 11, 23).weekday() == 0)
h = inv(due_date="2026-11-01", hold_reason="manual_hold", hold_until="2026-11-21")
check("EC-08 hold until Sat 21st: blocked on 21st, eligible on 22nd",
      chase_gate(h, "t-01", date(2026, 11, 21)) == (False, "On hold") and chase_gate(h, "t-01", date(2026, 11, 22))[0])
# AT-CU
check("AT-CU-01 ' usd ' accepted as USD", parse_currency(" usd ") == ("USD", None))
check("AT-CU-02 'US$' invalid", parse_currency("US$") == (None, "Invalid currency code"))
check("AT-CU-03 'XYZ' invalid", parse_currency("XYZ") == (None, "Invalid currency code"))
check("AT-CU-04 'XAU' (gold) rejected: not a money currency", parse_currency("XAU") == (None, "Not a currency (ISO N.A. unit)"))
check("AT-CU-04 note: 'JPY' accepted under D7/C9 (v1 rejected it)", parse_currency("JPY") == ("JPY", None))
check("JPY amount '1500' -> 1500 (0 decimals); '10.5' rejected",
      parse_amount("1500", "JPY") == (1500, None) and parse_amount("10.5", "JPY")[0] is None)
check("KWD amount '12.345' -> 12345 (3 decimals); '12.3456' rejected",
      parse_amount("12.345", "KWD") == (12345, None) and parse_amount("12.3456", "KWD")[0] is None)
check("AT-CU-05 empty currency required", parse_currency("") == (None, "currency is required"))
check("AT-CU-06 EUR payment on USD invoice rejected",
      payment_currency_ok("USD", "EUR") == "Payment currency must match invoice currency (USD)")
check("US-03 amount '2500.00' -> 250000", parse_amount("2500.00") == (250000, None))
check("US-04 amount '2,500.00' rejected", parse_amount("2,500.00")[0] is None)
# AT-XT
check("AT-XT-01 t-01 cannot reach inv-020 (t-02)", chase_gate(rows["inv-020"], "t-01") == (False, "Wrong tenant"))

passed = sum(results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
