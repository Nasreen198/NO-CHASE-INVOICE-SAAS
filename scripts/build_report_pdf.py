"""Build the combined daily report PDF: cover page + Claude prompt, then
Part 1 (daily report) and each research document as a further Part.

The Markdown files stay the source of truth.

Usage (Task 1):
    python scripts/build_report_pdf.py --day 1 \
        --part "Task 1 Report=docs/daily-reports/task-01.md" \
        --part "Buyer & Workflow Research=docs/research/01-buyer-and-workflow-research.md" \
        --part "Competitor Comparison=docs/research/01-competitor-comparison.md" \
        --part "Re-verification & Extended Competitors=docs/research/02-verification-and-extended-competitors.md" \
        -o docs/daily-reports/task-01-complete-report.pdf
"""
import argparse
import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (PageBreak, Paragraph, SimpleDocTemplate, Spacer,
                                Table, TableStyle)
from reportlab.platypus.flowables import HRFlowable

import md_to_pdf as M

PROJECT = "AI Invoice Follow-Up &amp; Payment Recovery SaaS"
ORG = "Webverse Arena OPC Private Limited · Internship project"

ST = {
    "org": ParagraphStyle("org", fontName=M.BASE, fontSize=9, leading=12, textColor=M.GREY),
    "cover_title": ParagraphStyle("ct", fontName=M.BOLD, fontSize=24, leading=29, textColor=M.NAVY,
                                  spaceBefore=4, spaceAfter=4),
    "cover_sub": ParagraphStyle("cs", fontName=M.BASE, fontSize=13, leading=17, textColor=M.ACCENT,
                                spaceAfter=10),
    "contents_h": ParagraphStyle("ch", fontName=M.BOLD, fontSize=12, leading=15, textColor=M.NAVY,
                                 spaceBefore=10, spaceAfter=2),
    "toc": ParagraphStyle("toc", fontName=M.BASE, fontSize=10, leading=15),
    "eyebrow": ParagraphStyle("eb", fontName=M.BOLD, fontSize=8.5, leading=11, textColor=M.ACCENT),
    "srcfile": ParagraphStyle("sf", fontName=M.BASE, fontSize=8, leading=10, textColor=M.GREY, spaceAfter=6),
    "disc": ParagraphStyle("disc", fontName=M.BASE, fontSize=8.6, leading=12),
}


def boxed(flowable, bg=M.HEAD_BG, bar=M.NAVY):
    t = Table([[flowable]], colWidths=[M.CONTENT_W])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg), ("BOX", (0, 0), (-1, -1), 0.4, M.RULE),
        ("LINEBEFORE", (0, 0), (0, -1), 3, bar),
        ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    return t


def details_table(rows):
    data = [[Paragraph(escape(k), M.S["meta_k"]), Paragraph(M.inline(v), M.S["meta_v"])] for k, v in rows]
    t = Table(data, colWidths=[42 * mm, M.CONTENT_W - 42 * mm])
    t.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.4, M.RULE),
        ("BACKGROUND", (0, 0), (0, -1), M.HEAD_BG),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 7), ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def extract_prompt(md: str):
    m = re.search(r"^## (Today's Claude prompt[^\n]*)\n+```[^\n]*\n(.*?)\n```", md, re.S | re.M)
    return (m.group(1), m.group(2).splitlines()) if m else (None, None)


def meta_value(md, key):
    m = re.search(rf"^- \*\*{re.escape(key)}:\*\*\s*(.+)$", md, re.M)
    return m.group(1).strip() if m else ""


FIXTURE_COLS = [("ID", "invoice_id"), ("Tenant", "tenant_id"), ("Customer", "customer_name"),
                ("Cur", "currency"), ("Due", "due_date"), ("Total", "total_minor"), ("Paid", "paid_minor"),
                ("Lifecycle", "lifecycle_status"), ("Expected status", "expected_display_status"),
                ("Remind?", "expected_chase_allowed"), ("Block reason", "expected_block_reason")]


def csv_to_md(path, label):
    """Show a fixtures CSV as readable tables (key columns + per-row notes)."""
    import csv
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    md = [f"# {label}", "",
          f"- **Source:** {path.as_posix()} ({len(rows)} rows, all synthetic)",
          "- **Amounts:** minor units, the smallest unit of each currency (2 decimals for most, 0 for JPY, 3 for KWD; see the CSV's currency_exponent column); evaluation date 2026-11-20", "",
          "| " + " | ".join(h for h, _ in FIXTURE_COLS) + " |",
          "|" + "---|" * len(FIXTURE_COLS)]
    for r in rows:
        md.append("| " + " | ".join((r[k] or "—").replace("|", "/") for _, k in FIXTURE_COLS) + " |")
    md += ["", "### What each fixture tests", "", "| ID | Scenario note |", "|---|---|"]
    md += [f"| {r['invoice_id']} | {r['scenario_note']} |" for r in rows]
    return "\n".join(md)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--day", type=int, required=True)
    ap.add_argument("--subtitle", default="Research: overdue invoice problems &amp; buyer discovery")
    ap.add_argument("--evidence", default="2026-11-10 to 2026-11-11 (each source is dated in its row)")
    ap.add_argument("--part", action="append", required=True, help='"Label=path/to/file.md" (or a .csv)')
    ap.add_argument("-o", "--output", required=True)
    a = ap.parse_args()

    parts = [(p.split("=", 1)[0], Path(p.split("=", 1)[1])) for p in a.part]
    report_md = parts[0][1].read_text(encoding="utf-8")
    prompt_heading, prompt_lines = extract_prompt(report_md)

    story = [Spacer(1, 6 * mm), Paragraph(ORG, ST["org"]), Paragraph(PROJECT, ST["cover_title"]),
             Paragraph(f"Task {a.day} — {a.subtitle}", ST["cover_sub"])]
    story.append(details_table([
        ("Developer", meta_value(report_md, "Developer")),
        ("Date", meta_value(report_md, "Date")),
        ("Phase", meta_value(report_md, "Phase")),
        ("Reviewer / approver", meta_value(report_md, "Reviewer/approver")),
        ("Evidence accessed", a.evidence),
    ]))

    story.append(Paragraph("Contents", ST["contents_h"]))
    story.append(HRFlowable(width="100%", thickness=0.6, color=M.RULE, spaceAfter=4))
    toc = [f'{i}. <a href="#part{i}" color="#2E6DB4">Part {i} — {escape(label)}</a> '
           f'<font size="8" color="#5B6573">({escape(str(path.as_posix()))})</font>'
           for i, (label, path) in enumerate(parts, 1)]
    for line in toc:
        story.append(Paragraph(line, ST["toc"]))
    story.append(Spacer(1, 8))
    story.append(boxed(Paragraph(
        "<b>Disclosure.</b> The research documents were prepared with AI pair-programmer assistance (Claude). "
        + ("The sections in Part 1 marked as the developer's (my verification, my explanation"
           + (", self-score and time log" if "Self-score" in report_md else "")
           + ") are the developer's own. " if "My explanation" in report_md else "")
        + "Checks done by Claude are labelled as such. "
        "<b>No customer interviews have been conducted.</b> All examples use synthetic data; "
        "no real customer or invoice data was used.", ST["disc"]), bg=colors.HexColor("#F6F7F9"), bar=M.ACCENT))

    if prompt_lines:
        story += [Spacer(1, 4), Paragraph(M.inline(prompt_heading), M.S["h2"]),
                  HRFlowable(width="100%", thickness=0.6, color=M.RULE, spaceAfter=6)]
        story += M.build_code(prompt_lines)

    for i, (label, path) in enumerate(parts, 1):
        if path.suffix == ".csv":
            md = csv_to_md(path, label)
        elif path.suffix == ".mmd":
            md = f"# {label}\n\nSource: `{path.as_posix()}` (Mermaid, rendered below). " \
                 f"For a zoomable full-size image open `{path.with_suffix('.png').as_posix()}`.\n\n```mermaid\n" \
                 + path.read_text(encoding="utf-8") + "\n```\n"
        else:
            md = path.read_text(encoding="utf-8")
        if i == 1:
            md = M.strip_sections(md, ["Today's Claude prompt"])
        story.append(PageBreak())
        story.append(Paragraph(f'<a name="part{i}"/>PART {i} — {escape(label.upper())}', ST["eyebrow"]))
        story.append(Paragraph(f"Source file: {escape(path.as_posix())}", ST["srcfile"]))
        _, flow = M.parse(md)
        story += flow

    footer = f"Task {a.day} — complete report · AI Invoice Follow-Up & Payment Recovery SaaS"

    def on_page(canvas, doc):
        canvas.saveState()
        canvas.setStrokeColor(M.RULE)
        canvas.setLineWidth(0.5)
        canvas.line(M.MARGIN, 12 * mm, M.PAGE_W - M.MARGIN, 12 * mm)
        canvas.setFont(M.BASE, 7.5)
        canvas.setFillColor(M.GREY)
        canvas.drawString(M.MARGIN, 8 * mm, footer)
        canvas.drawRightString(M.PAGE_W - M.MARGIN, 8 * mm, f"Page {doc.page}")
        canvas.restoreState()

    out = Path(a.output)
    doc = SimpleDocTemplate(str(out), pagesize=A4, leftMargin=M.MARGIN, rightMargin=M.MARGIN,
                            topMargin=16 * mm, bottomMargin=18 * mm,
                            title=f"Task {a.day} — complete report", author=meta_value(report_md, "Developer"),
                            subject="Daily report and research")
    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
