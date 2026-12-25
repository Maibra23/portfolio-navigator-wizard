"""Step 1: optimization, quality score and analysis never answer
with typed in figures when a calculation fails."""
import json

import numpy as np
import pandas as pd
import pytest

API = "/api/v1/portfolio"
LOSING = [-0.03, 0.01] * 30
OTHER = [0.005, -0.025, 0.01] * 20


@pytest.fixture
def losing_market(market_data):
    market_data.add("AAA", LOSING, sector="Technology")
    market_data.add("BBB", OTHER, sector="Energy")
    return market_data


# The optimization step

def optimize(api, weights, path="triple"):
    body = {"user_tickers": list(weights), "risk_profile": "moderate", "attempt_market_exploration": False,
            "num_random_portfolios": 5, "num_frontier_points": 5}
    body.update({"user_weights": weights} if path == "triple" else {"current_portfolio_weights": weights})
    return api.post(f"{API}/optimization/{path}", json=body)


def test_optimization_shows_the_real_loss_of_the_current_portfolio(losing_market, portfolio_api):
    answer = optimize(portfolio_api, {"AAA": 0.9, "BBB": 0.1})

    assert answer.status_code == 200, answer.text
    monthly = 0.9 * np.array(LOSING) + 0.1 * np.array(OTHER)
    metrics = answer.json()["current_portfolio"]["metrics"]
    assert metrics["compound_return"] == pytest.approx(np.prod(1 + monthly) ** (12 / 60) - 1)
    assert metrics["expected_return"] == pytest.approx((1 + monthly.mean()) ** 12 - 1)


def test_optimized_figures_belong_to_the_weights_shown(losing_market, portfolio_api):
    portfolio = optimize(portfolio_api, {"AAA": 0.9, "BBB": 0.1}).json()["weights_optimized_portfolio"]["optimized_portfolio"]

    w = portfolio["weights"]
    monthly = w["AAA"] * np.array(LOSING) + w["BBB"] * np.array(OTHER)
    assert portfolio["metrics"]["risk"] == pytest.approx(monthly.std(ddof=1) * np.sqrt(12), rel=1e-3)
    assert portfolio["metrics"]["compound_return"] == pytest.approx(np.prod(1 + monthly) ** (12 / 60) - 1, rel=1e-3)


@pytest.mark.parametrize("path", ["triple", "dual"])
def test_optimization_names_a_holding_without_prices(losing_market, portfolio_api, path):
    answer = optimize(portfolio_api, {"AAA": 0.3, "BBB": 0.3, "GONE": 0.4}, path)

    assert answer.status_code == 422, answer.text
    assert "GONE" in answer.json()["detail"]


def test_quality_scores_and_simulation_are_part_of_the_answer(losing_market, portfolio_api):
    comparison = optimize(portfolio_api, {"AAA": 0.9, "BBB": 0.1}).json()["comparison"]

    assert comparison["quality_scores"]["current"]["composite_score"] < 60
    assert comparison["monte_carlo"]["current"]["statistics"]["mean"] < 0


# Quality score

def test_quality_score_uses_the_real_losses():
    from utils.port_analytics import PortfolioAnalytics

    returns = pd.Series(LOSING)
    average = (1 + returns.mean()) ** 12 - 1
    below = np.minimum(returns - 0.038 / 12, 0)
    downside = np.sqrt((below ** 2).mean()) * np.sqrt(12)

    score = PortfolioAnalytics().calculate_quality_score("moderate", 60.0, returns)

    assert score["factor_breakdown"]["sortino_ratio"]["raw_value"] == pytest.approx(
        (average - 0.038) / downside, abs=1e-3)


@pytest.mark.parametrize("returns", [None, pd.Series([0.01] * 3)])
def test_quality_score_without_history_is_an_error_not_fifty(returns):
    from utils.port_analytics import PortfolioAnalytics

    with pytest.raises(ValueError):
        PortfolioAnalytics().calculate_quality_score("moderate", 60.0, returns)


# Analysis addresses

@pytest.mark.parametrize("call", [
    lambda api, a: api.get(f"{API}/analytics/performance-attribution", params={"allocations": json.dumps(a)}),
    lambda api, a: api.get(f"{API}/analytics/risk-decomposition", params={"allocations": json.dumps(a)}),
    lambda api, a: api.post(f"{API}/monitor/performance-tracking", json={"portfolio_snapshot": {"allocations": a}}),
    lambda api, a: api.post(f"{API}/optimize/risk-parity", json={"tickers": [x["symbol"] for x in a]}),
    lambda api, a: api.post(f"{API}/optimize/mean-variance", json={"tickers": [x["symbol"] for x in a]}),
])
def test_analysis_names_a_missing_holding(losing_market, portfolio_api, call):
    allocations = [{"symbol": s, "allocation": w} for s, w in (("AAA", 30), ("BBB", 30), ("GONE", 40))]
    answer = call(portfolio_api, allocations)

    assert answer.status_code == 422, answer.text
    assert "GONE" in answer.json()["detail"]


def test_performance_tracking_does_not_depend_on_the_share_price(market_data, portfolio_api):
    market_data.add("CHEAP", [0.0] * 24, price=10.0)
    market_data.add("DEAR", [-0.02] * 24, price=1000.0)
    allocations = [{"symbol": "CHEAP", "allocation": 50}, {"symbol": "DEAR", "allocation": 50}]

    answer = portfolio_api.post(f"{API}/monitor/performance-tracking",
                                json={"portfolio_snapshot": {"allocations": allocations}})

    # Rebalanced every month: half of the fall
    assert answer.json()["performance_metrics"]["total_return_pct"] == pytest.approx(
        (0.99 ** 24 - 1) * 100, abs=0.01)
