"""Task-02 checks: fixture integrity + a reference chase gate run against the fixtures.

The reference gate below is a small, readable version of the rules in
docs/research/02-invoice-state-machine.md (section 7). It is NOT product code;
it exists so the expected results in fixtures/sample-invoices.csv are checked
by code instead of by eye.

Run from the project folder:  python scripts/check_task02.py
"""
import csv
import re
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "fixtures/sample-invoices.csv"
STATE_DOC = ROOT / "docs/research/02-invoice-state-machine.md"
SAFETY_DOC = ROOT / "docs/research/02-safety-and-acceptance-cases.md"

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reference_rules import AS_OF, GRACE_DAYS, balance, chase_gate, d  # noqa: E402  (shared with check_task03)

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))



rows = list(csv.DictReader(FIXTURES.open(encoding="utf-8")))

# ---- fixture integrity ----
check("20 fixture rows", len(rows) == 20, f"{len(rows)} rows")
check("invoice ids unique", len({r["invoice_id"] for r in rows}) == len(rows))
check("all emails use reserved example domains (synthetic)",
      all(re.search(r"@[\w.-]*example\.", r["contact_email"]) for r in rows if r["contact_email"]))
check("currencies are ISO 4217 codes", all(re.fullmatch(r"[A-Z]{3}", r["currency"]) for r in rows),
      ", ".join(sorted({r["currency"] for r in rows})))
ISO_EXP = {"USD": 2, "GBP": 2, "EUR": 2, "AUD": 2, "INR": 2, "JPY": 0, "KWD": 3}   # ISO 4217 List One
bad_exp = [r["invoice_id"] for r in rows if int(r.get("currency_exponent", -1)) != ISO_EXP.get(r["currency"])]
check("currency_exponent matches ISO 4217 for every row", not bad_exp, ", ".join(bad_exp))
exps = {int(r["currency_exponent"]) for r in rows}
check("fixtures cover 0-, 2- and 3-decimal currencies and INR",
      {0, 2, 3} <= exps and "INR" in {r["currency"] for r in rows})
check("amounts are integer minor units", all(re.fullmatch(r"-?\d+", r[k]) for r in rows
                                            for k in ("total_minor", "paid_minor", "credit_minor", "reversed_minor")))
bad_due = [r["invoice_id"] for r in rows if r["issue_date"] and
           d(r["issue_date"]) + timedelta(days=int(r["terms_days"])) != d(r["due_date"])]
check("due_date = issue_date + terms_days", not bad_due, ", ".join(bad_due))
bad_paid = [r["invoice_id"] for r in rows if r["lifecycle_status"] == "paid" and balance(r) > 0]
check("paid invoices have balance <= 0", not bad_paid, ", ".join(bad_paid))
bad_draft = [r["invoice_id"] for r in rows if r["lifecycle_status"] == "draft" and
             (int(r["paid_minor"]) or r["issue_date"] or r["last_reminder_on"])]
check("drafts have no issue date, payments or reminders", not bad_draft, ", ".join(bad_draft))
needed = {"draft", "open", "paid", "void"}
check("all lifecycle statuses covered", needed <= {r["lifecycle_status"] for r in rows})
labels = " | ".join(r["expected_display_status"] for r in rows)
for word in ["Sent", "Due today", "Overdue", "Partially paid", "Paid", "Disputed", "Void",
             "Promised", "Broken promise", "On hold", "opted out", "says paid"]:
    check(f"display state covered: {word}", word.lower() in labels.lower())
check("two tenants present (isolation test data)", len({r["tenant_id"] for r in rows}) >= 2)

# ---- reference gate vs expected results ----
mism = []
for r in rows:
    ok, reason = chase_gate(r, tenant=r["tenant_id"])
    exp_ok = r["expected_chase_allowed"] == "yes"
    if ok != exp_ok or reason != r["expected_block_reason"]:
        mism.append(f"{r['invoice_id']}: got ({ok}, '{reason}') expected ({exp_ok}, '{r['expected_block_reason']}')")
check("chase gate matches expected result for all 20 fixtures", not mism, "; ".join(mism))

inv020 = next(r for r in rows if r["invoice_id"] == "inv-020")
check("tenant isolation: t-01 cannot chase t-02 invoice", chase_gate(inv020, tenant="t-01") == (False, "Wrong tenant"))
inv007 = next(r for r in rows if r["invoice_id"] == "inv-007")
check("partial payment: reminder amount is balance 300000, not total", balance(inv007) == 300000)
inv015 = next(r for r in rows if r["invoice_id"] == "inv-015")
check("broken promise boundary: still held on promise date + grace",
      chase_gate(inv015, "t-01", today=d(inv015["promise_date"]) + timedelta(days=GRACE_DAYS))[1] == "Promised")
inv003 = next(r for r in rows if r["invoice_id"] == "inv-003")
check("due-date boundary: overdue starts the day after due", chase_gate(inv003, "t-01", today=AS_OF + timedelta(days=1))[0])

# ---- documents ----
if STATE_DOC.exists():
    s = STATE_DOC.read_text(encoding="utf-8")
    for st in ["draft", "open", "paid", "void", "overdue", "partially", "disputed", "promise", "hold", "currency", "credit"]:
        check(f"state doc covers '{st}'", st in s.lower())
else:
    check("state doc exists", False)
if SAFETY_DOC.exists():
    t = SAFETY_DOC.read_text(encoding="utf-8")
    scen = re.findall(r"^### (AC-\d+)", t, re.M)
    check(">= 15 acceptance scenarios", len(scen) >= 15, f"{len(scen)} found")
    for p in ["No threats", "No invented fees", "No reminder on disputed", "approval before send"]:
        check(f"policy present: {p}", p.lower() in t.lower())
    check("unresolved legal questions section present", "Unresolved legal questions" in t)
    check("not-legal-advice disclaimer present", "not legal advice" in t.lower())
    check("limitations section present", "Limitations of this research" in t)
    regions = ["United States", "United Kingdom", "European Union", "Australia", "India"]
    check("region-specific sections (5)", all(f"### {r}" in t for r in regions))
    claims = [l for l in t.splitlines()
              if re.search(r"\b(is|are) (fully )?compliant\b", l, re.I) and not re.search(r"\bnot\b", l, re.I)]
    check("no compliance claim wording (negated disclaimers allowed)", not claims, " | ".join(claims)[:120])
else:
    check("safety doc exists", False)

passed = sum(results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
