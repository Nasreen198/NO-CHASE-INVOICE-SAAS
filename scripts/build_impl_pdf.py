"""Combine docs/implementation/*.md (planning report, roadmap, registers, milestone folders)
into one PDF with a cover, a clickable Contents page and PDF bookmarks.

The Markdown files stay the source of truth.
Run from the project folder:  python scripts/build_impl_pdf.py
"""
import re
from pathlib import Path

from reportlab.lib.units import mm
from reportlab.platypus import PageBreak, Paragraph, Spacer, Table
from reportlab.platypus.tableofcontents import TableOfContents
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors

import md_to_pdf as M

ROOT = Path(__file__).resolve().parent.parent
D = ROOT / "docs/implementation"
OUT = D / "nochase-implementation-plan.pdf"

ORDER = ["00-planning-report.md", "implementation.md", "decisions.md", "changelog.md", "assets.md",
         "architecture.md", "integration.md", "requirements-traceability.md", "testing-strategy.md",
         "risk-register.md", "migration.md"]


def slim_test_table(md):
    """Actual / Evidence / Notes are empty before implementation; drop them so the table fits A4."""
    out, keep = [], None
    for line in md.splitlines():
        if line.startswith("| Test ID"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            keep = [i for i, c in enumerate(cells) if c not in ("Actual", "Evidence", "Notes")]
        if keep and line.startswith("|"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            line = "| " + " | ".join(cells[i] for i in keep) + " |"
        out.append(line)
    return "\n".join(out) + "\n\n*Columns Actual, Evidence and Notes are in the Markdown file and are filled in during verification.*\n"


def parts():
    for name in ORDER:
        yield name, (D / name).read_text(encoding="utf-8")
    for folder in sorted(p for p in D.iterdir() if p.is_dir() and p.name.startswith("milestone-")):
        for fname in ("milestone.md", "test.md", "issues.md"):
            f = folder / fname
            if f.exists():
                md = f.read_text(encoding="utf-8")
                yield f"{folder.name}/{fname}", slim_test_table(md) if fname == "test.md" else md


def cover():
    st = {k: ParagraphStyle(k, **v) for k, v in {
        "org": dict(fontName=M.BASE, fontSize=9, leading=12, textColor=M.GREY),
        "t": dict(fontName=M.BOLD, fontSize=26, leading=31, textColor=M.NAVY, spaceBefore=30),
        "s": dict(fontName=M.BASE, fontSize=13, leading=18, textColor=M.ACCENT, spaceBefore=6, spaceAfter=14),
    }.items()}
    rows = [("Product", "NoChase · Zero Chasing. Faster Payments"),
            ("Document", "PRD analysis and implementation plan (Prompt 1 output)"),
            ("Date", "2026-11-22"),
            ("Developer", "Nasreen Banu A"),
            ("Prepared with", "Claude (AI pair). Provider facts checked on official pages on 2026-11-22"),
            ("Reviewer / approver", "Razeen Shaheed"),
            ("Status", "Planning only. No code written. Milestone 1 BLOCKED until the UI gate and decisions E1–E3, E7–E9 are answered")]
    t = Table([[Paragraph(k, M.S["meta_k"]), Paragraph(M.inline(v), M.S["meta_v"])] for k, v in rows],
              colWidths=[42 * mm, M.CONTENT_W - 42 * mm])
    t.setStyle([("BACKGROUND", (0, 0), (0, -1), M.HEAD_BG), ("GRID", (0, 0), (-1, -1), 0.4, M.RULE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])
    return [Spacer(1, 20 * mm), Paragraph("Webverse Arena OPC Private Limited · Supervised internship project", st["org"]),
            Paragraph("NoChase Implementation Plan", st["t"]),
            Paragraph("PRD analysis, decisions, milestones, tests and Green Gates", st["s"]), t]


def main():
    toc = TableOfContents(dotsMinLevel=0)
    toc.levelStyles = [
        ParagraphStyle("c0", fontName=M.BOLD, fontSize=10, leading=13, textColor=M.NAVY, spaceBefore=6),
        ParagraphStyle("c1", fontName=M.BASE, fontSize=8.6, leading=11, leftIndent=14,
                       textColor=colors.HexColor("#3A4350")),
    ]
    contents_style = ParagraphStyle("contents_title", parent=M.S["title"])   # not listed in its own TOC
    story = cover() + [PageBreak(), Paragraph("Contents", contents_style),
                       Table([[""]], colWidths=[M.CONTENT_W], rowHeights=[2],
                             style=[("BACKGROUND", (0, 0), (-1, -1), M.ACCENT)]),
                       Spacer(1, 8), toc]
    for name, md in parts():
        story.append(PageBreak())
        story.append(Paragraph(f"Source file: docs/implementation/{name}",
                               ParagraphStyle("src", fontName=M.BASE, fontSize=7.5, textColor=M.GREY, spaceAfter=4)))
        story += M.parse(md, meta=name == "00-planning-report.md")[1]

    def on_page(canvas, doc):
        canvas.saveState()
        canvas.setStrokeColor(M.RULE); canvas.setLineWidth(0.5)
        canvas.line(M.MARGIN, 12 * mm, M.PAGE_W - M.MARGIN, 12 * mm)
        canvas.setFont(M.BASE, 7.5); canvas.setFillColor(M.GREY)
        canvas.drawString(M.MARGIN, 8 * mm, "NoChase Implementation Plan · planning only, no code")
        canvas.drawRightString(M.PAGE_W - M.MARGIN, 8 * mm, f"Page {doc.page}")
        canvas.restoreState()

    from reportlab.lib.pagesizes import A4
    doc = M.TocDoc(str(OUT), pagesize=A4, leftMargin=M.MARGIN, rightMargin=M.MARGIN, topMargin=16 * mm,
                   bottomMargin=18 * mm, title="NoChase Implementation Plan", author="Nasreen Banu A",
                   subject="PRD analysis and implementation plan")
    doc.toc_levels = {"title": 0, "h2": 1}
    doc.multiBuild(story, onFirstPage=on_page, onLaterPages=on_page)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
