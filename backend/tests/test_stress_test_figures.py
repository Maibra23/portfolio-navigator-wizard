"""The historical stress test: true portfolio values, and missing history marked as missing."""
import pytest

@pytest.fixture
def analyzer(market_data):
    from utils.stress_test_analyzer import StressTestAnalyzer

    return StressTestAnalyzer()


def test_no_recovery_time_is_invented_while_the_portfolio_still_falls(analyzer):
    dates = [f"2020-{m:02d}-01" for m in range(1, 9)]
    answer = analyzer.calculate_enhanced_trajectory_projections([1 - 0.05 * i for i in range(8)], dates, 1.0)

    assert answer["moderate_months"] is None
    assert answer["trajectory_data"] == []


def test_crisis_without_a_normal_period_marks_the_comparison_as_missing(market_data, analyzer):
    # Prices start in December 2019, so the year before the crash is unknown
    fall = [0.0, -0.05, -0.15, 0.05, 0.03, 0.02, 0.01, 0.02, 0.01, 0.0, 0.01, 0.02, 0.01, 0.01, 0.01]
    market_data.add("AAA", fall, start="2019-12-31")
    market_data.add("BBB", fall, start="2019-12-31")

    answer = analyzer.analyze_covid19_scenario(["AAA", "BBB"], {"AAA": 0.5, "BBB": 0.5})

    assert answer["metrics"]["volatility_normal_period"] is None
    assert answer["metrics"]["volatility_ratio"] is None
    assert answer["forward_monte_carlo"] is None


def test_forward_simulation_uses_the_portfolio_and_not_eight_percent(market_data, analyzer):
    market_data.add("AAA", [0.01, -0.02] * 18, start="2018-12-31")
    market_data.add("BBB", [0.01, -0.02] * 18, start="2018-12-31")

    answer = analyzer.analyze_covid19_scenario(["AAA", "BBB"], {"AAA": 0.5, "BBB": 0.5})

    assert answer["forward_monte_carlo"]["parameters"]["expected_return"] < 0


FLAT_THEN_CRASH = [0.0] * 13 + [-0.10, -0.20] + [0.0] * 20  # February and March 2020


def covid(analyzer, weights):
    return analyzer.analyze_covid19_scenario(list(weights), weights)


def test_result_does_not_depend_on_the_share_price(market_data, analyzer):
    market_data.add("CHEAP", [0.0] * 35, start="2018-12-31", price=10.0)
    market_data.add("DEAR", FLAT_THEN_CRASH, start="2018-12-31", price=1000.0)

    metrics = covid(analyzer, {"CHEAP": 0.5, "DEAR": 0.5})["metrics"]

    # The dear share falls 28 percent and is half of the portfolio
    assert metrics["max_drawdown"] == pytest.approx(-0.14)
    assert metrics["total_return"] == pytest.approx(-0.14)


def test_a_share_that_did_not_exist_is_named_and_not_shown_as_unchanged(market_data, analyzer):
    market_data.add("OLD", FLAT_THEN_CRASH, start="2018-12-31")
    market_data.add("NEW", [0.01] * 20, start="2020-06-30")

    answer = covid(analyzer, {"OLD": 0.6, "NEW": 0.4})

    assert answer["metrics"]["max_drawdown"] == pytest.approx(-0.28)
    assert answer["missing_tickers"] == ["NEW"]
    assert answer["covered_weight"] == pytest.approx(0.6)


@pytest.mark.parametrize("scenario", ["analyze_covid19_scenario", "analyze_2008_crisis_scenario"])
def test_a_crisis_without_any_prices_has_no_figures(market_data, analyzer, scenario):
    market_data.add("NEW", [0.01] * 20, start="2022-06-30")

    answer = getattr(analyzer, scenario)(["NEW"], {"NEW": 1.0})

    assert answer["metrics"] is None
    assert "NEW" in answer["error"]


def test_no_beta_is_shown_without_a_market_index(market_data, analyzer):
    market_data.add("OLD", FLAT_THEN_CRASH, start="2018-12-31")

    assert "beta" not in covid(analyzer, {"OLD": 1.0})["metrics"]["advanced_risk"]


def test_sector_result_is_the_real_fall(market_data, analyzer):
    market_data.add("OLD", FLAT_THEN_CRASH, start="2018-12-31", sector="Energy")

    impact = covid(analyzer, {"OLD": 1.0})["sector_impact"]

    assert impact["sector_returns"]["Energy"] == pytest.approx(-0.28)


def test_a_portfolio_that_never_recovers_has_no_recovery_time(market_data, analyzer):
    market_data.add("OLD", [0.0] * 13 + [-0.10, -0.20] + [-0.01] * 20, start="2018-12-31")

    metrics = covid(analyzer, {"OLD": 1.0})["metrics"]

    assert metrics["recovered"] is False
    assert metrics["recovery_months"] is None


def test_resilience_score_is_missing_without_history(market_data, portfolio_api):
    market_data.add("AAA", [0.01] * 20, start="2022-06-30")
    market_data.add("BBB", [0.01] * 20, start="2022-06-30")

    answer = portfolio_api.post("/api/v1/portfolio/stress-test", json={
        "tickers": ["AAA", "BBB"], "weights": {"AAA": 0.5, "BBB": 0.5},
        "scenarios": ["covid19", "2008_crisis"], "capital": 100000})

    assert answer.status_code == 200, answer.text
    assert answer.json()["resilience_score"] is None


def test_reports_say_which_history_is_missing():
    from utils.csv_export_generator import CSVExportGenerator
    from utils.report_model import _build_stress

    stress = _build_stress({"resilience_score": None, "scenarios": {
        "covid19": {"metrics": {"total_return": -0.28, "max_drawdown": -0.28, "recovery_pattern": "Not recovered"},
                    "missing_tickers": ["NEW"], "covered_weight": 0.6},
        "2008_crisis": {"metrics": None, "error": "No holding has prices for this period: OLD, NEW."},
    }})

    assert stress["scenarios"][0]["missing"] == "NEW had no prices. The figures cover 60.0 % of the portfolio."
    assert stress["scenarios"][1]["missing"] == "No holding has prices for this period: OLD, NEW."
    text = CSVExportGenerator()._stress({"stress": stress}).decode("utf-8-sig")
    assert "NEW had no prices" in text
    assert "No holding has prices" in text


def test_total_return_covers_the_stated_crisis_and_not_the_time_after(market_data, analyzer):
    market_data.add("OLD", [0.0] * 13 + [-0.10, -0.20] + [-0.05] * 20, start="2018-12-31")

    answer = covid(analyzer, {"OLD": 1.0})

    # February, March and April 2020 are the period that the page names
    assert answer["period"]["end"] == "2020-04-30"
    assert answer["metrics"]["total_return"] == pytest.approx(0.9 * 0.8 * 0.95 - 1)
    assert answer["metrics"]["total_return"] == pytest.approx(answer["metrics"]["max_drawdown"])


def test_the_largest_fall_starts_from_a_top_inside_the_crisis(market_data, analyzer):
    market_data.add("OLD", [0.0] * 13 + [0.20, -0.25] + [0.0] * 20, start="2018-12-31")

    drawdown = covid(analyzer, {"OLD": 1.0})["metrics"]

    assert drawdown["max_drawdown"] == pytest.approx(-0.25)
    assert drawdown["max_drawdown_data"]["peak_date"][:7] == "2020-02"


def test_a_portfolio_that_only_rose_had_no_fall(market_data, analyzer):
    market_data.add("OLD", [0.01] * 35, start="2018-12-31")

    assert covid(analyzer, {"OLD": 1.0})["metrics"]["max_drawdown"] == 0


def test_the_rise_needed_after_a_loss_is_larger_than_the_loss(market_data, analyzer):
    market_data.add("OLD", FLAT_THEN_CRASH, start="2018-12-31")

    # From 72 back to 100 takes plus 38.9 percent, not plus 28
    assert covid(analyzer, {"OLD": 1.0})["metrics"]["recovery_needed_pct"] == pytest.approx(38.889, abs=0.001)


def test_older_prices_of_a_young_share_are_asked_for_only_once(market_data, monkeypatch):
    from utils.redis_first_data_service import redis_first_data_service as service
    from utils.stress_test_analyzer import StressTestAnalyzer

    asked = []

    class Fetcher:
        def refresh_specific_tickers(self, tickers):
            asked.extend(tickers)

    monkeypatch.setenv("AUTOMATIC_PRICE_FETCH", "true")
    monkeypatch.setattr(type(service), "enhanced_data_fetcher", property(lambda _: Fetcher()))
    monkeypatch.setattr(StressTestAnalyzer, "_older_prices_asked_for", {}, raising=False)
    market_data.add("OLD", [0.01] * 60, start="2005-01-31")
    market_data.add("YOUNG", [0.01] * 24, start="2024-01-31")

    for _ in range(3):  # the page, the PDF and the CSV each make a new analyzer
        data = StressTestAnalyzer()._monthly_data_from(["OLD", "YOUNG"], "2007-01-01")

    assert asked == ["YOUNG"]
    assert set(data) == {"OLD", "YOUNG"}

    # Prices that start on another date are new information, so they are checked again
    market_data.add("YOUNG", [0.01] * 36, start="2023-01-31")
    StressTestAnalyzer()._monthly_data_from(["YOUNG"], "2007-01-01")
    assert asked == ["YOUNG", "YOUNG"]


@pytest.mark.parametrize("scenario, top, start, returns, fall", [
    # The market stood highest in October 2007 and in December 2019, before the crisis months begin
    ("analyze_2008_crisis_scenario", "2007-10", "2007-08-31", [0.0] * 2 + [-0.02] * 10 + [-0.10] * 6 + [0.02] * 40, 0.98 ** 10 * 0.90 ** 6 - 1),
    ("analyze_covid19_scenario", "2019-12", "2018-11-30", [0.0] * 13 + [-0.05, -0.10, -0.20] + [0.02] * 20, 0.95 * 0.90 * 0.80 - 1),
])
def test_the_fall_is_measured_from_the_market_top(market_data, analyzer, scenario, top, start, returns, fall):
    market_data.add("OLD", returns, start=start)

    answer = getattr(analyzer, scenario)(["OLD"], {"OLD": 1.0})

    assert answer["metrics"]["max_drawdown"] == pytest.approx(fall)
    assert answer["metrics"]["max_drawdown_data"]["peak_date"][:7] == top
    assert answer["monthly_performance"][0]["month"] == top


@pytest.mark.parametrize("scenario, sector, fall", [
    ("recession", "Financial Services", -0.35),
    ("recession", "Consumer Cyclical", -0.40),
    ("tech_crash", "Consumer Cyclical", -0.30),
    ("inflation", "Consumer Defensive", -0.15),
    ("geopolitical", "Financial Services", -0.25),
])
def test_a_made_up_scenario_uses_the_sector_names_of_the_stored_shares(market_data, portfolio_api, scenario, sector, fall):
    market_data.add("AAA", [0.01, -0.02] * 30, start="2020-01-31", sector=sector)
    market_data.add("BBB", [0.02, -0.01] * 30, start="2020-01-31", sector=sector)

    answer = portfolio_api.post("/api/v1/portfolio/hypothetical-scenario", json={
        "tickers": ["AAA", "BBB"], "weights": {"AAA": 0.5, "BBB": 0.5}, "scenario_type": scenario,
        "market_decline": -0.3, "capital": 100000}).json()

    assert sector in answer["assumptions"]["sector_impacts"]
    assert answer["sector_impact"] == {sector: fall}
    assert answer["estimated_loss"] == pytest.approx(-0.3 + fall / 2)


def test_a_made_up_scenario_that_ends_in_a_gain_puts_no_money_at_risk(market_data, portfolio_api):
    for ticker in ("AAA", "BBB"):
        market_data.add(ticker, [0.01, -0.02] * 30, start="2020-01-31", sector="Energy")

    answer = portfolio_api.post("/api/v1/portfolio/hypothetical-scenario", json={
        "tickers": ["AAA", "BBB"], "weights": {"AAA": 0.5, "BBB": 0.5}, "scenario_type": "geopolitical",
        "market_decline": -0.05, "capital": 100000}).json()

    assert answer["estimated_loss"] == pytest.approx(0.05)
    assert answer["capital_at_risk"] == 0
