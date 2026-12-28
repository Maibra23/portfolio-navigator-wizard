"""The same portfolio must give the same answer in every phase of the app."""
import re
import time
from pathlib import Path

import numpy as np
import pytest

from utils.enhanced_portfolio_generator import EnhancedPortfolioGenerator
from utils.risk_profile_config import RISK_PROFILE_MAX_RISK
from utils.stress_test_analyzer import StressTestAnalyzer

API = "/api/v1/portfolio"
FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"


def test_the_market_portfolio_does_not_depend_on_the_clock(market_data, portfolio_api, monkeypatch):
    draw = np.random.default_rng(7)
    for i in range(40):
        returns = draw.normal(0.012, 0.04, 80)
        market_data.add(f"T{i:02}", returns)
        yearly = {"annualized_return": float((1 + returns.mean()) ** 12 - 1), "risk": float(returns.std() * 12 ** 0.5)}
        market_data.metrics[f"T{i:02}"] = {**yearly, "expected_return": yearly["annualized_return"],
                                           "volatility": yearly["risk"], "data_points": 80, "data_quality": "good"}
    weights = {"T00": 0.4, "T01": 0.3, "T02": 0.3}
    now = time.time()
    answers = []
    for hours in range(4):
        monkeypatch.setattr(time, "time", lambda hours=hours: now + hours * 3601)
        answer = portfolio_api.post(f"{API}/optimization/triple", json={
            "user_tickers": list(weights), "user_weights": weights, "risk_profile": "moderate",
            "num_random_portfolios": 5, "num_frontier_points": 5}).json()
        answers.append(answer["market_optimized_portfolio"]["optimized_portfolio"]["weights"])

    assert answers[0]
    assert all(answer == answers[0] for answer in answers)


def test_a_portfolio_above_its_old_top_gets_no_recovery_projection():
    values = [1.0, 0.8, 0.9, 1.1, 1.4, 1.8, 2.3]
    dates = [f"2020-{m:02}-01" for m in range(1, 8)]
    analyzer = StressTestAnalyzer.__new__(StressTestAnalyzer)

    above = analyzer.calculate_enhanced_trajectory_projections(values, dates, peak_value=1.0)
    below = analyzer.calculate_enhanced_trajectory_projections(values, dates, peak_value=3.0)

    assert above["trajectory_data"] == []
    assert above["moderate_months"] is None
    assert len(below["trajectory_data"]) == 24


def test_the_weights_of_three_equal_shares_add_up_to_100(monkeypatch):
    from utils.dynamic_weighting_system import DynamicWeightingSystem
    monkeypatch.setattr(DynamicWeightingSystem, "calculate_optimal_weights",
                        lambda self, stocks, *a, **k: ([1 / 3] * 3, {"success": True}))
    generator = EnhancedPortfolioGenerator.__new__(EnhancedPortfolioGenerator)

    result = generator._try_weight_optimization([{"symbol": s} for s in "ABC"], [], "moderate", {}, 0.1)

    assert sum(a["allocation"] for a in result) == pytest.approx(100, abs=1e-9)


def test_the_pages_use_the_same_risk_limits_as_the_optimizer():
    source = (FRONTEND / "lib" / "riskLimits.ts").read_text(encoding="utf-8")
    shown = {name: float(value) for name, value in re.findall(r'"?([a-z-]+)"?: (0\.\d+)', source)}
    assert shown == RISK_PROFILE_MAX_RISK
