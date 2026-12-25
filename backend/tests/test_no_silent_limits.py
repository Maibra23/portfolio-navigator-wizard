"""Step 4: very high (or very low) figures are shown as they are, never cut off."""
import numpy as np
import pandas as pd
import pytest

from utils.portfolio_mvo_optimizer import PortfolioMVOptimizer

API = "/api/v1/portfolio"
STRONG = [0.08, 0.06, 0.07] * 20      # above 100 % per year, Sharpe ratio far above 2.5
STEADY = [0.055, 0.065, 0.05] * 20
FLAT = [0.0] * 60


def optimizer(returns):
    frame = pd.DataFrame(returns)
    mu = ((1 + frame.mean()) ** 12 - 1).to_dict()
    sigma = (frame.cov() * 12).to_dict()
    return PortfolioMVOptimizer(lambda **_: {"mu": mu, "sigma": sigma}), mu


def triple(api, weights):
    return api.post(f"{API}/optimization/triple", json={
        "user_tickers": list(weights), "user_weights": weights, "risk_profile": "moderate",
        "attempt_market_exploration": False, "num_random_portfolios": 5, "num_frontier_points": 5})


@pytest.mark.parametrize("kind", ["max_sharpe", "min_variance"])
def test_the_optimizer_answers_with_the_real_return_and_sharpe_ratio(kind):
    service, mu = optimizer({"AAA": STRONG, "BBB": STEADY})

    result = service.optimize_portfolio(["AAA", "BBB"], optimization_type=kind)

    expected = sum(result["weights"][t] * mu[t] for t in mu)
    assert expected > 0.5
    assert result["expected_return"] == pytest.approx(expected, abs=1e-4)
    assert result["sharpe_ratio"] == pytest.approx((result["expected_return"] - 0.038) / result["risk"])
    assert result["sharpe_ratio"] > 2.5


def test_every_frontier_point_shows_the_return_of_its_own_weights():
    service, mu = optimizer({"AAA": STRONG, "BBB": STEADY})

    points = service.generate_efficient_frontier(["AAA", "BBB"], num_points=6)

    assert max(p["return"] for p in points) > 1.0
    for point in points:
        assert point["return"] == pytest.approx(sum(point["weights"][t] * mu[t] for t in mu), abs=1e-4)
        assert point["sharpe_ratio"] == pytest.approx((point["return"] - 0.038) / point["risk"])


def test_the_frontier_keeps_points_with_a_very_high_risk():
    service, _ = optimizer({"AAA": [0.9, -0.4] * 30, "BBB": STEADY})

    assert max(p["risk"] for p in service.generate_efficient_frontier(["AAA", "BBB"], num_points=6)) > 1.2


def test_the_optimization_page_receives_figures_above_the_old_limits(market_data, portfolio_api):
    market_data.add("AAA", STRONG)
    market_data.add("BBB", STEADY, sector="Energy")

    answer = triple(portfolio_api, {"AAA": 0.5, "BBB": 0.5}).json()

    monthly = 0.5 * np.array(STRONG) + 0.5 * np.array(STEADY)
    metrics = answer["current_portfolio"]["metrics"]
    assert metrics["expected_return"] == pytest.approx((1 + monthly.mean()) ** 12 - 1)
    assert metrics["sharpe_ratio"] > 2.5
    frontier = answer["weights_optimized_portfolio"]["efficient_frontier"]
    assert max(p["return"] for p in frontier) > 0.5


# A Sharpe ratio is unknown when there is no risk to divide by

def portfolio(sharpe, risk=0.2, expected=0.1):
    return {"expected_return": expected, "risk": risk, "sharpe_ratio": sharpe}


def test_an_unknown_sharpe_ratio_gives_no_difference_and_no_winner():
    from routers.portfolio import build_triple_comparison

    comparison = build_triple_comparison(portfolio(None, risk=0.0), {"metrics": portfolio(0.4)}, None)

    assert comparison["weights_vs_current"]["sharpe_difference"] is None
    assert comparison["weights_vs_current"]["risk_difference"] == pytest.approx(0.2)
    assert comparison["best_sharpe"] is None
    assert comparison["best_risk"] == "current"


def test_nothing_else_is_recommended_when_the_sharpe_ratios_can_not_be_compared():
    from routers.portfolio import decide_best_portfolio_v2

    assert decide_best_portfolio_v2(portfolio(None, risk=0.0), {"metrics": portfolio(3.0)}, None, "moderate") == "current"
    assert decide_best_portfolio_v2(portfolio(0.2), {"metrics": portfolio(None)}, None, "moderate") == "current"


def test_a_missing_figure_is_not_counted_as_zero():
    from routers.portfolio import build_triple_comparison

    with pytest.raises(KeyError):
        build_triple_comparison({}, {"metrics": portfolio(0.4)}, None)
