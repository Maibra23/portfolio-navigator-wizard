#!/usr/bin/env python3
"""
CSV package renderer.

Every number comes from utils.report_model, the same model the PDF uses, so both exports agree.
Format: one tidy table per file, written for Excel with Swedish regional settings: UTF-8 with BOM,
semicolon separator, decimal comma, CRLF line endings. Numbers are plain (no thousands separators,
no units in cells); units are in the column headers. README.txt explains the files and methodology.
"""

import base64
import csv
from io import StringIO
from typing import Any, Dict, List, Optional

from .report_model import MISSING, build_report_model

BOM = "﻿"


def _n(v: Any, decimals: int = 2) -> str:
    """Number with decimal comma, or the word missing."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return MISSING
    if f != f:  # NaN
        return MISSING
    return f"{f:.{decimals}f}".replace(".", ",")


def _pct(fraction: Any, decimals: int = 2) -> str:
    """Fraction -> percent number with decimal comma (0.2666 -> '26,66')."""
    try:
        return _n(float(fraction) * 100, decimals)
    except (TypeError, ValueError):
        return MISSING


def _csv(header: List[str], rows: List[List[Any]]) -> bytes:
    out = StringIO()
    w = csv.writer(out, delimiter=";", lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
    w.writerow(header)
    for r in rows:
        w.writerow(["" if c is None else c for c in r])
    return (BOM + out.getvalue()).encode("utf-8")


def _file(name: str, content: bytes) -> Dict[str, Any]:
    return {"filename": name, "content": base64.b64encode(content).decode("utf-8"), "size": len(content)}


class CSVExportGenerator:
    """Builds the CSV package from the report model."""

    def generate_package(self, data: Dict[str, Any]) -> List[Dict[str, Any]]:
        m = data if data.get("__report_model__") else build_report_model(data)
        files: List[Dict[str, Any]] = [_file("README.txt", self._readme(m))]
        for name, fn in (
            ("summary.csv", self._summary), ("holdings.csv", self._holdings), ("projection_5y.csv", self._projection),
            ("tax_comparison.csv", self._tax), ("costs.csv", self._costs), ("cost_breakdown.csv", self._cost_breakdown),
            ("optimization_comparison.csv", self._optimization), ("monte_carlo_1y.csv", self._monte_carlo),
            ("quality_scores.csv", self._quality), ("stress_test_results.csv", self._stress),
            ("stress_test_series.csv", self._stress_series), ("glossary.csv", self._glossary),
        ):
            content = fn(m)
            if content:
                files.append(_file(name, content))
        return files

    # files -------------------------------------------------------------------

    def _readme(self, m: Dict[str, Any]) -> bytes:
        meta = m["meta"]
        lines = [
            f"Portfolio report data - {meta['portfolio_name']}",
            f"Generated {meta['timestamp']}" + (f", prices as of {meta['data_asof']}" if meta.get("data_asof") else ""),
            f"Portfolio in this package: {m['selection']['label']} ({m['selection']['explain']})",
            f"Risk profile: {m['risk_profile']['label']} | Account: {m['account']} | Tax year: {m['tax_year']} | Courtage class: {m['costs']['class_label']}",
            "",
            "HOW TO OPEN",
            "The files are formatted for Excel with Swedish regional settings: semicolon (;) separator, decimal comma,",
            "UTF-8. Double-click to open. With other settings, use Data > From Text/CSV and choose semicolon and",
            "comma as decimal separator. Numbers have no thousands separators; units are in the column headers.",
            "",
            "FILES",
            "summary.csv                 Key figures (same as Table 'Key figures' in the PDF)",
            "holdings.csv                Holdings, sector, currency, weight and amount",
            "projection_5y.csv           Five-year projection percentiles per year (SEK, after tax and costs)",
            "tax_comparison.csv          ISK / KF / AF over five years at the compound yearly return",
            "costs.csv                   Setup and yearly costs",
            "cost_breakdown.csv          Courtage and currency-exchange fee per holding at purchase",
            "optimization_comparison.csv Current, weights-optimized and market-optimized portfolios",
            "monte_carlo_1y.csv          Simulated one-year returns per portfolio",
            "quality_scores.csv          Composite quality score per portfolio",
            "stress_test_results.csv     Historical stress tests (max drawdown, return, recovery)",
            "stress_test_series.csv      Monthly portfolio value in each stress scenario (start = 100)",
            "glossary.csv                Definitions of the terms used",
            "charts/                     Every chart from the PDF as PNG (300 dpi) and SVG",
            "",
            "METHODOLOGY AND ASSUMPTIONS",
        ]
        for title, text in m["methodology"]:
            lines.append(f"- {title}: {text}")
        lines += ["", "IMPORTANT INFORMATION", m["disclaimer"], ""]
        return (BOM + "\r\n".join(lines)).encode("utf-8")

    def _summary(self, m: Dict[str, Any]) -> bytes:
        mt, proj, st = m["metrics"], m.get("projection"), m.get("stress") or {}
        rows = [
            ["Portfolio name", m["meta"]["portfolio_name"], ""],
            ["Portfolio in this report", m["selection"]["label"], ""],
            ["Risk profile", m["risk_profile"]["label"], ""],
            ["Account type", m["account"], ""],
            ["Tax year", m["tax_year"], ""],
            ["Courtage class", m["costs"]["class_label"], ""],
            ["Amount invested", _n(m["capital"], 0), "SEK"],
            ["Compound yearly return", _pct(mt["compound_return"]), "%"],
            ["Average yearly return", _pct(mt["average_return"]), "%"],
            ["Volatility per year", _pct(mt["volatility"]), "%"],
            ["Sharpe ratio", _n(mt["sharpe"], 3), ""],
            ["Risk-free rate used in Sharpe", _pct(mt["risk_free_rate"]), "%"],
            ["Diversification score", _n(mt["diversification_score"], 0), "0-100"],
            ["Diversification assessment", mt["diversification_rating"], ""],
            ["Share in foreign currencies", _pct(m["foreign_share"], 1), "%"],
        ]
        if not proj:
            rows.append(["Median value after 5 years", MISSING, "SEK"])
        else:
            pc = proj["pct"]
            rows += [["Median value after 5 years", _n(pc["p50"][-1], 0), "SEK"],
                     ["25th percentile after 5 years", _n(pc["p25"][-1], 0), "SEK"]]
            rows.append(["5th percentile after 5 years", _n(pc["p5"][-1], 0), "SEK"])
            rows.append(["Chance of ending below amount invested (5 years)", _n(proj["prob_loss"], 1), "%"])
        if st.get("resilience_score") is not None:
            rows.append(["Resilience score", _n(st["resilience_score"], 0), "0-100"])
        rows.append(["Total cost first year", _n(m["costs"]["first_year_total"], 2), "SEK"])
        return _csv(["Measure", "Value", "Unit"], rows)

    def _holdings(self, m: Dict[str, Any]) -> bytes:
        rows = [[h["ticker"], h["name"], h["sector"], h["currency"], _pct(h["weight"]), _n(h["value"], 2)] for h in m["holdings"]]
        return _csv(["Ticker", "Company", "Sector", "Currency", "Weight (%)", "Amount (SEK)"], rows)

    def _projection(self, m: Dict[str, Any]) -> bytes:
        proj = m.get("projection")
        if not proj:
            return _csv(["Note"], [[m["projection_missing"]]])
        pc = proj["pct"]
        cols = ["p5", "p25", "p50", "p75", "p95"]
        names = {"p5": "5th percentile (SEK)", "p25": "25th percentile (SEK)", "p50": "Median (SEK)",
                 "p75": "75th percentile (SEK)", "p95": "95th percentile (SEK)"}
        rows = [[y] + [_n(pc[k][i], 0) for k in cols] for i, y in enumerate(proj["years"])]
        return _csv(["Year"] + [names[k] for k in cols], rows)

    def _tax(self, m: Dict[str, Any]) -> bytes:
        tx = m["tax"]
        if not tx["comparison"]:
            return _csv(["Note"], [["The comparison is missing, because the compound yearly return of this portfolio is not known."]])
        rows = [[r["account"], "Yes" if r["account"] == tx["account"] else "No",
                 _n(r["year1_tax"], 0) if r["account"] != "AF" else "", _n(r["tax_5y"], 0), _n(r["after_tax_5y"], 0), r["when"]]
                for r in tx["comparison"]]
        return _csv(["Account", "Your account", "Tax year 1 (SEK)", "Tax over 5 years (SEK)", "Value after 5 years (SEK)",
                     "When tax is paid"], rows)

    def _costs(self, m: Dict[str, Any]) -> bytes:
        c = m["costs"]
        rows = [
            ["Courtage when buying", _n(c["setup_courtage"]), "One time"],
            ["Currency-exchange fee when buying", _n(c["setup_fx_fee"]), "One time"],
            ["Total setup cost", _n(c["setup_total"]), "One time"],
            ["Rebalancing courtage", _n(c["annual_courtage"]), "Per year"],
            ["Rebalancing currency-exchange fee", _n(c["annual_fx_fee"]), "Per year"],
            ["Total first year", _n(c["first_year_total"]), "First year"],
        ]
        return _csv(["Cost", "Amount (SEK)", "When"], rows)

    def _cost_breakdown(self, m: Dict[str, Any]) -> bytes:
        rows = [[b.get("ticker"), "SEK" if b.get("currency") == "SEK" else "Foreign", _n(b.get("value")), _n(b.get("courtage")),
                 _n(b.get("fx_fee"))] for b in m["costs"]["breakdown"]]
        return _csv(["Ticker", "Trading currency", "Amount (SEK)", "Courtage (SEK)", "Currency-exchange fee (SEK)"], rows)

    def _optimization(self, m: Dict[str, Any]) -> Optional[bytes]:
        opt = m.get("optimization")
        if not opt or not opt.get("rows"):
            return None
        rows = [[r["label"], "Yes" if r["selected"] else "No", _pct(r["compound_return"]), _pct(r["average_return"]), _pct(r["volatility"]),
                 _n(r["sharpe"], 3), _n(r["years"], 1), ", ".join(r["tickers"])] for r in opt["rows"]]
        return _csv(["Portfolio", "In this report", "Compound yearly return (%)", "Average yearly return (%)", "Volatility (%)", "Sharpe ratio", "Years measured", "Holdings"], rows)

    def _monte_carlo(self, m: Dict[str, Any]) -> Optional[bytes]:
        mc = m.get("monte_carlo") or []
        if not mc:
            return None
        rows = [[r["label"], _pct(r["p5"]), _pct(r["p25"]), _pct(r["p50"]), _pct(r["p75"]), _pct(r["p95"]),
                 _n(r["prob_positive"]), _n(r["prob_loss_10"]), _n(r["prob_loss_20"]), r.get("simulations") or "",
                 r.get("horizon_years") or ""] for r in mc]
        return _csv(["Portfolio", "5th percentile (%)", "25th percentile (%)", "Median (%)", "75th percentile (%)",
                     "95th percentile (%)", "Chance of positive return (%)", "Chance of loss > 10% (%)",
                     "Chance of loss > 20% (%)", "Simulations", "Horizon (years)"], rows)

    def _quality(self, m: Dict[str, Any]) -> Optional[bytes]:
        q = m.get("quality") or []
        if not q:
            return None
        return _csv(["Portfolio", "Composite score (0-100)", "Rating"], [[r["label"], _n(r["score"], 1), r.get("rating") or ""] for r in q])

    def _stress(self, m: Dict[str, Any]) -> Optional[bytes]:
        st = m.get("stress")
        if not st or not st.get("scenarios"):
            return None
        rows = [[sc["label"], sc.get("start") or "", sc.get("end") or "", _pct(sc["max_drawdown"]), _pct(sc["total_return"]),
                 sc.get("recovery_months") if sc.get("recovery_months") not in (None, "") else "",
                 ". ".join(filter(None, [sc.get("pattern"), sc.get("missing")]))]
                for sc in st["scenarios"]]
        if st.get("resilience_score") is not None:
            rows.append(["Resilience score (0-100)", "", "", "", "", "", f"{_n(st['resilience_score'], 0)} ({st['resilience_label']})"])
        return _csv(["Scenario", "Crisis start", "Crisis end", "Max drawdown (%)", "Return over window (%)",
                     "Recovery (months)", "Note"], rows)

    def _stress_series(self, m: Dict[str, Any]) -> Optional[bytes]:
        st = m.get("stress") or {}
        rows = []
        for sc in st.get("scenarios") or []:
            series = sc.get("series") or []
            if not series:
                continue
            base = series[0][1] or 1.0
            rows += [[sc["label"], month, _n(v / base * 100, 2)] for month, v in series]
        return _csv(["Scenario", "Month", "Portfolio value (start = 100)"], rows) if rows else None

    def _glossary(self, m: Dict[str, Any]) -> bytes:
        return _csv(["Term", "Definition"], [[k, v] for k, v in m["glossary"]])
