"""Structural review checks for docs/prd/nochase-prd-v2.md (Stage 4 review aid).

Checks completeness against the founder's PRD framework. It cannot judge whether
the content is right; that needs a human review.
Run from the project folder:  python scripts/check_nochase_prd.py
"""
import re
import sys
from pathlib import Path

PRD = Path(__file__).resolve().parent.parent / "docs/prd/nochase-prd-v2.md"
t = PRD.read_text(encoding="utf-8")
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))


sections = ["Executive Summary", "Context and Background", "Goals and Non-Goals", "User Personas and Scenarios",
            "Core Product Workflow", "Functional Requirements", "Non-Functional Requirements",
            "User Experience and Design", "Technical Architecture", "Data Model", "Integrations",
            "Analytics and Measurement", "Launch Strategy", "Risks and Mitigations", "Seven-Day Development Plan",
            "Open Questions and Decisions", "Appendix"]
for i, s in enumerate(sections, 1):
    check(f"section {i}: {s}", re.search(rf"^## {i}\. {re.escape(s)}", t, re.M) is not None)

# functional requirements
frs = re.findall(r"^### (FR-\d+): .*\((P[0-2])[^)]*\)", t, re.M)
check("functional requirements present (>= 20)", len(frs) >= 20, f"{len(frs)} FRs")
pri = {p for _, p in frs}
check("priorities are mixed (not all P0)", {"P0", "P1", "P2"} <= pri, ", ".join(sorted(pri)))
blocks = re.split(r"^### (FR-\d+): ", t, flags=re.M)
fields = ["Description", "Business purpose", "User value", "System behaviour", "Acceptance criteria",
          "Dependencies", "Edge cases"]
missing = []
for fid, body in zip(blocks[1::2], blocks[2::2]):
    body = body.split("\n## ")[0]
    head = body.splitlines()[0]
    if "(P0" in head:
        lacks = [f for f in fields if f"**{f}:**" not in body]
        if lacks:
            missing.append(f"{fid} lacks {', '.join(lacks)}")
check("every P0 requirement has all fields", not missing, "; ".join(missing))

# ten features mapped to workflow + requirements
for n in range(1, 11):
    check(f"feature F{n} mapped in feature table", re.search(rf"^\| F{n} .*\| FR-\d+", t, re.M) is not None)
check("dropped Key-Client Switch not reintroduced as a requirement",
      not re.search(r"^### FR-\d+: .*key-client", t, re.I | re.M))
check("business offerings kept separate", "Wrong-Reminder Protection Policy" in t and "Follow-Up Health Check" in t)

# diagrams, AI boundary, decisions
check("workflow flowchart (mermaid) with START/END", "```mermaid" in t and "START" in t and "END" in t)
check("architecture diagram present", t.count("```mermaid") >= 2)
check("AI boundary stated (never confirms payments / settles)",
      "confirms payments" in t and "marks invoices settled" in t)
check("confirmed stack recorded (Resend, Twilio, pg-boss, direct Supabase reads)",
      all(k in t for k in ["Resend", "Twilio", "pg-boss", "read directly from Supabase"]))
check("stack decisions still await founder sign-off", "founder sign-off pending" in t)
check("old stack not current (no Apps Script FR / Render Cron scheduler)",
      not re.search(r"^### FR-\d+: .*Apps Script", t, re.M) and "Render Cron Job (proposed)" not in t)
check("WhatsApp only with recorded opt-in", "recorded opt-in" in t)
for grp in ["Confirmed decisions", "Proposed decisions", "Assumptions", "Open questions"]:
    check(f"decision register: {grp}", grp in t)
days = re.findall(r"^\| [1-7] \| ", t.split("## 15.")[1].split("## 16.")[0], re.M)
check("seven build days planned", len(days) == 7, f"{len(days)} days")
check("no compliance certification claimed", "No compliance certification or guarantee is claimed" in t)
check("causality caveat on payment outcomes", "cannot prove" in t)

passed = sum(results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
