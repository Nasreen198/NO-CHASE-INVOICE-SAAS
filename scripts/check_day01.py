"""Task-01 acceptance check: structural checks on the research docs.

Checks structure only (counts, sections, links). It cannot judge whether
the research is correct -- that still needs a human read.
Run from the project folder:  python scripts/check_day01.py
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESEARCH = ROOT / "docs/research/01-buyer-and-workflow-research.md"
COMPARE = ROOT / "docs/research/01-competitor-comparison.md"
REPORT = ROOT / "docs/daily-reports/task-01.md"

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))


for p in (RESEARCH, COMPARE, REPORT):
    check(f"file exists: {p.relative_to(ROOT)}", p.exists())
if not all(results):
    sys.exit(1)

r = RESEARCH.read_text(encoding="utf-8")
c = COMPARE.read_text(encoding="utf-8")
d = REPORT.read_text(encoding="utf-8")

# 1. Four cited competitors, each with at least one vendor URL
vendors = {"Chaser": "chaserhq.com", "Paidnice": "paidnice.com",
           "Upflow": "upflow.io", "Kolleno": "kolleno.com"}
for name, domain in vendors.items():
    n = len(re.findall(re.escape(domain), c))
    check(f"competitor {name} cited", n >= 1, f"{n} URL mentions")
check("comparison states access date", "2026-11-10" in c)

# 2. Buyer segmentation
check("buyer segment section present", "## 1. Buyer segment" in r)

# 3. >= 5 pain hypotheses (rows like '| H1 |')
hyps = sorted(set(re.findall(r"^\| (H\d) \|", r, re.M)))
check(">= 5 pain hypotheses", len(hyps) >= 5, ", ".join(hyps))

# 4. >= 3 workflows (headings like '### W1')
wfs = re.findall(r"^### (W\d)", r, re.M)
check(">= 3 workflows", len(wfs) >= 3, ", ".join(wfs))

# 5. Risks separated from facts
for sec in ("### 7a. Evidence-backed facts", "### 7b. Hypotheses", "### 7c. Risks"):
    check(f"section present: {sec}", sec in r)

# 6. Metrics + interview questions
check("pilot metrics section", "## 5. Rough metrics" in r)
qs = re.findall(r"^\d+\. ", r.split("## 6.")[1].split("## 7.")[0], re.M) if "## 6." in r else []
check("interview questions >= 10", len(qs) >= 10, f"{len(qs)} questions")

# 7. Guardrails: no claims of interviews having happened
banned = [r"we interviewed", r"interviewees? (said|told|reported)", r"in our interviews"]
hits = [b for b in banned if re.search(b, r + c, re.I)]
check("no fabricated-interview phrasing", not hits, ", ".join(hits))
check("legal-inference disclaimer present", "No legal rules are inferred" in r and "No legal rules are inferred" in c)

# 8. Report contains task-note prompt
check("report includes task-note prompt", "TODAY'S MISSION" in d and "Daily Evidence & Review Pack" in d)

passed = sum(results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
