"""Step 1: portfolio figures are the real ones, or there is a clear error.

Before the correction a losing portfolio was answered with a preset gain of
9 to 38 percent, depending on the risk profile.
"""
import numpy as np
import pytest

from utils.port_analytics import PortfolioAnalytics

LOSING_A = [-0.03, 0.01] * 30
LOSING_B = [0.005, -0.025] * 30
PROFILES = [None, "very-conservative", "conservative", "moderate", "aggressive", "very-aggressive"]


def holdings(**weights):
    return {"allocations": [{"symbol": s, "allocation": w, "sector": "Technology"} for s, w in weights.items()]}


def metrics(portfolio, profile=None):
    return PortfolioAnalytics().calculate_real_portfolio_metrics(portfolio, risk_profile=profile)


def missing_data_error():
    try:
        from utils.return_metrics import MissingMarketDataError
    except ImportError:
        pytest.fail("there is no error type for missing market data")

    return MissingMarketDataError


@pytest.mark.parametrize("profile", PROFILES)
def test_losing_portfolio_shows_its_loss_for_every_risk_profile(market_data, profile):
    market_data.add("AAA", LOSING_A)
    market_data.add("BBB", LOSING_B)

    result = metrics(holdings(AAA=50, BBB=50), profile)

    monthly = 0.5 * np.array(LOSING_A) + 0.5 * np.array(LOSING_B)
    assert result["expected_return"] == pytest.approx((1 + monthly.mean()) ** 12 - 1)
    assert result["expected_return"] < -0.11


def test_compound_return_shows_the_loss_that_the_average_hides(market_data):
    # 100 kr becomes 90 kr for every pair of months, yet the average month is plus 5 percent.
    market_data.add("AAA", [0.50, -0.40] * 30)

    result = metrics(holdings(AAA=100))

    assert result["expected_return"] == pytest.approx(1.05 ** 12 - 1)
    assert result["compound_return"] == pytest.approx(0.9 ** 6 - 1)


def test_missing_holding_is_an_error_that_names_it(market_data):
    market_data.add("AAA", [0.01] * 60)

    with pytest.raises(missing_data_error()) as error:
        metrics(holdings(AAA=30, BBB=70))

    assert error.value.tickers == ["BBB"]
    assert "BBB" in str(error.value)
    assert "AAA" not in str(error.value)


def test_empty_portfolio_is_an_error(market_data):
    with pytest.raises(ValueError):
        metrics({"allocations": []})


def test_less_than_a_year_of_prices_is_an_error(market_data):
    market_data.add("NEW", [0.10] * 5)

    with pytest.raises(missing_data_error()) as error:
        metrics(holdings(NEW=100))

    assert error.value.tickers == ["NEW"]


def test_holdings_without_a_common_period_are_an_error(market_data):
    market_data.add("OLD", [0.01] * 24, start="2005-01-31")
    market_data.add("NEW", [0.01] * 24, start="2020-01-31")

    with pytest.raises(missing_data_error()):
        metrics(holdings(OLD=50, NEW=50))


def test_small_cached_return_is_not_shown_a_hundred_times_too_large(market_data):
    # The cache stores 0.8 percent as 0.8, which was read as 80 percent.
    monthly = 1.008 ** (1 / 12) - 1
    market_data.add("AAA", [monthly] * 60)
    market_data.metrics["AAA"] = {"annualized_return": 0.8, "expected_return": 0.008, "risk": 0.1}

    assert metrics(holdings(AAA=100))["expected_return"] == pytest.approx(0.008)


def test_return_above_one_hundred_percent_is_not_divided_by_a_hundred(market_data):
    market_data.add("AAA", [0.08] * 60)

    assert metrics(holdings(AAA=100))["expected_return"] == pytest.approx(1.08 ** 12 - 1)


def test_two_identical_holdings_have_the_risk_of_one(market_data):
    moves = [0.03, -0.01] * 30
    market_data.add("AAA", moves)
    market_data.add("BBB", moves)

    single = np.std(moves, ddof=1) * np.sqrt(12)
    assert metrics(holdings(AAA=50, BBB=50))["risk"] == pytest.approx(single)


def test_drawdown_is_measured_even_when_metrics_are_cached(market_data):
    market_data.add("AAA", [0.01] * 12 + [-0.50] + [0.01] * 12)
    market_data.metrics["AAA"] = {"annualized_return": 5.0, "expected_return": 0.05, "risk": 0.2}

    assert metrics(holdings(AAA=100))["max_drawdown"] == pytest.approx(-0.50)


def test_months_are_matched_by_date_not_by_position(market_data):
    # BBB has a longer history. Only the months that both share may be compared.
    shared = [0.04, -0.02, 0.01, 0.03, -0.05, 0.02] * 4
    market_data.add("AAA", shared, start="2020-01-31")
    market_data.add("BBB", [0.20, -0.20] * 6 + shared, start="2019-01-31")

    single = np.std(shared, ddof=1) * np.sqrt(12)
    assert metrics(holdings(AAA=50, BBB=50))["risk"] == pytest.approx(single)


def test_calculate_metrics_address_returns_the_loss(market_data, portfolio_api):
    market_data.add("AAA", LOSING_A)
    market_data.add("BBB", LOSING_B)

    answer = portfolio_api.post("/api/v1/portfolio/calculate-metrics", json={
        "riskProfile": "moderate",
        "allocations": [{"symbol": "AAA", "allocation": 50}, {"symbol": "BBB", "allocation": 50}],
    })

    assert answer.status_code == 200
    assert answer.json()["expectedReturn"] < -0.11
    assert answer.json()["compoundReturn"] < -0.11


def test_calculate_metrics_address_explains_what_is_missing(market_data, portfolio_api):
    market_data.add("AAA", [0.01] * 60)

    answer = portfolio_api.post("/api/v1/portfolio/calculate-metrics", json={
        "riskProfile": "moderate",
        "allocations": [{"symbol": "AAA", "allocation": 50}, {"symbol": "BBB", "allocation": 50}],
    })

    assert answer.status_code == 422
    assert "BBB" in answer.json()["detail"]
