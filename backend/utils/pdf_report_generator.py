#!/usr/bin/env python3
"""
PDF report renderer.

All numbers and texts come from utils.report_model (shared with the CSV export), charts from
utils.report_charts. Layout: cover, contents (generated page numbers), numbered sections with
automatically numbered tables and figures, methodology and glossary. Embedded DejaVu Sans fonts,
PDF bookmarks and document metadata.
"""

import base64
import logging
import os
from io import BytesIO
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, CondPageBreak, Frame, Image, KeepTogether, PageBreak, PageTemplate, Paragraph,
    Spacer, Table, TableStyle,
)
from reportlab.platypus.tableofcontents import TableOfContents

from .report_model import MISSING, build_report_model, fmt_num, fmt_pct, fmt_sek, group
from . import report_charts

logger = logging.getLogger(__name__)

PAGE_W, PAGE_H = A4
MARGIN_X = 20 * mm
MARGIN_TOP = 22 * mm
MARGIN_BOTTOM = 20 * mm
CONTENT_W = PAGE_W - 2 * MARGIN_X

INK = colors.HexColor(report_charts.C["fg"])
MUTED = colors.HexColor(report_charts.C["muted"])
RULE = colors.HexColor("#e2e5ea")
HEAD_BG = colors.HexColor("#f2f4f7")
ACCENT = colors.HexColor(report_charts.C["primary"])
GAIN = colors.HexColor(report_charts.C["gain"])
LOSS = colors.HexColor(report_charts.C["loss"])


def _register_fonts() -> Dict[str, str]:
    """Embed DejaVu Sans (ships with matplotlib) for full Unicode coverage; fall back to Helvetica."""
    try:
        import matplotlib
        d = os.path.join(matplotlib.get_data_path(), "fonts", "ttf")
        for name, f in (("Report", "DejaVuSans.ttf"), ("Report-Bold", "DejaVuSans-Bold.ttf"),
                        ("Report-Italic", "DejaVuSans-Oblique.ttf"), ("Report-BoldItalic", "DejaVuSans-BoldOblique.ttf")):
            if name not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont(name, os.path.join(d, f)))
        from reportlab.lib.fonts import addMapping
        addMapping("Report", 0, 0, "Report")
        addMapping("Report", 1, 0, "Report-Bold")
        addMapping("Report", 0, 1, "Report-Italic")
        addMapping("Report", 1, 1, "Report-BoldItalic")
        return {"regular": "Report", "bold": "Report-Bold", "italic": "Report-Italic"}
    except Exception as e:  # pragma: no cover
        logger.warning("Embedded font unavailable, using Helvetica: %s", e)
        return {"regular": "Helvetica", "bold": "Helvetica-Bold", "italic": "Helvetica-Oblique"}


FONTS = _register_fonts()


def _t(s: Any) -> str:
    """Escape text for Paragraph markup (and keep the true minus sign when the font lacks it)."""
    out = escape(str(s))
    if FONTS["regular"] == "Helvetica":
        out = out.replace("−", "-")
    return out


# ── styles ────────────────────────────────────────────────────────────────────

def _styles() -> Dict[str, ParagraphStyle]:
    R, B, I = FONTS["regular"], FONTS["bold"], FONTS["italic"]
    base = ParagraphStyle("Body", fontName=R, fontSize=9.5, leading=14, textColor=INK, alignment=TA_LEFT, spaceAfter=6)
    return {
        "body": base,
        "small": ParagraphStyle("Small", parent=base, fontSize=8, leading=11, textColor=MUTED, spaceAfter=4),
        "note": ParagraphStyle("Note", parent=base, fontName=I, fontSize=8, leading=11, textColor=MUTED, spaceAfter=8),
        "bullet": ParagraphStyle("Bullet", parent=base, leftIndent=10, bulletIndent=0, spaceAfter=3, bulletFontName=R),
        "cover_title": ParagraphStyle("CoverTitle", parent=base, fontName=B, fontSize=26, leading=32, spaceAfter=6),
        "cover_sub": ParagraphStyle("CoverSub", parent=base, fontSize=14, leading=18, textColor=MUTED, spaceAfter=4),
        "h1": ParagraphStyle("H1", parent=base, fontName=B, fontSize=15, leading=19, spaceBefore=4, spaceAfter=8),
        "h2": ParagraphStyle("H2", parent=base, fontName=B, fontSize=11, leading=15, spaceBefore=8, spaceAfter=4),
        "caption": ParagraphStyle("Caption", parent=base, fontName=B, fontSize=8.5, leading=11, spaceBefore=4, spaceAfter=4),
        "fig_caption": ParagraphStyle("FigCaption", parent=base, fontName=B, fontSize=8.5, leading=11, spaceBefore=2, spaceAfter=10),
        "cell": ParagraphStyle("Cell", parent=base, fontSize=8.5, leading=11, spaceAfter=0),
        "cell_r": ParagraphStyle("CellR", parent=base, fontSize=8.5, leading=11, spaceAfter=0, alignment=2),
        "cell_head": ParagraphStyle("CellHead", parent=base, fontName=B, fontSize=8, leading=10, textColor=MUTED, spaceAfter=0),
        "cell_head_r": ParagraphStyle("CellHeadR", parent=base, fontName=B, fontSize=8, leading=10, textColor=MUTED, spaceAfter=0, alignment=2),
        "kpi_label": ParagraphStyle("KpiLabel", parent=base, fontSize=8, leading=10, textColor=MUTED, spaceAfter=0),
        "kpi_value": ParagraphStyle("KpiValue", parent=base, fontName=B, fontSize=15, leading=19, spaceAfter=0),
        "toc_h": ParagraphStyle("TocH", parent=base, fontName=B, fontSize=11, leading=15, spaceBefore=10, spaceAfter=4),
    }


# ── document with generated contents ──────────────────────────────────────────

class _ListOf(TableOfContents):
    """Contents list that only listens to one notification kind (figures or tables)."""

    def __init__(self, kind: str, **kw):
        super().__init__(**kw)
        self._kind = kind

    def notify(self, kind, stuff):
        if kind == self._kind:
            self.addEntry(*stuff)


class _Doc(BaseDocTemplate):
    def __init__(self, buf, model, **kw):
        super().__init__(buf, pagesize=A4, leftMargin=MARGIN_X, rightMargin=MARGIN_X, topMargin=MARGIN_TOP,
                         bottomMargin=MARGIN_BOTTOM, **kw)
        self.model = model
        frame = Frame(MARGIN_X, MARGIN_BOTTOM, CONTENT_W, PAGE_H - MARGIN_TOP - MARGIN_BOTTOM, id="body",
                      leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
        self.addPageTemplates([PageTemplate(id="page", frames=[frame], onPage=_draw_chrome)])
        self._seq = 0

    def beforeDocument(self):
        # multiBuild lays the story out several times; keys must be identical on every pass
        self._seq = 0

    def build(self, flowables, *a, **kw):
        super().build(flowables, *a, **kw)
        self._total_pages = self.page  # used by the next pass's footer

    def afterFlowable(self, flowable):
        if not isinstance(flowable, Paragraph):
            return
        style = flowable.style.name
        text = flowable.getPlainText()
        if style == "H1":
            self._seq += 1
            key = f"sec{self._seq}"
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(text, key, level=0, closed=False)
            self.notify("TOCEntry", (0, text, self.page, key))
        elif style == "Caption":
            self.notify("TableEntry", (0, text, self.page))
        elif style == "FigCaption":
            self.notify("FigureEntry", (0, text, self.page))


def _draw_chrome(canv, doc):
    """Running header and footer on every page except the cover. Total pages come from the previous
    layout pass (multiBuild always runs at least twice), so bookmarks stay bound to the right pages."""
    meta = doc.model["meta"]
    gen = meta["generated"]
    off = gen.utcoffset()
    mins = int(off.total_seconds() // 60) if off is not None else 0
    pdf_date = "D:%s%s%02d'%02d'" % (gen.strftime("%Y%m%d%H%M%S"), "+" if mins >= 0 else "-", abs(mins) // 60, abs(mins) % 60)
    canv.setDateFormatter(lambda *_: pdf_date)  # correct local time and UTC offset in the PDF metadata
    if doc.page == 1:
        return
    total = getattr(doc, "_total_pages", None)
    canv.saveState()
    canv.setStrokeColor(RULE)
    canv.setLineWidth(0.5)
    canv.setFont(FONTS["regular"], 7.5)
    canv.setFillColor(MUTED)
    canv.drawString(MARGIN_X, PAGE_H - 13 * mm, f"Portfolio report · {meta['portfolio_name']}")
    canv.line(MARGIN_X, PAGE_H - 15 * mm, PAGE_W - MARGIN_X, PAGE_H - 15 * mm)
    canv.line(MARGIN_X, 14 * mm, PAGE_W - MARGIN_X, 14 * mm)
    canv.drawString(MARGIN_X, 10 * mm, f"Generated {meta['timestamp']} · Educational use only, not investment advice")
    canv.drawRightString(PAGE_W - MARGIN_X, 10 * mm, f"Page {doc.page} of {total}" if total else f"Page {doc.page}")
    canv.restoreState()


# ── renderer ──────────────────────────────────────────────────────────────────

class PDFReportGenerator:
    """Renders the report model to PDF. Public API kept: generate_portfolio_report, generate_report_plots."""

    def __init__(self):
        self.st = _styles()

    # public ------------------------------------------------------------------

    def generate_portfolio_report(self, data: Dict[str, Any]) -> bytes:
        model = data if data.get("__report_model__") else build_report_model(data)
        charts = {c["key"]: c for c in report_charts.all_charts(model)}
        buf = BytesIO()
        meta = model["meta"]
        kw = dict(
            title=f"Portfolio report – {meta['portfolio_name']}",
            author="Portfolio Navigator Wizard",
            subject=f"Portfolio analysis, {model['selection']['label']} portfolio, {meta['date']}",
            creator="Portfolio Navigator Wizard",
            keywords="portfolio, ISK, KF, AF, Monte Carlo, stress test, Sweden",
        )
        try:
            doc = _Doc(buf, model, lang="en", **kw)
        except TypeError:  # reportlab < 4 has no lang
            doc = _Doc(buf, model, **kw)
        doc.multiBuild(self._story(model, charts))
        return buf.getvalue()

    def generate_report_plots(self, data: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Charts for the CSV package (PNG + SVG), named as in the report."""
        model = data if data.get("__report_model__") else build_report_model(data)
        files = []
        for i, c in enumerate(report_charts.all_charts(model), start=1):
            for ext in ("png", "svg"):
                content = base64.b64encode(c[ext]).decode("utf-8")
                files.append({"filename": f"charts/{i:02d}_{c['key']}.{ext}", "content": content, "size": len(c[ext])})
        return files

    # building blocks -----------------------------------------------------------

    def _p(self, text: str, style: str = "body") -> Paragraph:
        return Paragraph(text, self.st[style])

    def _h1(self, story: List, text: str):
        story.append(CondPageBreak(60 * mm))
        story.append(self._p(_t(text), "h1"))

    def _h2(self, story: List, text: str):
        story.append(CondPageBreak(35 * mm))
        story.append(self._p(_t(text), "h2"))

    def _table(self, story: List, caption: str, header: List[str], rows: List[List[Any]],
               widths: List[float], align_right_from: int = 1, note: Optional[str] = None,
               highlight_rows: Optional[List[int]] = None, right: Optional[set] = None):
        """Numbered table: caption above, hairline rows, numbers right-aligned."""
        self._tab_n = getattr(self, "_tab_n", 0) + 1
        right = set(range(align_right_from, len(header))) if right is None else right
        hdr = [self._p(_t(h), "cell_head_r" if i in right else "cell_head") for i, h in enumerate(header)]
        body = []
        for r in rows:
            body.append([c if isinstance(c, Paragraph) else self._p(_t(c), "cell_r" if i in right else "cell")
                         for i, c in enumerate(r)])
        tbl = Table([hdr] + body, colWidths=[w * CONTENT_W for w in widths], repeatRows=1, hAlign="LEFT")
        style = [
            ("BACKGROUND", (0, 0), (-1, 0), HEAD_BG),
            ("LINEBELOW", (0, 0), (-1, 0), 0.6, RULE),
            ("LINEBELOW", (0, 1), (-1, -1), 0.4, RULE),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ]
        for i in highlight_rows or []:
            style.append(("BACKGROUND", (0, i + 1), (-1, i + 1), colors.HexColor("#eef3fc")))
        tbl.setStyle(TableStyle(style))
        block = [self._p(f"Table {self._tab_n}. {_t(caption)}", "caption"), tbl]
        if note:
            block.append(Spacer(1, 3))
            block.append(self._p(_t(note), "note"))
        else:
            block.append(Spacer(1, 8))
        story.append(KeepTogether(block))

    def _figure(self, story: List, chart: Optional[Dict[str, Any]], caption: str, width: float = 1.0):
        if not chart:
            return
        self._fig_n = getattr(self, "_fig_n", 0) + 1
        img = Image(BytesIO(chart["png"]))
        w = CONTENT_W * width
        img.drawHeight = img.imageHeight * w / img.imageWidth
        img.drawWidth = w
        story.append(KeepTogether([img, self._p(f"Figure {self._fig_n}. {_t(caption)}", "fig_caption")]))

    def _bullets(self, story: List, items: List[str]):
        for it in items:
            story.append(Paragraph(_t(it), self.st["bullet"], bulletText="•"))

    # story ---------------------------------------------------------------------

    def _story(self, m: Dict[str, Any], charts: Dict[str, Dict[str, Any]]) -> List:
        self._tab_n = 0
        self._fig_n = 0
        s: List = []
        self._cover(s, m)
        self._contents(s)
        self._summary(s, m)
        self._profile(s, m)
        self._composition(s, m, charts)
        self._projection(s, m, charts)
        self._tax(s, m)
        self._costs(s, m)
        self._optimization(s, m, charts)
        self._risk(s, m, charts)
        self._methodology(s, m)
        self._glossary(s, m)
        return s

    def _cover(self, s: List, m: Dict[str, Any]):
        meta, mt = m["meta"], m["metrics"]
        s.append(Spacer(1, 28 * mm))
        s.append(self._p("Portfolio report", "cover_title"))
        s.append(self._p(_t(meta["portfolio_name"]), "cover_sub"))
        asof = f" · Prices as of {meta['data_asof']}" if meta.get("data_asof") else ""
        s.append(self._p(_t(f"Generated {meta['timestamp']}{asof}"), "small"))
        s.append(Spacer(1, 10 * mm))
        kpis = [("Amount invested", fmt_sek(m["capital"])), ("Compound return / year", fmt_pct(mt["compound_return"])),
                ("Volatility / year", fmt_pct(mt["volatility"])), ("Sharpe ratio", fmt_num(mt["sharpe"], 2))]
        cells = [[self._p(_t(l), "kpi_label") for l, _ in kpis], [self._p(_t(v), "kpi_value") for _, v in kpis]]
        t = Table(cells, colWidths=[CONTENT_W * share for share in (0.31, 0.27, 0.22, 0.2)], hAlign="LEFT")
        t.setStyle(TableStyle([("LINEABOVE", (0, 0), (-1, 0), 1.2, ACCENT), ("TOPPADDING", (0, 0), (-1, -1), 5),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
        s.append(t)
        s.append(Spacer(1, 8 * mm))
        facts = [
            ("Risk profile", m["risk_profile"]["label"]),
            ("Portfolio in this report", f"{m['selection']['label']} ({m['selection']['explain']})"),
            ("Holdings", ", ".join(h["ticker"] for h in m["holdings"]) or MISSING),
            ("Account type / tax year", f"{m['account']} / {m['tax_year']}"),
            ("Courtage class", m["costs"]["class_label"]),
        ]
        ft = Table([[self._p(_t(k), "small"), self._p(_t(v), "cell")] for k, v in facts],
                   colWidths=[0.3 * CONTENT_W, 0.7 * CONTENT_W], hAlign="LEFT")
        ft.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                                ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
        s.append(ft)
        s.append(Spacer(1, 10 * mm))
        s.append(self._p("<b>Important information.</b> " + _t(m["disclaimer"]), "small"))
        s.append(PageBreak())

    def _contents(self, s: List):
        st = self.st
        s.append(self._p("Contents", "toc_h"))
        toc = TableOfContents(dotsMinLevel=0)
        toc.levelStyles = [ParagraphStyle("Toc0", parent=st["body"], fontSize=10, leading=16, spaceAfter=0)]
        s.append(toc)
        for kind, title in (("FigureEntry", "Figures"), ("TableEntry", "Tables")):
            s.append(self._p(title, "toc_h"))
            lst = _ListOf(kind, dotsMinLevel=0)
            lst.levelStyles = [ParagraphStyle(f"List{kind}", parent=st["body"], fontSize=8.5, leading=12, spaceAfter=0, textColor=MUTED)]
            s.append(lst)
        s.append(PageBreak())

    def _summary(self, s: List, m: Dict[str, Any]):
        mt, proj = m["metrics"], m.get("projection")
        self._h1(s, "1. Summary")
        s.append(self._p(_t(
            f"This report covers the {m['selection']['label'].lower()} portfolio ({m['selection']['explain']}) of "
            f"{fmt_sek(m['capital'])}"
            + (f" for an investor with a {m['risk_profile']['label'].lower()} risk profile" if m["risk_profile"]["key"] else "")
            + f", held in {m['account']} for tax year {m['tax_year']}. "
            + ("Its return is missing, so no tax comparison is shown." if mt["compound_return"] is None else
               f"In the past the portfolio changed by {fmt_pct(mt['compound_return'])} per year (compound yearly return) "
               f"with a volatility of {fmt_pct(mt['volatility'])} ({mt['volatility_label'].lower()}). "
               "The past says little about the future."))))
        rows = [["Compound yearly return", fmt_pct(mt["compound_return"]), "What the money did in the past"],
                ["Average yearly return", fmt_pct(mt["average_return"]), "The average month repeated twelve times, used in simulations"],
                ["Volatility per year", fmt_pct(mt["volatility"]), mt["volatility_label"]],
                ["Sharpe ratio", fmt_num(mt["sharpe"], 2), f"{mt['sharpe_label']} (risk-free rate {fmt_pct(mt['risk_free_rate'])})"],
                ["Diversification score", fmt_num(mt["diversification_score"], 0) if mt["diversification_score"] is not None else MISSING,
                 "Holdings move fairly independently, but see concentration in section 3" if m["concentration_notes"] else mt["diversification_rating"]]]
        if proj:
            rows += [["Median value after 5 years", fmt_sek(proj["pct"]["p50"][-1]), "Half of simulations ended higher"],
                     ["25th percentile after 5 years", fmt_sek(proj["pct"]["p25"][-1]), "1 in 4 simulations ended lower"],
                     ["5th percentile after 5 years", fmt_sek(proj["pct"]["p5"][-1]), "1 in 20 simulations ended lower"],
                     ["Chance of ending below the amount invested", f"{fmt_num(proj['prob_loss'], 1)}%", "After 5 years, in the simulation"]]
        else:
            rows.append(["Median value after 5 years", MISSING, m["projection_missing"]])
        st = m.get("stress") or {}
        worst = min((sc["max_drawdown"] for sc in st.get("scenarios") or [] if sc.get("max_drawdown") is not None), default=None)
        if worst is not None:
            rows.append(["Worst historical drawdown", fmt_pct(worst), "Largest fall in the stress tests"])
        self._table(s, "Key figures", ["Measure", "Value", "Meaning"], rows, [0.4, 0.18, 0.42], right={1})
        if m["key_risks"]:
            self._h2(s, "Things to be aware of")
            self._bullets(s, m["key_risks"])

    def _profile(self, s: List, m: Dict[str, Any]):
        rp, mt = m["risk_profile"], m["metrics"]
        self._h1(s, "2. Risk profile and portfolio choice")
        s.append(self._p(_t(f"Your risk profile is {rp['label']}. {rp['text']}")))
        s.append(self._p(_t(
            f"This report analyses the {m['selection']['label'].lower()} portfolio: {m['selection']['explain']}. "
            + ("Its volatility is missing." if mt["volatility"] is None else
               f"Its volatility of {fmt_pct(mt['volatility'])} is rated {mt['volatility_label'].lower()}; compare it with how "
               "large a temporary fall you could accept without selling."))))

    def _composition(self, s: List, m: Dict[str, Any], charts):
        self._h1(s, "3. Portfolio composition")
        rows = [[h["ticker"], h["name"], h["sector"], h["currency"], fmt_pct(h["weight"]), fmt_sek(h["value"])] for h in m["holdings"]]
        rows.append(["Total", "", "", "", "100.0%", fmt_sek(m["capital"])])
        self._table(s, "Holdings", ["Ticker", "Company", "Sector", "Currency", "Weight", "Amount"], rows,
                    [0.11, 0.29, 0.2, 0.12, 0.12, 0.16], right={4, 5},
                    note="Amounts are planned investments per holding. The number of shares depends on the price "
                         "when you buy and is therefore not shown.")
        self._figure(s, charts.get("sector_allocation"), "Sector allocation (dashed line: 40% concentration guide)", 0.85)
        cur_rows = [[c, fmt_pct(w), "Home currency" if c == "SEK" else "Exchange-rate risk; currency-exchange fee on trades"] for c, w in m["currencies"]]
        self._table(s, "Currency exposure", ["Currency", "Weight", "Effect"], cur_rows, [0.18, 0.14, 0.68], right={1})
        mt = m["metrics"]
        txt = ""
        if mt["diversification_score"] is not None:
            txt = (f"Diversification score {fmt_num(mt['diversification_score'], 0)} of 100. The score measures how much the "
                   "holdings move together")
            txt += ("; it does not capture concentration in one sector or a few stocks, which applies here:"
                    if m["concentration_notes"] else f". Assessment: {mt['diversification_rating'].lower()}.")
        if txt:
            s.append(self._p(_t(txt)))
        self._bullets(s, m["concentration_notes"])

    def _projection(self, s: List, m: Dict[str, Any], charts):
        proj = m.get("projection")
        self._h1(s, "4. Five-year projection")
        if not proj:
            s.append(self._p(_t(m["projection_missing"])))
            return
        s.append(self._p(_t(
            "Values after tax and costs at the end of each year, from the same simulation shown in the app. "
            "Each column is a percentile of the simulated outcomes: the 25th percentile means 1 in 4 outcomes ended lower, "
            "the median means half ended higher and half lower.")))
        pc = proj["pct"]
        header = ["Year", "5th", "25th", "Median", "75th", "95th"]
        rows = [[str(y)] + [fmt_sek(pc[k][i]) for k in ("p5", "p25", "p50", "p75", "p95")] for i, y in enumerate(proj["years"])]
        w = 0.12
        rest = (1 - w) / (len(header) - 1)
        note = [f"{fmt_num(proj['prob_loss'], 1)}% of simulated outcomes ended below the amount invested after 5 years "
                f"and {fmt_num(proj['prob_loss_20'], 1)}% more than 20% below."]
        if proj["setup_cost"]:
            note.append(f"Setup cost of {fmt_sek(proj['setup_cost'])} deducted at the start.")
        if proj["af_basis"]:
            note.append("AF values are shown as if sold at that date (30% tax on the gain).")
        if proj["shock"]:
            note.append(f"Includes the '{proj['shock_label'] or proj['shock']}' shock scenario selected in the app. Its size is an assumption, not a measured event.")
        self._table(s, "Projected value by year (SEK, after tax and costs)", header, rows, [w] + [rest] * (len(header) - 1),
                    align_right_from=1, note=" ".join(note))
        self._figure(s, charts.get("five_year_projection"), "Five-year projection: median and percentile bands")
        er = proj["average_return"]
        if er > 0.12:
            s.append(self._p(_t(
                f"How to read this: the simulation assumes the holdings keep their average yearly return of {fmt_pct(er)} "
                "per year. Broad equity markets have returned roughly 6–8% per year over the long run, so the "
                "lower percentiles are a more prudent planning basis than the median.")))

    def _tax(self, s: List, m: Dict[str, Any]):
        tx = m["tax"]
        self._h1(s, "5. Swedish tax")
        if tx["account"] in ("ISK", "KF"):
            s.append(self._p(_t(
                f"{tx['account']} for tax year {tx['tax_year']}: no tax on gains or dividends. Instead a yearly standard tax "
                f"of {fmt_pct(tx['effective_rate'], 3)} applies to capital above the tax-free level of {fmt_sek(tx['free_level'])}. "
                + (f"With {fmt_sek(m['capital'])} the whole amount is below that level, so no tax is due."
                   if tx["below_free_level"] else f"Taxable capital: {fmt_sek(tx['taxable_capital'])}.")
                + " The tax-free level is shared across all your ISK and KF accounts, so other savings there reduce it.")))
        else:
            s.append(self._p(_t(
                "AF (aktie- och fondkonto): 30% tax on realized gains when you sell and on dividends when paid. "
                "Unrealized gains are not taxed while you hold.")))
        if not tx["comparison"]:
            s.append(self._p("The comparison between accounts is missing, because the compound yearly return of this portfolio is not known."))
            return
        rows = []
        for r in tx["comparison"]:
            mark = " (yours)" if r["account"] == tx["account"] else ""
            rows.append([r["account"] + mark, fmt_sek(r["year1_tax"]) if r["account"] != "AF" else "On sale", fmt_sek(r["tax_5y"]),
                         fmt_sek(r["after_tax_5y"]), r["when"]])
        self._table(s, "Account comparison over 5 years at the compound yearly return", ["Account", "Tax year 1", "Tax over 5 years",
                    "Value after 5 years", "When tax is paid"], rows, [0.15, 0.14, 0.16, 0.18, 0.37], right={1, 2, 3},
                    highlight_rows=[i for i, r in enumerate(tx["comparison"]) if r["account"] == tx["account"]],
                    note=f"Assumes that the compound yearly return of {fmt_pct(m['metrics']['compound_return'])} continues, no deposits or withdrawals; "
                         "AF assumes everything is sold after five years and excludes dividend tax. Lowest tax over five years: "
                         f"{tx['lowest_5y']}.")

    def _costs(self, s: List, m: Dict[str, Any]):
        c = m["costs"]
        self._h1(s, "6. Costs")
        rows = [
            ["Courtage when buying", fmt_sek(c["setup_courtage"], 2), "One time"],
            ["Currency-exchange fee when buying", fmt_sek(c["setup_fx_fee"], 2), f"One time, {fmt_pct(c['fx_fee_rate'], 2)} of foreign trades"],
            ["Total setup cost", fmt_sek(c["setup_total"], 2), "One time"],
            ["Rebalancing courtage", fmt_sek(c["annual_courtage"], 2), f"Per year ({c['rebalances_per_year']} rebalances)"],
            ["Rebalancing currency-exchange fee", fmt_sek(c["annual_fx_fee"], 2), "Per year"],
            ["Total first year", fmt_sek(c["first_year_total"], 2), f"{fmt_pct(c['first_year_pct'], 2)} of the amount invested"],
        ]
        self._table(s, f"Estimated costs, courtage class {c['class_label']}", ["Cost", "Amount", "When"], rows,
                    [0.42, 0.2, 0.38], right={1},
                    note=f"{c['class_rule']}. Rebalancing assumes {fmt_pct(c['turnover'], 0)} of each position is traded each "
                         "quarter. The currency-exchange fee can be avoided with a currency account. Platform and fund fees are not included.")

    def _optimization(self, s: List, m: Dict[str, Any], charts):
        opt = m.get("optimization")
        self._h1(s, "7. Optimization")
        if not opt or not opt.get("rows"):
            s.append(self._p("Optimization was not run for this portfolio."))
            return
        rows, hl = [], []
        for i, r in enumerate(opt["rows"]):
            rows.append([r["label"] + (" (in this report)" if r["selected"] else ""), fmt_pct(r["compound_return"]), fmt_pct(r["average_return"]),
                         fmt_pct(r["volatility"]), fmt_num(r["sharpe"], 2), fmt_num(r["years"], 1), ", ".join(r["tickers"][:6]) + ("…" if len(r["tickers"]) > 6 else "")])
            if r["selected"]:
                hl.append(i)
        rec = opt.get("recommendation")
        self._table(s, "Portfolio comparison", ["Portfolio", "Compound return", "Average return", "Volatility", "Sharpe", "Years measured", "Holdings"], rows,
                    [0.21, 0.12, 0.11, 0.12, 0.09, 0.11, 0.24], right={1, 2, 3, 4, 5}, highlight_rows=hl,
                    note=opt["period_note"]
                         + (f"The optimizer's recommendation: {dict(current='Current', weights='Weights-optimized', market='Market-optimized').get(rec, rec)}. " if rec else "")
                         + "A higher Sharpe ratio means a higher average return per unit of risk, based on historical data.")
        self._figure(s, charts.get("efficient_frontier"), "Efficient frontier and the three portfolios")

    def _risk(self, s: List, m: Dict[str, Any], charts):
        self._h1(s, "8. Risk analysis")
        mc = m.get("monte_carlo") or []
        if mc:
            self._h2(s, "One-year return distribution")
            rows = [[r["label"], fmt_pct(r["p5"]), fmt_pct(r["p50"]), fmt_pct(r["p95"]),
                     f"{fmt_num(r['prob_loss_10'], 1)}%" if r["prob_loss_10"] is not None else MISSING,
                     f"{fmt_num(r['prob_positive'], 1)}%" if r["prob_positive"] is not None else MISSING] for r in mc]
            sims = next((r["simulations"] for r in mc if r.get("simulations")), None)
            self._table(s, "Simulated one-year returns", ["Portfolio", "5th percentile", "Median", "95th percentile",
                        "Loss > 10%", "Positive"], rows, [0.24, 0.15, 0.13, 0.16, 0.16, 0.16], align_right_from=1,
                        note=(f"{group(sims)} simulations per portfolio, before tax and costs. " if sims else "")
                             + "The 5th percentile is a plausible bad year: 1 in 20 simulated years was worse.")
        q = m.get("quality") or []
        if q:
            self._h2(s, "Quality score")
            rows = [[r["label"], fmt_num(r["score"], 0) if r["score"] is not None else MISSING, r.get("rating") or ""] for r in q]
            self._table(s, "Composite quality score (0–100)", ["Portfolio", "Score", "Rating"], rows, [0.4, 0.2, 0.4],
                        right={1}, note="Combines risk-profile fit, downside protection, diversification and return consistency.")
        st = m.get("stress")
        if st and st.get("scenarios"):
            self._h2(s, "Historical stress tests")
            rows = []
            for sc in st["scenarios"]:
                rec = sc.get("recovery_months")
                rows.append([sc["label"], f"{sc.get('start') or ''} – {sc.get('end') or ''}".strip(" –"),
                             fmt_pct(sc["max_drawdown"]), fmt_pct(sc["total_return"], signed=True),
                             (f"{rec} month" + ("" if str(rec) == "1" else "s")) if rec not in (None, "")
                             else "Not within window" if sc["max_drawdown"] is not None else "No prices"])
            self._table(s, "Stress test results", ["Scenario", "Crisis period", "Max drawdown", "Return over window", "Recovery"],
                        rows, [0.27, 0.25, 0.15, 0.17, 0.16], right={2, 3, 4},
                        note=(f"Resilience score {fmt_num(st['resilience_score'], 0)} of 100: {st['resilience_label'].lower()}. " if st.get("resilience_score") is not None else "")
                             + "Max drawdown is the largest fall from the top, counted from the month the market stood highest "
                             + "(October 2007 and December 2019). Return over window covers the crisis period only."
                             + "".join(f" {sc['label']}: {sc['missing']}" for sc in st["scenarios"] if sc.get("missing")))
            self._figure(s, charts.get("stress_max_drawdown"), "Max drawdown by scenario", 0.9)
            for sc in st["scenarios"]:
                self._figure(s, charts.get(f"stress_{sc['key']}"), f"{sc['label']}: portfolio value (start = 100)", 0.9)

    def _methodology(self, s: List, m: Dict[str, Any]):
        self._h1(s, "9. Methodology and assumptions")
        for title, text in m["methodology"]:
            s.append(KeepTogether([self._p(f"<b>{_t(title)}</b>", "body"), self._p(_t(text))]))

    def _glossary(self, s: List, m: Dict[str, Any]):
        self._h1(s, "10. Glossary")
        rows = [[self._p(f"<b>{_t(k)}</b>", "cell"), self._p(_t(v), "cell")] for k, v in m["glossary"]]
        t = Table(rows, colWidths=[0.28 * CONTENT_W, 0.72 * CONTENT_W], hAlign="LEFT")
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 4),
                               ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
        s.append(t)
