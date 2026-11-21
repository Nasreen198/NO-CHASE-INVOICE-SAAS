"""Task-04 checks: design documents + reference tests for money, dates, hashing and idempotency.

Part A checks the four required design files exist and contain what the task asks.
Part B renders the Mermaid files with mermaid-cli (if MMDC is set) to prove they parse.
Part C runs reference tests (not product code) for the money and date rules in
docs/architecture/payments-architecture.md sections 6, 7, 10 and 11.

Run from the project folder:  python scripts/check_task04.py
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reference_rules import parse_amount, parse_currency, position  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
WF = ROOT / "docs/design/payment-wireframes.md"
ARCH = ROOT / "docs/architecture/payments-architecture.md"
ERD = ROOT / "docs/architecture/payments-erd.mmd"
SEQ = ROOT / "docs/architecture/payments-sequence.mmd"
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))


# ---------------- Part A: documents ----------------
for p in (WF, ARCH, ERD, SEQ):
    check(f"file exists: {p.relative_to(ROOT).as_posix()}", p.exists())
wf, arch, erd, seq = (p.read_text(encoding="utf-8") for p in (WF, ARCH, ERD, SEQ))

screens = re.findall(r"^## (W\d+)\. ", wf, re.M)
check(">= 8 wireframes/screens or states", len(screens) >= 8, f"{len(screens)} ({', '.join(screens)})")
for name in ["Onboarding", "Company settings", "Invoice list", "Invoice detail", "CSV import", "Reminder composer",
             "Approval queue", "Promise-to-pay log", "Exceptions and holds"]:
    check(f"wireframe present: {name}", re.search(rf"^## W\d+\. {re.escape(name)}", wf, re.M) is not None)

for table in ["organizations", "memberships", "customers", "invoices", "invoice_lines", "payments",
              "reminder_drafts", "approvals", "followup_tasks", "promises", "audit_logs"]:
    check(f"ERD table: {table}", re.search(rf"^\s+{table} \{{", erd, re.M) is not None)
check("ERD money columns are bigint minor units", "bigint total_minor" in erd and "bigint amount_minor" in erd)
check("ERD has no float/decimal money columns", not re.search(r"\b(float|double|real|decimal)\b", erd, re.I))
check("sequence diagram covers approval, final re-check and idempotency",
      all(k in seq for k in ["approve", "Final re-check", "idempotency_key"]))

for sec in ["Authentication and authorisation", "Tenant isolation", "Money representation", "Date and time handling",
            "Approval checks", "Idempotency and retries", "Model cost controls", "Founder approval request"]:
    check(f"architecture section: {sec}", re.search(rf"^## \d+\. {re.escape(sec)}", arch, re.M) is not None)
check("architecture has state diagrams", arch.count("stateDiagram-v2") >= 3)
check("architecture has sequence diagrams", arch.count("sequenceDiagram") >= 3)
check("RLS policy pattern shown", "enable row level security" in arch and "auth.uid()" in arch)
check("implementation gated on founder approval", "No feature code will be written until this is approved" in arch)

# ---------------- Part B: render Mermaid files ----------------
mmdc = os.environ.get("MMDC")
if mmdc and Path(mmdc).exists():
    for p in (ERD, SEQ):
        out = Path(tempfile.gettempdir()) / (p.stem + "-check.png")
        cmd = [mmdc, "-i", str(p), "-o", str(out), "-b", "white"]
        if os.environ.get("MMDC_PUPPETEER"):
            cmd += ["-p", os.environ["MMDC_PUPPETEER"]]
        r = subprocess.run(cmd, capture_output=True, text=True)
        check(f"mermaid renders: {p.name}", r.returncode == 0 and out.exists(), (r.stderr or "")[-120:])
    blocks = re.findall(r"```mermaid\n(.*?)```", arch, re.S)
    bad = []
    for i, b in enumerate(blocks):
        src = Path(tempfile.gettempdir()) / f"arch-block-{i}.mmd"
        src.write_text(b, encoding="utf-8")
        out = src.with_suffix(".png")
        cmd = [mmdc, "-i", str(src), "-o", str(out), "-b", "white"]
        if os.environ.get("MMDC_PUPPETEER"):
            cmd += ["-p", os.environ["MMDC_PUPPETEER"]]
        if subprocess.run(cmd, capture_output=True, text=True).returncode != 0:
            bad.append(str(i))
    check(f"all {len(blocks)} Mermaid blocks in architecture doc render", not bad, ", ".join(bad))
else:
    print("[SKIP] Mermaid render checks: set MMDC to mermaid-cli path to run them")

# ---------------- Part C: reference tests ----------------
check("M-01 '100000.00' -> 10000000", parse_amount("100000.00") == (10000000, None))
check("M-02 '2500.5' -> 250050", parse_amount("2500.5") == (250050, None))
check("M-03 rejects '1,00,000', '₹500', '-5', '1.234'",
      all(parse_amount(v)[0] is None for v in ["1,00,000", "₹500", "-5", "1.234"]))
check("M-04 0.10 + 0.20 is exactly 30 minor units", parse_amount("0.10")[0] + parse_amount("0.20")[0] == 30)
check("M-05 balance 100000.00 - 40000.00 = 6000000", parse_amount("100000.00")[0] - parse_amount("40000.00")[0] == 6000000)


def totals_by_currency(items):
    out = {}
    for amount_minor, cur in items:
        out[cur] = out.get(cur, 0) + amount_minor
    return out


t = totals_by_currency([(6000000, "INR"), (2500000, "INR"), (120000, "USD")])
check("M-07 totals kept per currency, never combined", t == {"INR": 8500000, "USD": 120000})


def format_inr(minor):
    rupees, paise = divmod(minor, 100)
    s = str(rupees)
    head, tail = s[:-3], s[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return "₹" + ",".join(groups + [tail]) + f".{paise:02d}" if groups else f"₹{tail}.{paise:02d}"


check("M-09 6000000 INR displays as ₹60,000.00", format_inr(6000000) == "₹60,000.00")
check("M-09 10000000 INR displays as ₹1,00,000.00", format_inr(10000000) == "₹1,00,000.00")
check("M-10 currency normalisation and rejection",
      parse_currency(" usd ") == ("USD", None) and parse_currency("JPY") == ("JPY", None)
      and parse_currency("XAU")[0] is None
      and parse_currency("US$")[1] == "Invalid currency code")

try:
    from zoneinfo import ZoneInfo
    IST = ZoneInfo("Asia/Kolkata")
    tz_note = "zoneinfo"
except Exception:                                   # no tz database on this machine
    IST = timezone(timedelta(hours=5, minutes=30))  # Asia/Kolkata has no DST, so a fixed offset is exact
    tz_note = "fixed +05:30 fallback"


def org_today(utc_dt):
    return utc_dt.astimezone(IST).date()


due = date(2026, 11, 20)
check("D-01 not_due / due_today / overdue(1)",
      [position(due, date(2026, 11, d)) for d in (19, 20, 21)] == [("not_due", 0), ("due_today", 0), ("overdue", 1)])
check(f"D-02 UTC 2026-11-20 20:00 is 2026-11-21 in IST ({tz_note})",
      org_today(datetime(2026, 11, 20, 20, 0, tzinfo=timezone.utc)) == date(2026, 11, 21))
check("D-03 UTC 2026-11-20 18:00 is still 2026-11-20 in IST (due today)",
      position(due, org_today(datetime(2026, 11, 20, 18, 0, tzinfo=timezone.utc)))[0] == "due_today")
check("D-04 issue 2026-10-14 + 30 days = 2026-11-13", date(2026, 10, 14) + timedelta(days=30) == date(2026, 11, 13))


def add_business_days(d, n):
    while n:
        d += timedelta(days=1)
        if d.weekday() < 5:
            n -= 1
    return d


check("D-05 claim Tue 2026-11-24 + 5 business days = 2026-12-01", add_business_days(date(2026, 11, 24), 5) == date(2026, 12, 1))


def next_business_day(d):
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


check("D-06 eligible Sun 22 Nov, send scheduled Mon 23 Nov",
      date(2026, 11, 22).weekday() == 6 and next_business_day(date(2026, 11, 22)) == date(2026, 11, 23))
grace_end = date(2026, 11, 25) + timedelta(days=3)
check("D-07 promise 25 Nov held through 28 Nov, broken on 29 Nov",
      date(2026, 11, 28) <= grace_end and date(2026, 11, 29) > grace_end)


def content_hash(subject, body, recipient, facts):
    canon = json.dumps({"subject": subject, "body": body, "recipient_email": recipient, "facts_snapshot": facts},
                       sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()


facts = {"invoices": [{"number": "INV-104", "currency": "INR", "balance_minor": 6000000, "due": "2026-10-31"}]}
facts_reordered = {"invoices": [{"due": "2026-10-31", "balance_minor": 6000000, "currency": "INR", "number": "INV-104"}]}
h1 = content_hash("Payment reminder", "Hi team,\nINV-104 ₹60,000.00 due.", "finance@kite.example.com", facts)
h2 = content_hash("Payment reminder", "Hi team,\nINV-104 ₹60,000.00 due!", "finance@kite.example.com", facts)
h3 = content_hash("Payment reminder", "Hi team,\nINV-104 ₹60,000.00 due.", "finance@kite.example.com", facts_reordered)
h4 = content_hash("Payment reminder", "Hi team,\nINV-104 ₹60,000.00 due.", "ceo@kite.example.com", facts)
check("hash changes when the body is edited (approval invalidated)", h1 != h2)
check("hash ignores key order in facts (stable)", h1 == h3)
check("hash changes when the recipient changes", h1 != h4)
key = lambda draft_id, h: f"{draft_id}:{h}"
check("idempotency key is deterministic for same draft + hash", key("d-1", h1) == key("d-1", h1) and key("d-1", h1) != key("d-1", h2))

passed = sum(results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
