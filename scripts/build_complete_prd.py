"""Assemble and render the NoChase Complete PRD.

1. Concatenates docs/prd/complete/*.md (sorted) into one Markdown file,
   resolving include lines of the form
       {{include path="docs/x.md" from="## 5. Holds" to="## 6." shift="1" drop="first-line"}}
       {{csv path="fixtures/sample-invoices.csv"}}
       {{image path="docs/prd/nochase-core-workflow.png" height="230"}}
   `from` is the first heading line copied, `to` the heading line where copying stops
   (exclusive, optional). `shift` adds that many '#' to every heading copied.
2. Renders a PDF in the style of the reference PRD: cover page, two-column contents,
   every chapter ("# N. Title") on a new page, footer "<title> Page X of Y".

Usage:  python scripts/build_complete_prd.py
"""
import re
import sys
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (BaseDocTemplate, Frame, FrameBreak, Image, NextPageTemplate, PageBreak,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)
from reportlab.platypus.flowables import PageBreakIfNotEmpty
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent))
import md_to_pdf as M  # noqa: E402
import build_report_pdf as B  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs/prd/complete"
OUT_MD = ROOT / "docs/prd/nochase-complete-prd-v1.md"
OUT_PDF = ROOT / "docs/prd/nochase-complete-prd-v1.pdf"
FOOTER = "NoChase: Complete PRD v1.2"

INC = re.compile(r'^\{\{(include|csv|image)\s+(.*?)\}\}\s*$')
ATTR = re.compile(r'(\w+)="([^"]*)"')


def resolve(line):
    m = INC.match(line.strip())
    if not m:
        return None
    kind, attrs = m.group(1), dict(ATTR.findall(m.group(2)))
    path = ROOT / attrs["path"]
    if kind == "csv":
        md = B.csv_to_md(path, attrs.get("title", "Fixtures"))
        return "\n".join(md.splitlines()[1:])            # drop its "# title" line
    if kind == "image":
        return f'@@IMAGE {attrs["path"]} {attrs.get("height", "200")}@@'
    lines = path.read_text(encoding="utf-8").splitlines()
    start = 0
    if "from" in attrs:
        start = next(i for i, l in enumerate(lines) if l.strip().startswith(attrs["from"]))
    end = len(lines)
    if "to" in attrs:
        end = next((i for i in range(start + 1, len(lines)) if lines[i].strip().startswith(attrs["to"])), len(lines))
    chunk = lines[start:end]
    if attrs.get("drop") == "first-line":
        chunk = chunk[1:]
    shift = int(attrs.get("shift", "0"))
    out, in_code = [], False
    for l in chunk:
        if l.strip().startswith("```"):
            in_code = not in_code
        if shift and not in_code and re.match(r"^#{1,5} ", l):
            l = "#" * shift + l
        out.append(l)
    return "\n".join(out)


def assemble():
    parts = []
    for f in sorted(SRC.glob("*.md")):
        for line in f.read_text(encoding="utf-8").splitlines():
            r = resolve(line)
            parts.append(r if r is not None else line)
        parts.append("")
    md = "\n".join(parts)
    readable = re.sub(r"@@IMAGE (\S+) \d+@@", r"![figure](../../\1)", md)   # relative to docs/prd/
    readable = re.sub(r"^(!\[[^\]]*\]\()(docs/)", r"\1../../\2", readable, flags=re.M)
    OUT_MD.write_text(readable, encoding="utf-8")
    return md


class NumberedCanvas(rl_canvas.Canvas):
    """Two-pass canvas so the footer can say 'Page X of Y'."""

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._saved = []

    def showPage(self):
        self._saved.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._saved)
        for state in self._saved:
            self.__dict__.update(state)
            if self._pageNumber > 1:
                self.setStrokeColor(M.RULE)
                self.setLineWidth(0.5)
                self.line(M.MARGIN, 12 * mm, M.PAGE_W - M.MARGIN, 12 * mm)
                self.setFont(M.BASE, 7.5)
                self.setFillColor(M.GREY)
                self.drawCentredString(M.PAGE_W / 2, 8 * mm, f"{FOOTER}    Page {self._pageNumber} of {total}")
            super().showPage()
        super().save()


def cover(md):
    m = re.search(r"<!-- cover\n(.*?)\n-->", md, re.S)
    meta = dict(l.split(":", 1) for l in m.group(1).splitlines() if ":" in l) if m else {}
    meta = {k.strip(): v.strip() for k, v in meta.items()}
    st_title = ParagraphStyle("ct", fontName=M.BOLD, fontSize=30, leading=36, textColor=M.NAVY, spaceAfter=6)
    st_sub = ParagraphStyle("cs", fontName=M.BASE, fontSize=15, leading=20, textColor=M.ACCENT, spaceAfter=12)
    st_lead = ParagraphStyle("cl", fontName=M.BASE, fontSize=10.5, leading=15, spaceAfter=16)
    story = [Spacer(1, 45 * mm), Paragraph(escape(meta.get("org", "")), B.ST["org"]), Spacer(1, 4),
             Paragraph(escape(meta.get("title", "")), st_title), Paragraph(escape(meta.get("subtitle", "")), st_sub),
             Paragraph(M.inline(meta.get("lead", "")), st_lead)]
    rows = [(k, meta[k]) for k in ["Document", "Version", "Date", "Author", "Reviewer", "Status", "Sprint position"] if k in meta]
    data = [[Paragraph(escape(k), ParagraphStyle("k", fontName=M.BASE, fontSize=9, textColor=M.GREY)),
             Paragraph(M.inline(v), M.S["meta_v"])] for k, v in rows]
    t = Table(data, colWidths=[40 * mm, M.CONTENT_W - 40 * mm])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, M.RULE), ("LINEABOVE", (0, 0), (-1, 0), 0.4, M.RULE),
                           ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    story += [t, Spacer(1, 12)]
    if "disclosure" in meta:
        story.append(B.boxed(Paragraph(M.inline(meta["disclosure"]),
                                       ParagraphStyle("d", fontName=M.BASE, fontSize=8, leading=11, textColor=M.GREY)),
                             bg=colors.white, bar=M.RULE))
    return story


def contents(md):
    entries = []
    in_code = False
    for l in md.splitlines():
        if l.strip().startswith("```"):
            in_code = not in_code
        if in_code:
            continue
        if l.startswith("# ") and not l.startswith("# NoChase"):
            entries.append((1, l[2:].strip()))
        elif l.startswith("## "):
            entries.append((2, l[3:].strip()))
    s1 = ParagraphStyle("c1", fontName=M.BOLD, fontSize=8.6, leading=11, spaceBefore=5, textColor=colors.black)
    s2 = ParagraphStyle("c2", fontName=M.BASE, fontSize=7.8, leading=9.8, leftIndent=8, textColor=colors.HexColor("#333333"))
    flow = [Paragraph("Contents", ParagraphStyle("ch", fontName=M.BOLD, fontSize=22, leading=26, textColor=M.NAVY)),
            Table([[""]], colWidths=[M.CONTENT_W], rowHeights=[2], style=[("BACKGROUND", (0, 0), (-1, -1), M.ACCENT)]),
            Spacer(1, 6), FrameBreak()]
    for lvl, txt in entries:
        flow.append(Paragraph(M.inline(txt), s1 if lvl == 1 else s2))
    return flow


def body(md):
    md = re.sub(r"<!-- cover\n.*?\n-->", "", md, flags=re.S)
    chunks = re.split(r"(?m)^(?=# )", md)
    story = []
    for ch in chunks:
        if not ch.strip():
            continue
        story.append(PageBreakIfNotEmpty())
        for piece in re.split(r"(@@IMAGE [^@]+@@)", ch):
            im = re.match(r"@@IMAGE (\S+) (\d+)@@", piece)
            if im:
                img = Image(str(ROOT / im.group(1)))
                maxh = float(im.group(2)) * mm
                sc = min(M.CONTENT_W / img.imageWidth, maxh / img.imageHeight)
                img.drawWidth, img.drawHeight = img.imageWidth * sc, img.imageHeight * sc
                story += [img, Spacer(1, 6)]
            elif piece.strip():
                story += M.parse(piece, meta=False)[1]
        while story and isinstance(story[-1], Spacer):   # avoid a page holding only a spacer
            story.pop()
    return story


def main():
    import os
    os.environ.setdefault("MERMAID_MAX_MM", "170")
    md = assemble()
    W, H = A4
    top, bottom = 16 * mm, 18 * mm
    full = Frame(M.MARGIN, bottom, M.CONTENT_W, H - top - bottom, id="full")
    gap = 8 * mm
    colw = (M.CONTENT_W - gap) / 2
    head = Frame(M.MARGIN, H - top - 18 * mm, M.CONTENT_W, 18 * mm, id="head")
    c1 = Frame(M.MARGIN, bottom, colw, H - top - bottom - 18 * mm, id="c1")
    c2 = Frame(M.MARGIN + colw + gap, bottom, colw, H - top - bottom - 18 * mm, id="c2")
    c1b = Frame(M.MARGIN, bottom, colw, H - top - bottom, id="c1b")
    c2b = Frame(M.MARGIN + colw + gap, bottom, colw, H - top - bottom, id="c2b")
    doc = BaseDocTemplate(str(OUT_PDF), pagesize=A4, leftMargin=M.MARGIN, rightMargin=M.MARGIN,
                          topMargin=top, bottomMargin=bottom, title="NoChase: Complete PRD v1.2",
                          author="Nasreen Banu A", subject="Product Requirements Document")
    doc.addPageTemplates([PageTemplate("cover", [full]), PageTemplate("toc1", [head, c1, c2]),
                          PageTemplate("toc", [c1b, c2b]), PageTemplate("body", [full])])
    story = cover(md) + [NextPageTemplate(["toc1", "toc"]), PageBreak()]
    story += contents(md)
    story += [NextPageTemplate("body")]
    story += body(md)
    doc.build(story, canvasmaker=NumberedCanvas)
    print(f"wrote {OUT_MD.relative_to(ROOT)} and {OUT_PDF.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
