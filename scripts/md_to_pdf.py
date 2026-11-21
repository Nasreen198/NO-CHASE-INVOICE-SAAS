"""Render a daily-report Markdown file as a formatted A4 PDF.

The .md file stays the source of truth; the PDF is generated from it.

Usage:
    python scripts/md_to_pdf.py docs/daily-reports/task-01.md
    python scripts/md_to_pdf.py docs/daily-reports/task-01.md -o out.pdf

Supports the Markdown used in the reports: # / ## / ### headings, paragraphs,
"- " and "1. " lists, | tables |, ```code blocks```, **bold**, *italic*,
`code`, ~~strike~~ and [links](url). The first "- **Key:** value" list under
the title is shown as a details box.
"""
import argparse
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus.flowables import HRFlowable
from reportlab.platypus import (CondPageBreak, ListFlowable, ListItem, Paragraph,
                                SimpleDocTemplate, Spacer, Table, TableStyle)

# ---------- fonts (Arial/Consolas on Windows for full Unicode: ≥ × £ —) ----------
FONT_DIR = Path("C:/Windows/Fonts")
BASE, BOLD, ITAL, BOLDITAL, MONO = ("Helvetica", "Helvetica-Bold", "Helvetica-Oblique",
                                     "Helvetica-BoldOblique", "Courier")
try:
    for name, file in [("Arial", "arial.ttf"), ("Arial-Bold", "arialbd.ttf"),
                       ("Arial-Italic", "ariali.ttf"), ("Arial-BoldItalic", "arialbi.ttf"),
                       ("Consolas", "consola.ttf")]:
        pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / file)))
    pdfmetrics.registerFontFamily("Arial", normal="Arial", bold="Arial-Bold",
                                  italic="Arial-Italic", boldItalic="Arial-BoldItalic")
    BASE, BOLD, ITAL, BOLDITAL, MONO = "Arial", "Arial-Bold", "Arial-Italic", "Arial-BoldItalic", "Consolas"
except Exception as exc:  # non-Windows fallback; some symbols may not render
    print(f"warning: TTF fonts unavailable ({exc}); using Helvetica", file=sys.stderr)

SYMBOL = None
try:  # fallback font for symbols missing from Arial/Consolas (✓ ✕ ◐ ‖ ▾ ⚠ ...)
    pdfmetrics.registerFont(TTFont("SegoeSymbol", str(FONT_DIR / "seguisym.ttf")))
    SYMBOL = "SegoeSymbol"
except Exception:
    pass


def _has_glyph(fontname, ch):
    try:
        return ord(ch) in pdfmetrics.getFont(fontname).face.charToGlyph
    except Exception:
        return True


def glyph_fallback(text, fontname):
    """Wrap characters the main font lacks in a <font> tag using the symbol font."""
    if not SYMBOL:
        return text
    out = []
    for ch in text:
        if ord(ch) > 127 and not _has_glyph(fontname, ch) and _has_glyph(SYMBOL, ch):
            out.append(f'<font face="{SYMBOL}">{ch}</font>')
        else:
            out.append(ch)
    return "".join(out)


# ---------- palette & styles ----------
NAVY = colors.HexColor("#1F3A5F")
ACCENT = colors.HexColor("#2E6DB4")
GREY = colors.HexColor("#5B6573")
RULE = colors.HexColor("#D5DBE3")
HEAD_BG = colors.HexColor("#E8EEF6")
ZEBRA = colors.HexColor("#F7F9FC")
CODE_BG = colors.HexColor("#F4F5F7")

S = {
    "title": ParagraphStyle("title", fontName=BOLD, fontSize=19, leading=24, textColor=NAVY, spaceAfter=4),
    "h2": ParagraphStyle("h2", fontName=BOLD, fontSize=13.5, leading=17, textColor=NAVY,
                         spaceBefore=14, spaceAfter=6),
    "h3": ParagraphStyle("h3", fontName=BOLD, fontSize=11, leading=14, textColor=ACCENT,
                         spaceBefore=10, spaceAfter=4),
    "body": ParagraphStyle("body", fontName=BASE, fontSize=9.5, leading=13.5, spaceAfter=5, alignment=TA_LEFT),
    "cell": ParagraphStyle("cell", fontName=BASE, fontSize=8.3, leading=11),
    "cellh": ParagraphStyle("cellh", fontName=BOLD, fontSize=8.5, leading=11, textColor=NAVY),
    "code": ParagraphStyle("code", fontName=MONO, fontSize=7.6, leading=10, textColor=colors.HexColor("#24292F")),
    "meta_k": ParagraphStyle("meta_k", fontName=BOLD, fontSize=9, leading=12, textColor=NAVY),
    "meta_v": ParagraphStyle("meta_v", fontName=BASE, fontSize=9, leading=12),
}

PAGE_W, PAGE_H = A4
MARGIN = 18 * mm
CONTENT_W = PAGE_W - 2 * MARGIN


# ---------- inline markdown -> reportlab mini-HTML ----------
def inline(text: str) -> str:
    codes = []

    def stash(m):
        codes.append(m.group(1))
        return f"\x00{len(codes) - 1}\x00"

    text = re.sub(r"`([^`]+)`", stash, text)
    text = escape(text)
    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)",
                  lambda m: f'<link href="{m.group(2)}" color="#2E6DB4"><u>{m.group(1)}</u></link>'
                  if m.group(2).startswith("http") else m.group(1), text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<i>\1</i>", text)
    text = re.sub(r"~~(.+?)~~", r"<strike>\1</strike>", text)
    # bare URLs (not already inside a link tag)
    text = re.sub(r'(?<!href=")(?<!">)(https?://[^\s<|]+)',
                  lambda m: f'<link href="{m.group(1)}" color="#2E6DB4">{m.group(1)}</link>', text)
    text = re.sub(r"\x00(\d+)\x00",
                  lambda m: f'<font face="{MONO}" backColor="#EEF0F3">{glyph_fallback(escape(codes[int(m.group(1))]), MONO)}</font>', text)
    return glyph_fallback(text, BASE)


def para(text, style="body"):
    return Paragraph(inline(text), S[style])


# ---------- block builders ----------
def _plain(cell):
    return re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", re.sub(r"[*`~]", "", cell))


def column_widths(rows, ncol, pad=12):
    """Each column gets at least its longest word (measured in the real font);
    spare width goes to columns with the most text."""
    sw = pdfmetrics.stringWidth
    min_w, nat_w = [], []
    for i in range(ncol):
        cells = [_plain(r[i]) if i < len(r) else "" for r in rows]
        words = [w for c in cells for w in c.split()] or [" "]
        longest = max(sw(w, BOLD, 8.5) for w in words)
        min_w.append(min(longest + pad, CONTENT_W * 0.35))
        nat_w.append(min(max(sw(c, BASE, 8.3) for c in cells) + pad, CONTENT_W))
    if sum(nat_w) <= CONTENT_W:
        scale = CONTENT_W / sum(nat_w)
        return [w * scale for w in nat_w]
    if sum(min_w) >= CONTENT_W:
        scale = CONTENT_W / sum(min_w)
        return [w * scale for w in min_w]
    spare = CONTENT_W - sum(min_w)
    extra = [max(n - m, 0) for n, m in zip(nat_w, min_w)]
    tot = sum(extra) or 1
    return [m + spare * e / tot for m, e in zip(min_w, extra)]


# status words in a table cell get a coloured background (first match wins)
GOOD = colors.HexColor("#E3F2E6"); GOOD_T = colors.HexColor("#1E6B34")
WARN = colors.HexColor("#FFF3D6"); WARN_T = colors.HexColor("#7A5200")
BAD = colors.HexColor("#FBE4E4"); BAD_T = colors.HexColor("#8A1F1F")
NEUT = colors.HexColor("#EEF0F3"); NEUT_T = colors.HexColor("#4A5260")
STATUS = [
    (r"^(met\b|yes\b|fully working|in mvp|strong|confirmed|yearly: confirmed)", GOOD, GOOD_T),
    (r"^(partial|limited|hypothesis|needs approval|useful improvement|potential differentiator|promise\b|business promise)", WARN, WARN_T),
    (r"^(no\b|not met|dropped)", BAD, BAD_T),
    (r"^(not found|not stated|later|expected|policy|n/a)", NEUT, NEUT_T),
]


def status_colour(cell):
    t = _plain(cell).strip().lower()
    for pat, bg, fg in STATUS:
        if re.match(pat, t):
            return bg, fg
    return None


def build_table(rows, colour_status=True):
    header, body = rows[0], rows[1:]
    ncol = len(header)
    # column widths proportional to content length, clamped
    widths = column_widths(rows, ncol)
    data = [[Paragraph(inline(c), S["cellh"]) for c in header]]
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), HEAD_BG),
        ("LINEBELOW", (0, 0), (-1, 0), 0.8, NAVY),
        ("GRID", (0, 0), (-1, -1), 0.4, RULE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    def is_status(c):
        return len(_plain(c)) <= 40 and status_colour(c) is not None

    # only colour columns where most cells are status words (avoids colouring
    # a feature name that happens to start with "Partial", "No", ...)
    status_cols = set()
    for ci in range(1, ncol):
        cells = [r[ci] for r in body if ci < len(r) and _plain(r[ci]).strip()]
        if cells and sum(is_status(c) for c in cells) * 2 >= len(cells):
            status_cols.add(ci)
    for ri, r in enumerate(body, 1):
        r = (r + [""] * ncol)[:ncol]
        row = []
        for ci, c in enumerate(r):
            sc = status_colour(c) if (colour_status and ci in status_cols and is_status(c)) else None
            if sc:
                st = ParagraphStyle("cs", parent=S["cell"], textColor=sc[1], fontName=BOLD)
                row.append(Paragraph(inline(c), st))
                style.append(("BACKGROUND", (ci, ri), (ci, ri), sc[0]))
            else:
                row.append(Paragraph(inline(c), S["cell"]))
        data.append(row)
        if ri % 2 == 0:
            style.insert(0, ("BACKGROUND", (0, ri), (-1, ri), ZEBRA))
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle(style))
    return [t, Spacer(1, 6)]


# ---------- visual blocks: ```stats, ```callout, ```bars ----------
def build_stats(lines):
    """Each line: VALUE | label | source. Rendered as tiles, up to 4 per row."""
    items = [split_row(l) for l in lines if l.strip()]
    per = min(4, len(items)) or 1
    w = CONTENT_W / per
    big = ParagraphStyle("sv", fontName=BOLD, fontSize=18, leading=21, textColor=ACCENT)
    lab = ParagraphStyle("sl", fontName=BASE, fontSize=8.3, leading=10.5, textColor=colors.HexColor("#24292F"))
    src = ParagraphStyle("ss", fontName=ITAL, fontSize=7, leading=9, textColor=GREY)
    out = []
    for k in range(0, len(items), per):
        chunk = items[k:k + per]
        cells = []
        for it in chunk:
            it = (it + ["", "", ""])[:3]
            cells.append([Paragraph(inline(it[0]), big), Spacer(1, 3),
                          Paragraph(inline(it[1]), lab), Spacer(1, 2), Paragraph(inline(it[2]), src)])
        cells += [""] * (per - len(cells))
        t = Table([cells], colWidths=[w] * per)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (len(chunk) - 1, 0), colors.HexColor("#F3F7FC")),
            ("LINEABOVE", (0, 0), (len(chunk) - 1, 0), 2.5, ACCENT),
            ("LINEAFTER", (0, 0), (-2, 0), 4, colors.white),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ]))
        out += [t, Spacer(1, 5)]
    return out + [Spacer(1, 4)]


CALLOUT_KINDS = {
    "callout": (colors.HexColor("#F3F7FC"), ACCENT),
    "note": (colors.HexColor("#F6F7F9"), GREY),
    "warning": (colors.HexColor("#FFF8E6"), colors.HexColor("#C98A00")),
    "good": (colors.HexColor("#EEF8F0"), colors.HexColor("#2E8B4E")),
}


def build_callout(lines, kind="callout"):
    bg, bar = CALLOUT_KINDS.get(kind, CALLOUT_KINDS["callout"])
    flows = []
    for l in lines:
        s = l.strip()
        if not s:
            continue
        m = re.match(r"^[-*] (.*)", s)
        flows.append(Paragraph(("&bull;&nbsp;" + inline(m.group(1))) if m else inline(s),
                               ParagraphStyle("co", parent=S["body"], spaceAfter=3,
                                              leftIndent=8 if m else 0)))
    t = Table([[flows]], colWidths=[CONTENT_W])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg), ("LINEBEFORE", (0, 0), (0, -1), 3, bar),
        ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    return [t, Spacer(1, 8)]


def build_mermaid(lines):
    """Render a ```mermaid block to PNG with mermaid-cli if MMDC points to mmdc;
    otherwise show the source as a code block. Optional MMDC_PUPPETEER = config json."""
    import hashlib, os, subprocess, tempfile
    from reportlab.platypus import Image
    mmdc = os.environ.get("MMDC")
    if not mmdc or not Path(mmdc).exists():
        return build_code(lines)
    src = "\n".join(lines)
    h = hashlib.sha1(src.encode()).hexdigest()[:12]
    cache = Path(tempfile.gettempdir()) / "md2pdf-mermaid"
    cache.mkdir(exist_ok=True)
    mmd, png = cache / f"{h}.mmd", cache / f"{h}.png"
    if not png.exists():
        mmd.write_text(src, encoding="utf-8")
        cmd = [mmdc, "-i", str(mmd), "-o", str(png), "-b", "white", "-s", "2"]
        if os.environ.get("MMDC_PUPPETEER"):
            cmd += ["-p", os.environ["MMDC_PUPPETEER"]]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0 or not png.exists():
            print(f"warning: mermaid render failed, using code block: {r.stderr[-300:]}", file=sys.stderr)
            return build_code(lines)
    img = Image(str(png))
    w, hgt = img.imageWidth, img.imageHeight
    max_h = float(os.environ.get("MERMAID_MAX_MM", "225")) * mm
    scale = min(CONTENT_W / w, max_h / hgt, 1.0 if w < CONTENT_W else CONTENT_W / w)
    img.drawWidth, img.drawHeight = w * scale, hgt * scale
    return [img, Spacer(1, 8)]


IMG_LINE = re.compile(r"^!\[(.*?)\]\((.+?)\)(?:\{height=(\d+)\})?$")
IMG_BASE = [Path.cwd()]   # main() puts the Markdown file's folder first


def resolve_img(path):
    for base in IMG_BASE + [Path.cwd()]:
        f = (base / path)
        if f.exists():
            return f
    return None


def build_images(items):
    """One or more consecutive ![caption](path){height=mm} lines -> images side by side, captions below."""
    from reportlab.platypus import Image
    cap = ParagraphStyle("imgcap", parent=S["body"], fontName=ITAL, fontSize=8, leading=10,
                         textColor=GREY, alignment=1)
    found = [(c, resolve_img(pth), int(h) if h else 200) for c, pth, h in items]
    missing = [pth for (c, pth, h), (_, f, _) in zip(items, found) if f is None]
    if missing:
        print(f"warning: image not found: {missing}", file=sys.stderr)
    found = [x for x in found if x[1]]
    if not found:
        return []
    imgs = [Image(str(f)) for _, f, _ in found]
    gap = 6 * mm
    maxh = min(h for _, _, h in found) * mm
    ratios = [im.imageWidth / im.imageHeight for im in imgs]
    hgt = min(maxh, (CONTENT_W - gap * (len(imgs) - 1)) / sum(ratios))
    cells, caps, widths = [], [], []
    for im, r, (c, _, _) in zip(imgs, ratios, found):
        im.drawHeight, im.drawWidth = hgt, hgt * r
        cells.append(im); caps.append(Paragraph(inline(c), cap) if c else ""); widths.append(hgt * r + gap)
    t = Table([cells, caps], colWidths=widths)
    t.setStyle(TableStyle([("ALIGN", (0, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 0), (-1, 0), "BOTTOM"),
                           ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                           ("TOPPADDING", (0, 1), (-1, 1), 3)]))
    return [t, Spacer(1, 8)]


def build_bars(lines):
    """First line may be 'title: ...'. Then: label | value | display | note. Max = 100 unless 'max: N'."""
    from reportlab.graphics.shapes import Drawing, Rect, String
    title, vmax, rows = "", 100.0, []
    for l in lines:
        s = l.strip()
        if not s:
            continue
        if s.lower().startswith("title:"):
            title = s.split(":", 1)[1].strip()
        elif s.lower().startswith("max:"):
            vmax = float(s.split(":", 1)[1])
        else:
            rows.append((split_row(s) + ["", "", "", ""])[:4])
    lab_w, bar_h, gap = 150, 14, 9
    h = sum(bar_h + gap + (8 if r[3] else 0) for r in rows) + (22 if title else 6)
    d = Drawing(CONTENT_W, h)
    y = h - (18 if title else 4)
    if title:
        d.add(String(0, y + 2, title, fontName=BOLD, fontSize=9, fillColor=NAVY))
        y -= 8
    track = CONTENT_W - lab_w - 60
    for label, val, disp, note in rows:
        y -= bar_h
        d.add(String(0, y + 3.5, label, fontName=BASE, fontSize=8.5, fillColor=colors.HexColor("#24292F")))
        d.add(Rect(lab_w, y, track, bar_h, fillColor=colors.HexColor("#EEF2F7"), strokeColor=None))
        d.add(Rect(lab_w, y, track * min(float(val) / vmax, 1), bar_h, fillColor=ACCENT, strokeColor=None))
        d.add(String(lab_w + track + 6, y + 3.5, disp or val, fontName=BOLD, fontSize=9, fillColor=NAVY))
        if note:
            d.add(String(lab_w, y - 8, note, fontName=ITAL, fontSize=6.8, fillColor=GREY))
            y -= 8
        y -= gap
    return [d, Spacer(1, 8)]


def build_code(lines):
    # one table row per source line so long blocks can split across pages;
    # leading spaces kept, long lines wrap
    def fmt(l):
        if not l.strip():
            return "&nbsp;"
        lead = len(l) - len(l.lstrip(" "))
        body = escape(l.lstrip(" "))
        # keep alignment: runs of 2+ spaces become non-breaking; single spaces can still wrap
        body = re.sub(r" {2,}", lambda m: "&nbsp;" * len(m.group(0)), body)
        return "&nbsp;" * lead + glyph_fallback(body, MONO)
    data = [[Paragraph(fmt(l), S["code"])] for l in lines] or [[""]]
    t = Table(data, colWidths=[CONTENT_W])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), CODE_BG),
        ("BOX", (0, 0), (-1, -1), 0.5, RULE),
        ("LINEBEFORE", (0, 0), (0, -1), 2.5, ACCENT),
        ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 0.6), ("BOTTOMPADDING", (0, 0), (-1, -1), 0.6),
        ("TOPPADDING", (0, 0), (-1, 0), 6), ("BOTTOMPADDING", (0, -1), (-1, -1), 6),
    ]))
    return [t, Spacer(1, 8)]


def build_list(items, ordered, start=1):
    flow = [ListItem(Paragraph(inline(it), S["body"]), leftIndent=14, value=None) for it in items]
    return [ListFlowable(flow, bulletType="1" if ordered else "bullet", start=str(start) if ordered else None,
                         leftIndent=14, bulletFontName=BASE, bulletFontSize=8 if not ordered else 9.5,
                         bulletColor=ACCENT, spaceAfter=4), Spacer(1, 3)]


def build_meta(items):
    rows = []
    for it in items:
        m = re.match(r"\*\*(.+?):?\*\*:?\s*(.*)", it)
        k, v = (m.group(1).rstrip(":"), m.group(2)) if m else ("", it)
        rows.append([Paragraph(escape(k), S["meta_k"]), Paragraph(inline(v), S["meta_v"])])
    t = Table(rows, colWidths=[38 * mm, CONTENT_W - 38 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), HEAD_BG),
        ("LINEBEFORE", (0, 0), (0, -1), 3, NAVY),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, 0), 7), ("BOTTOMPADDING", (0, -1), (-1, -1), 7),
    ]))
    return [t, Spacer(1, 6)]


def split_row(line):
    cells = line.strip().strip("|").split("|")
    return [c.strip() for c in cells]


# ---------- parser ----------
def strip_sections(md: str, prefixes) -> str:
    """Drop '## ' sections whose heading starts with any prefix (code fences respected)."""
    out, skipping, in_code = [], False, False
    for line in md.splitlines():
        if line.strip().startswith("```"):
            in_code = not in_code
        if not in_code and line.startswith("## "):
            skipping = any(line[3:].startswith(p) for p in prefixes)
        if not skipping:
            out.append(line)
    return "\n".join(out)


def parse(md: str, meta: bool = True):
    lines = md.splitlines()
    story, title = [], "Report"
    i, meta_done, plain_next = 0, not meta, False
    while i < len(lines):
        line = lines[i]
        s = line.strip()
        if not s:
            i += 1
            continue
        if re.fullmatch(r"-{3,}|\*{3,}", s):
            story.append(HRFlowable(width="100%", thickness=0.4, color=RULE, spaceBefore=4, spaceAfter=4))
            i += 1
            continue
        if s.startswith("```"):
            lang = s[3:].strip().lower()
            i += 1
            block = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                block.append(lines[i])
                i += 1
            i += 1
            if lang == "stats":
                story += build_stats(block)
            elif lang == "bars":
                story += build_bars(block)
            elif lang == "mermaid":
                story += build_mermaid(block)
            elif lang in CALLOUT_KINDS:
                story += build_callout(block, lang)
            else:
                story += build_code(block)
            continue
        if IMG_LINE.match(s):
            items = []
            while i < len(lines) and IMG_LINE.match(lines[i].strip()):
                items.append(IMG_LINE.match(lines[i].strip()).groups())
                i += 1
            story += build_images(items)
            continue
        if s.startswith("# "):
            title = s[2:].strip()
            story += [Paragraph(inline(title), S["title"]),
                      Table([[""]], colWidths=[CONTENT_W], rowHeights=[2],
                            style=[("BACKGROUND", (0, 0), (-1, -1), ACCENT)]),
                      Spacer(1, 8)]
            i += 1
            continue
        if s.startswith("#### "):
            story += [CondPageBreak(30 * mm),
                      Paragraph(inline(s[5:]), ParagraphStyle("h4", parent=S["h3"], fontSize=10, textColor=NAVY))]
            i += 1
            continue
        if s.startswith("### "):
            story += [CondPageBreak(35 * mm), Paragraph(inline(s[4:]), S["h3"])]
            i += 1
            continue
        if s.startswith("## "):
            story += [CondPageBreak(40 * mm), Paragraph(inline(s[3:]), S["h2"]),
                      HRFlowable(width="100%", thickness=0.6, color=RULE, spaceBefore=0, spaceAfter=6)]
            i += 1
            continue
        if s == "<!-- plain-table -->":     # next table: no status colouring
            plain_next = True
            i += 1
            continue
        if s.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                if not re.match(r"^\|?\s*:?-{2,}", lines[i].strip().strip("|").strip()):
                    rows.append(split_row(lines[i]))
                i += 1
            story += build_table(rows, colour_status=not plain_next)
            plain_next = False
            continue
        m_ul, m_ol = re.match(r"^[-*] (.*)", s), re.match(r"^\d+\. (.*)", s)
        if m_ul or m_ol:
            ordered = bool(m_ol)
            first_num = int(re.match(r"^(\d+)\.", s).group(1)) if ordered else 1
            items = []
            pat = r"^\d+\. (.*)" if ordered else r"^[-*] (.*)"
            while i < len(lines) and re.match(pat, lines[i].strip()):
                items.append(re.match(pat, lines[i].strip()).group(1))
                i += 1
            if not meta_done and not ordered and all(it.startswith("**") for it in items):
                story += build_meta(items)
                meta_done = True
            else:
                story += build_list(items, ordered, first_num)
            continue
        # paragraph: merge consecutive plain lines
        buf = [s]
        i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^(#|\||```|[-*] |\d+\. )", lines[i].strip()):
            buf.append(lines[i].strip())
            i += 1
        story.append(para(" ".join(buf)))
    return title, story


def add_contents(story):
    """Insert a clickable Contents page (## and ### headings, with page numbers) before the first ## heading."""
    from reportlab.platypus import PageBreak
    from reportlab.platypus.tableofcontents import TableOfContents
    toc = TableOfContents(dotsMinLevel=0)
    toc.levelStyles = [
        ParagraphStyle("toc0", fontName=BOLD, fontSize=10, leading=13, textColor=NAVY, spaceBefore=5),
        ParagraphStyle("toc1", fontName=BASE, fontSize=8.8, leading=11.5, leftIndent=14,
                       textColor=colors.HexColor("#3A4350")),
    ]
    first = next((i for i, f in enumerate(story) if isinstance(f, Paragraph) and f.style is S["h2"]), None)
    if first is None:
        return story
    while first and isinstance(story[first - 1], CondPageBreak):
        first -= 1
    head = [PageBreak(), Paragraph("Contents", S["title"]),
            Table([[""]], colWidths=[CONTENT_W], rowHeights=[2], style=[("BACKGROUND", (0, 0), (-1, -1), ACCENT)]),
            Spacer(1, 8), toc, PageBreak()]
    return story[:first] + head + story[first:]


class TocDoc(SimpleDocTemplate):
    """Reports ## / ### headings to the Contents page and the PDF bookmarks panel."""
    toc_levels = None   # optional {style_name: level}; default ## -> 0, ### -> 1

    def afterFlowable(self, f):
        if not isinstance(f, Paragraph):
            return
        levels = self.toc_levels or {"h2": 0, "h3": 1}
        name = getattr(f.style, "name", None)
        if name in levels and f.style in (S["title"], S["h2"], S["h3"]):
            level = levels[name]
            text = f.getPlainText()
            key = f"h{id(f)}"
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(text, key, level=level, closed=level > 0)
            self.notify("TOCEntry", (level, escape(text), self.page, key))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("markdown")
    ap.add_argument("-o", "--output")
    ap.add_argument("--toc", action="store_true", help="add a Contents page after the title block")
    a = ap.parse_args()
    src = Path(a.markdown)
    out = Path(a.output) if a.output else src.with_suffix(".pdf")
    IMG_BASE.insert(0, src.resolve().parent)
    title, story = parse(src.read_text(encoding="utf-8"))

    def on_page(canvas, doc):
        canvas.saveState()
        canvas.setStrokeColor(RULE)
        canvas.setLineWidth(0.5)
        canvas.line(MARGIN, 12 * mm, PAGE_W - MARGIN, 12 * mm)
        canvas.setFont(BASE, 7.5)
        canvas.setFillColor(GREY)
        canvas.drawString(MARGIN, 8 * mm, title[:95])
        canvas.drawRightString(PAGE_W - MARGIN, 8 * mm, f"Page {doc.page}")
        canvas.restoreState()

    kw = dict(pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN, topMargin=16 * mm, bottomMargin=18 * mm,
              title=title, author="Nasreen Banu A", subject="Daily report")
    if a.toc:
        doc = TocDoc(str(out), **kw)
        doc.multiBuild(add_contents(story), onFirstPage=on_page, onLaterPages=on_page)
    else:
        doc = SimpleDocTemplate(str(out), **kw)
        doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
