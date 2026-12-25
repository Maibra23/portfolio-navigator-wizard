"""
Report export quality: one model for PDF and CSV, reproducible projection, exact probabilities,
AF taxed on sale, currency-exchange fee, Swedish-Excel CSV format, PDF metadata and contents.
"""
import pytest
import base64
import csv
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from utils.five_year_projection import run_five_year_projection
from utils.transaction_cost_calculator import AvanzaCourtageCalculator
from utils.report_model import build_report_model, fmt_sek, fmt_pct
from utils.csv_export_generator import CSVExportGenerator
from utils.pdf_report_generator import PDFReportGenerator

PROJ = dict(initial_capital=50000, weights={"AAPL": 0.3, "MSFT": 0.25, "GOOGL": 0.25, "AMZN": 0.2},
            expected_return=0.2666, risk=0.2029, account_type="ISK", tax_year=2026, courtage_class="start")

DATA = {
    "portfolio": [
        {"ticker": "AAPL", "allocation": 0.3, "name": "Apple Inc.", "sector": "Technology"},
        {"ticker": "MSFT", "allocation": 0.25, "name": "Microsoft Corporation", "sector": "Technology"},
        {"ticker": "GOOGL", "allocation": 0.25, "name": "Alphabet Inc.", "sector": "Communication Services"},
        {"ticker": "VOLV-B.ST", "allocation": 0.2, "name": "Volvo AB", "sector": "Industrials"},
    ],
    "portfolioName": "Test & Portfolio",
    "portfolioValue": 50000, "accountType": "ISK", "taxYear": 2026, "courtageClass": "start",
    "metrics": {"expectedReturn": 0.2, "compoundReturn": 0.18, "risk": 0.18, "sharpeRatio": 0.9, "diversificationScore": 80},
    "riskProfile": "moderate",
    "stressTestResults": {"scenarios": {"covid19": {"metrics": {"max_drawdown": -0.15, "total_return": 0.2, "recovery_months": 1},
                                                     "period": {"start": "2020-02-01", "end": "2020-04-30"}}},
                          "resilience_score": 75},
}


def test_projection_is_reproducible_and_seeded_from_inputs():
    a = run_five_year_projection(**PROJ)
    b = run_five_year_projection(**PROJ)
    c = run_five_year_projection(**{**PROJ, "initial_capital": 60000})
    assert a["base"] == b["base"] and a["confidence_bands"]["p5"] == b["confidence_bands"]["p5"]
    assert a["seed"] != c["seed"]
    assert not [k for k in a if k.startswith("_")]  # nothing internal leaks into the API


def test_loss_probability_is_exact_not_floored_at_5_percent():
    r = run_five_year_projection(**PROJ)
    # 26.7% return / 20.3% volatility over 5 years: analytically ~0.3% chance of ending below the start
    assert 0.0 <= r["probability_loss"] < 2.0
    assert r["probability_loss_20pct"] <= r["probability_loss"]


def test_setup_cost_includes_fx_fee_and_is_deducted():
    r = run_five_year_projection(**PROJ)
    assert r["setup_cost"] == 125.0  # 0.25% of 50 000 SEK, all foreign listings, Start class courtage 0
    assert r["base"][0] == 50000 - 125.0


def test_af_values_are_after_tax_on_sale_not_taxed_yearly():
    isk = run_five_year_projection(**PROJ)
    af = run_five_year_projection(**{**PROJ, "account_type": "AF"})
    gain_isk = isk["base"][-1] - isk["base"][0]
    # AF liquidation value keeps 70% of the gain (ISK pays no tax below the free level here)
    assert abs((af["base"][-1] - af["base"][0]) - 0.7 * gain_isk) / gain_isk < 0.02


def test_fx_fee_only_on_foreign_listings():
    calc = AvanzaCourtageCalculator()
    out = calc.estimate_setup_cost([{"ticker": "VOLV-B.ST", "value": 10000}, {"ticker": "AAPL", "value": 10000}], "start")
    assert out["total_fx_fee"] == 25.0
    assert out["total_setup_cost"] == out["total_courtage"] + out["total_fx_fee"]
    assert not any("shares" in b for b in out["breakdown"])


def test_model_formats_and_flags():
    m = build_report_model(DATA)
    assert fmt_sek(50000) == "50 000 SEK"
    assert fmt_pct(-0.372) == "−37.2%"
    assert m["selection"]["key"] == "current"
    assert m["risk_profile"]["label"] == "Moderate"
    assert any(c == "SEK" for c, _ in m["currencies"]) and m["foreign_share"] < 1
    assert m["costs"]["setup_fx_fee"] == 100.0  # 40 000 SEK foreign x 0.25%
    assert m["projection"]["source"] == "computed"
    assert m["meta"]["date"] == m["meta"]["generated"].strftime("%Y-%m-%d")


def test_model_uses_projection_passed_by_the_app():
    shown = run_five_year_projection(**PROJ)
    m = build_report_model({**DATA, "projection": shown})
    assert m["projection"]["source"] == "app"
    assert m["projection"]["pct"]["p50"][-1] == shown["confidence_bands"]["p50"][60]


def test_csv_package_is_swedish_excel_ready_and_matches_model():
    m = build_report_model(DATA)
    files = {f["filename"]: base64.b64decode(f["content"]) for f in CSVExportGenerator().generate_package(m)}
    for name in ("README.txt", "summary.csv", "holdings.csv", "projection_5y.csv", "costs.csv", "stress_test_results.csv"):
        assert name in files, name
    for name, raw in files.items():
        assert raw.startswith(b"\xef\xbb\xbf"), name  # UTF-8 BOM
    rows = list(csv.reader(io.StringIO(files["projection_5y.csv"].decode("utf-8-sig")), delimiter=";"))
    median_col = rows[0].index("Median (SEK)")
    assert int(rows[-1][median_col]) == round(m["projection"]["pct"]["p50"][-1])
    summary = dict((r[0], r[1]) for r in csv.reader(io.StringIO(files["summary.csv"].decode("utf-8-sig")), delimiter=";"))
    assert summary["Average yearly return"] == "20,00"  # decimal comma
    assert b"(4b)" not in files["tax_comparison.csv"]


def test_pdf_has_metadata_outline_and_generated_contents():
    m = build_report_model(DATA)
    pdf = PDFReportGenerator().generate_portfolio_report(m)
    assert pdf.startswith(b"%PDF")
    assert b"Portfolio Navigator Wizard" in pdf  # author/creator metadata
    assert b"/Outlines" in pdf  # bookmarks


def test_the_comparison_says_when_the_periods_differ():
    from utils.report_model import _build_optimization

    def portfolio(months):
        return {"tickers": ["A"], "weights": {"A": 1}, "metrics": {
            "expected_return": 0.1, "compound_return": 0.08, "risk": 0.2, "sharpe_ratio": 0.3, "data_points": months}}

    def built(market_months):
        return _build_optimization({
            "current_portfolio": portfolio(238), "weights_optimized_portfolio": {"optimized_portfolio": portfolio(238)},
            "market_optimized_portfolio": {"optimized_portfolio": portfolio(market_months)}}, "current")

    assert [row["years"] for row in built(59)["rows"]] == pytest.approx([238 / 12, 238 / 12, 59 / 12])
    assert "different periods" in built(59)["period_note"]
    assert built(238)["period_note"] == ""
