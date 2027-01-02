"""Step 7: simulations grow with ln(1 + r), and a failed simulation gives no figures."""
import base64
import math

import numpy as np
import pytest

from utils.five_year_projection import run_five_year_projection
from utils.monte_carlo_projection import mirrored_normals, monte_carlo_projector
from utils.port_analytics import PortfolioAnalytics
from utils.report_model import build_report_model
from utils.transaction_cost_calculator import AvanzaCourtageCalculator

API = "/api/v1/portfolio"
SHOCK = {"return_modifier": -0.30, "volatility_modifier": 2.5, "duration_months": 24, "year_of_shock": 1}


def project(**over):
    inputs = dict(initial_capital=100_000, weights={"VOLV-B.ST": 1.0}, expected_return=0.08, risk=0.2,
                  account_type="ISK", tax_year=2026, courtage_class="start")
    return run_five_year_projection(**{**inputs, **over})


# The average agrees with ordinary compounding

@pytest.mark.parametrize("yearly", [0.10, 0.20, -0.10])
def test_the_five_year_average_matches_ordinary_compounding(yearly):
    result = monte_carlo_projector.simulate_paths(100_000, yearly, 0.2, num_simulations=200_000, seed=1)

    assert result["mean_path"][-1] == pytest.approx(100_000 * (1 + yearly) ** 5, rel=0.005)
    # The middle outcome is lower, because losses weigh more than gains
    middle = 100_000 * (1 + yearly) ** 5 * math.exp(-0.5 * 0.2 ** 2 * 5)
    assert result["percentiles"]["p50"][-1] == pytest.approx(middle, rel=0.005)


# Return and risk of the calmest, the middle and the two riskiest stored suggestions, and a loss
@pytest.mark.parametrize("yearly, risk", [(0.10, 0.10), (0.18, 0.20), (0.30, 0.273), (0.35, 0.332), (0.35, 0.40), (-0.10, 0.25)])
def test_the_projection_users_see_stays_within_two_percent_of_compounding(yearly, risk):
    for seed in range(40):
        result = monte_carlo_projector.simulate_paths(100_000, yearly, risk, seed=seed)
        for year in range(1, 6):
            assert result["mean_path"][year * 12] == pytest.approx(100_000 * (1 + yearly) ** year, rel=0.02)
        middle = 100_000 * (1 + yearly) ** 5 * math.exp(-0.5 * risk ** 2 * 5)
        assert result["percentiles"]["p50"][-1] == pytest.approx(middle, rel=0.0005)


@pytest.mark.parametrize("yearly, risk", [(0.10, 0.13), (0.35, 0.33), (-0.10, 0.25)])
@pytest.mark.parametrize("paths", [5000, 10000])
def test_the_middle_of_the_one_year_simulation_is_not_off_by_chance(yearly, risk, paths):
    result = PortfolioAnalytics().run_monte_carlo_simulation(yearly, risk, num_simulations=paths)

    assert 1 + result["percentiles"]["p50"] == pytest.approx((1 + yearly) * math.exp(-0.5 * risk ** 2), rel=0.0005)
    assert 1 + result["statistics"]["mean"] == pytest.approx(1 + yearly, rel=0.005)


@pytest.mark.parametrize("paths", [1, 2, 7])
def test_an_odd_number_of_paths_is_kept(paths):
    draws = mirrored_normals(1, paths, 3)

    assert draws.shape == (paths, 3)
    half = (paths + 1) // 2
    assert np.array_equal(draws[half:], -draws[:paths - half])


@pytest.mark.parametrize("account", ["ISK", "KF", "AF"])
def test_a_losing_portfolio_points_down_every_year(account):
    result = project(expected_return=-0.10, risk=0.25, account_type=account, courtage_class="medium")

    for name in ("base", "pessimistic"):
        assert all(later < earlier for earlier, later in zip(result[name], result[name][1:]))
    assert result["base"][-1] < 100_000 * 0.9 ** 5
    assert result["probability_loss"] > 80


# Two projections differ by what the user changed and never by luck

SHOWN = ("optimistic", "base", "pessimistic")


@pytest.mark.parametrize("average, risk", [(0.08, 0.15), (0.20, 0.25), (0.35, 0.33), (-0.10, 0.25)])
def test_a_change_moves_the_projection_only_by_its_real_effect(average, risk):
    inputs = dict(initial_capital=1_000_000, weights={"VOLV-B.ST": 0.5, "AAPL": 0.5}, expected_return=average,
                  risk=risk, tax_year=2027, courtage_class="medium")
    usual = project(**inputs)

    # The standard tax is the same for both accounts
    assert all(project(**inputs, account_type="KF")[name] == usual[name] for name in SHOWN)
    for worse in ({"rebalancing_frequency": "monthly"}, {"expected_return": average - 0.0025}):
        assert all(project(**{**inputs, **worse})[name][-1] < usual[name][-1] for name in SHOWN)


def test_the_way_a_number_is_written_does_not_matter():
    assert project(initial_capital=1_000_000, weights={"AAPL": 1}) == project(initial_capital=1e6, weights={"AAPL": 1.0, "B": 0})


@pytest.mark.parametrize("yearly", [0.10, -0.10])
def test_the_return_simulation_matches_ordinary_compounding(yearly):
    result = PortfolioAnalytics().run_monte_carlo_simulation(yearly, 0.2, num_simulations=200_000, time_horizon_years=5)

    assert 1 + result["statistics"]["mean"] == pytest.approx((1 + yearly) ** 5, rel=0.005)


def test_without_risk_there_is_no_spread():
    result = monte_carlo_projector.simulate_paths(100_000, 0.10, 0.0, num_simulations=100)
    one_year = PortfolioAnalytics().run_monte_carlo_simulation(0.10, 0.0, num_simulations=100)

    for path in result["percentiles"].values():
        assert path[-1] == pytest.approx(161_051)
    assert one_year["percentiles"]["p5"] == pytest.approx(0.10)
    assert one_year["percentiles"]["p95"] == pytest.approx(0.10)


def test_the_same_portfolio_gets_the_same_figures_every_time():
    first, second = (PortfolioAnalytics().run_monte_carlo_simulation(0.08, 0.2) for _ in range(2))
    assert first == second


# A failed calculation is an error, never a flat line or a guess

@pytest.mark.parametrize("average, risk", [
    (float("nan"), 0.2), (None, 0.2), (-1.0, 0.2), (0.1, float("nan")), (0.1, None), (0.1, -0.2), (float("inf"), 0.2)])
def test_figures_that_can_not_be_simulated_give_an_error(average, risk):
    with pytest.raises(ValueError):
        monte_carlo_projector.simulate_paths(100_000, average, risk)
    with pytest.raises(ValueError):
        PortfolioAnalytics().run_monte_carlo_simulation(average, risk)


@pytest.mark.parametrize("capital", [0, -100, float("nan")])
def test_a_projection_needs_capital(capital):
    with pytest.raises(ValueError):
        project(initial_capital=capital)


@pytest.mark.parametrize("calculator, method", [
    ("swedish_tax_calculator.SwedishTaxCalculator", "isk_tax"),
    ("transaction_cost_calculator.AvanzaCourtageCalculator", "estimate_setup_cost"),
    ("transaction_cost_calculator.AvanzaCourtageCalculator", "rebalancing_costs"),
])
def test_a_projection_without_tax_or_costs_is_not_shown_as_if_they_were_zero(monkeypatch, portfolio_api, calculator, method):
    def broken(*args, **kwargs):
        raise RuntimeError("broken on purpose")

    monkeypatch.setattr(f"utils.{calculator}.{method}", broken, raising=False)

    with pytest.raises(RuntimeError):
        project()
    answer = portfolio_api.post(f"{API}/projection/five-year", json={
        "weights": {"VOLV-B.ST": 1.0}, "capital": 100_000, "accountType": "ISK", "taxYear": 2026,
        "courtageClass": "start", "expectedReturn": 0.08, "risk": 0.2})
    assert answer.status_code == 500
    assert "base" not in answer.json()


def test_an_impossible_projection_gives_a_clear_message(portfolio_api):
    answer = portfolio_api.post(f"{API}/projection/five-year", json={
        "weights": {"VOLV-B.ST": 1.0}, "capital": 100_000, "accountType": "ISK", "taxYear": 2026,
        "courtageClass": "start", "expectedReturn": -1.2, "risk": 0.2})
    assert answer.status_code == 400
    assert "minus 100 percent" in answer.json()["detail"]


# Tax and costs are taken from every simulated outcome

def test_rebalancing_costs_for_many_values_match_the_single_calculation():
    calculator = AvanzaCourtageCalculator()
    weights = {"VOLV-B.ST": 0.6, "AAPL": 0.4}
    values = np.array([0.0, 900.0, 50_000.0, 400_000.0, 3_000_000.0])

    for name in ("start", "mini", "small", "medium", "fastPris"):
        single = [calculator.estimate_rebalancing_cost([{"ticker": t, "value": v * w} for t, w in weights.items()], name)
                  ["annual_cost"] for v in values]
        assert calculator.rebalancing_costs(values, weights, name, "quarterly") == pytest.approx(single, abs=0.05)


@pytest.mark.parametrize("account", ["ISK", "AF"])
def test_the_chance_of_loss_agrees_with_the_percentiles(account):
    result = project(initial_capital=1_000_000, expected_return=0.03, account_type=account, courtage_class="small")
    final = {name: path[-1] for name, path in result["confidence_bands"].items()}

    for name, share in {"p5": 5, "p10": 10, "p25": 25, "p50": 50, "p75": 75}.items():
        assert (final[name] < 1_000_000) == (result["probability_loss"] > share - 0.05)


def test_an_af_gain_is_taxed_above_what_was_paid_including_the_buying_cost():
    # 0.25 percent currency fee on 100 000 kr is part of the purchase price for tax
    result = project(weights={"AAPL": 1.0}, risk=0.0, expected_return=0.10, account_type="AF", courtage_class="start")

    value = 99_750.0
    for _ in range(5):
        value = value * 1.10 * (1 - 0.10 * 0.0025 * 4)
    assert result["base"][-1] == pytest.approx(value - 0.30 * (value - 100_000), abs=1)
    assert result["base"][0] == pytest.approx(99_750)


# A shock changes both return and risk, as its description says

def test_a_shock_lowers_the_average_by_exactly_what_it_says():
    calm = monte_carlo_projector.simulate_paths(100_000, 0.08, 0.2, num_simulations=200_000, seed=1)
    shocked = monte_carlo_projector.simulate_paths(100_000, 0.08, 0.2, num_simulations=200_000, seed=1, shock=SHOCK)

    assert shocked["mean_path"][12] == pytest.approx(calm["mean_path"][12])
    assert shocked["mean_path"][-1] == pytest.approx(100_000 * 1.08 ** 3 * 0.78 ** 2, rel=0.01)
    spread = lambda r: np.log(r["percentiles"]["p75"][36] / r["percentiles"]["p25"][36])
    expected = math.sqrt(0.2 ** 2 + 2 * (0.2 * 2.5) ** 2) / math.sqrt(3 * 0.2 ** 2)
    assert spread(shocked) / spread(calm) == pytest.approx(expected, rel=0.02)


def test_an_unknown_shock_is_not_shown_as_a_shock(portfolio_api):
    with pytest.raises(ValueError, match="nonexistent"):
        project(shock_scenario="nonexistent")


def test_a_hypothetical_scenario_ends_at_the_loss_it_states(portfolio_api, market_data):
    rng = np.random.default_rng(3)
    for ticker in ("AAA", "BBB", "CCC"):
        market_data.add(ticker, rng.normal(0.01, 0.05, 60))
    answer = portfolio_api.post(f"{API}/hypothetical-scenario", json={
        "tickers": ["AAA", "BBB", "CCC"], "weights": {"AAA": 0.4, "BBB": 0.3, "CCC": 0.3}, "scenario_type": "recession",
        "market_decline": -0.3, "duration_months": 6, "recovery_rate": "moderate", "capital": 100_000}).json()

    assert answer["monte_carlo"]["statistics"]["mean"] == pytest.approx(answer["estimated_loss"], abs=0.02)


# The reports tell the two returns apart and mark what is missing

REPORT = {
    "portfolio": [{"ticker": "VOLV-B.ST", "allocation": 0.5}, {"ticker": "SEB-A.ST", "allocation": 0.5}],
    "portfolioName": "Test", "portfolioValue": 1_000_000, "accountType": "AF", "taxYear": 2026, "courtageClass": "mini",
    "metrics": {"expectedReturn": 0.02, "compoundReturn": -0.05, "risk": 0.38, "sharpeRatio": -0.05, "diversificationScore": 60},
}


def csv_files(data):
    from utils.csv_export_generator import CSVExportGenerator
    return {f["filename"]: base64.b64decode(f["content"]).decode("utf-8-sig", "replace")
            for f in CSVExportGenerator().generate_package(build_report_model(data))}


def test_the_report_shows_a_loss_as_a_loss():
    model = build_report_model(REPORT)

    assert model["metrics"]["compound_return"] == -0.05
    assert model["metrics"]["average_return"] == 0.02
    af = next(r for r in model["tax"]["comparison"] if r["account"] == "AF")
    assert af["after_tax_5y"] == pytest.approx(1_000_000 * 0.95 ** 5)
    assert af["tax_5y"] == 0
    summary = csv_files(REPORT)["summary.csv"]
    assert "Compound yearly return;-5,00;%" in summary
    assert "Average yearly return;2,00;%" in summary


def test_a_report_without_figures_says_that_they_are_missing():
    from utils.pdf_report_generator import PDFReportGenerator
    data = {**REPORT, "metrics": None}
    model = build_report_model(data)

    assert model["metrics"]["compound_return"] is None
    assert model["tax"]["comparison"] == []
    assert model["projection"] is None
    assert "missing" in model["projection_missing"]
    assert PDFReportGenerator().generate_portfolio_report(model).startswith(b"%PDF")
    files = csv_files(data)
    assert "Compound yearly return;missing" in files["summary.csv"]
    assert "missing" in files["projection_5y.csv"] and "missing" in files["tax_comparison.csv"]


def test_the_report_warns_about_unusually_high_figures():
    high = {**REPORT, "metrics": {**REPORT["metrics"], "expectedReturn": 0.7, "compoundReturn": 0.6, "sharpeRatio": 2.6}}

    assert any("History says little about the future" in text for text in build_report_model(high)["key_risks"])
    assert not any("History says little" in text for text in build_report_model(REPORT)["key_risks"])


def test_a_cost_that_can_not_be_calculated_is_not_reported_as_zero():
    with pytest.raises(ValueError, match="courtage"):
        build_report_model({**REPORT, "courtageClass": "unknown"})


def test_an_incomplete_projection_from_the_app_is_calculated_again():
    shown = project()
    shown["confidence_bands"]["p50"] = shown["confidence_bands"]["p50"][:20]

    assert build_report_model({**REPORT, "projection": shown})["projection"]["source"] == "computed"


def test_accounts_with_the_same_tax_are_all_named_as_lowest():
    # 100 000 kr is below the tax free level and the shares lose value: no account pays tax
    model = build_report_model({**REPORT, "portfolioValue": 100_000})
    assert model["tax"]["lowest_5y"] == "ISK, KF, AF"


def test_a_what_if_with_an_impossible_return_gives_a_clear_message(portfolio_api, market_data):
    rng = np.random.default_rng(3)
    for ticker in ("AAA", "BBB"):
        market_data.add(ticker, rng.normal(0.01, 0.05, 60))
    answer = portfolio_api.post(f"{API}/what-if-scenario", json={
        "tickers": ["AAA", "BBB"], "weights": {"AAA": 0.5, "BBB": 0.5}, "return_adjustment": -3.0})
    assert answer.status_code == 400
    assert "minus 100 percent" in answer.json()["detail"]


def test_a_report_with_an_unknown_scenario_or_no_amount_is_refused(portfolio_api, market_data):
    body = {**REPORT, "portfolio": [{"ticker": "VOLV-B.ST", "allocation": 1.0}]}
    for wrong in ({"portfolioValue": 0}, {"projectionSettings": {"shockScenario": "nonexistent"}}):
        assert portfolio_api.post(f"{API}/export/csv", json={**body, **wrong}).status_code == 400


def test_unknown_sectors_are_not_called_a_concentration():
    notes = " ".join(build_report_model(REPORT)["concentration_notes"])
    assert "sector concentration" not in notes
    assert "The sector is missing for 100% of the portfolio" in notes


def test_the_pdf_text_makes_sense_when_the_volatility_is_missing():
    from utils.pdf_report_generator import PDFReportGenerator
    text = []
    PDFReportGenerator._p, original = (lambda self, t, style="body": text.append(t) or original(self, t, style)), PDFReportGenerator._p
    try:
        PDFReportGenerator().generate_portfolio_report(build_report_model({**REPORT, "metrics": None}))
    finally:
        PDFReportGenerator._p = original
    assert not [t for t in text if "is rated missing" in t or "a missing risk profile" in t]


def test_the_shock_scenario_is_called_an_assumption_in_both_files():
    from utils.pdf_report_generator import PDFReportGenerator
    data = {**REPORT, "projectionSettings": {"shockScenario": "rate_hike"}}
    text = []
    PDFReportGenerator._p, original = (lambda self, t, style="body": text.append(t) or original(self, t, style)), PDFReportGenerator._p
    try:
        PDFReportGenerator().generate_portfolio_report(build_report_model(data))
    finally:
        PDFReportGenerator._p = original
    assert "Its size is an assumption" in " ".join(text)
    assert "Its size is an assumption" in " ".join(csv_files(data).values())
