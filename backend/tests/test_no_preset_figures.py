"""Step 1: every place that shows return and risk uses the real figures.

Each address below used to answer with typed in values such as 10 percent
return and 15 percent risk when data was missing or the return was negative.
"""
import asyncio
import json

import numpy as np
import pytest

LOSING = [-0.03, 0.01] * 30
API = "/api/v1/portfolio"


@pytest.fixture
def losing_market(market_data):
    market_data.add("AAA", LOSING, sector="Technology")
    market_data.add("BBB", [0.005, -0.025] * 30, sector="Energy")
    return market_data


def scatter(selected, recommendations=(), index=0):
    from routers.portfolio import ScatterDataRequest, build_scatter_data

    request = ScatterDataRequest(
        selectedPortfolio=[{"symbol": s, "allocation": w} for s, w in selected.items()],
        allRecommendations=list(recommendations),
        selectedPortfolioIndex=index,
        riskProfile="moderate",
    )
    return asyncio.run(build_scatter_data(request))


# The risk and return chart

def test_chart_shows_losing_stocks_as_losing(losing_market):
    losing_market.metrics["AAA"] = {"annualized_return": -11.4, "expected_return": -0.114, "risk": 0.07}
    answer = scatter({"AAA": 50, "BBB": 50})

    by_symbol = {p.symbol: p for p in answer.tickerPoints}
    true_value = np.prod(1 + np.array(LOSING)) ** (12 / 60) - 1
    assert by_symbol["AAA"].returnValue == pytest.approx(true_value)
    assert answer.points[0].returnValue < 0


def test_chart_marks_a_stock_without_prices_as_missing(losing_market):
    recommendation = {"portfolio": [{"symbol": "GONE", "allocation": 100}], "compoundReturn": 0.05, "risk": 0.1}
    answer = scatter({"AAA": 50, "BBB": 50}, [{}, recommendation])

    point = next(p for p in answer.tickerPoints if p.symbol == "GONE")
    assert point.returnValue is None
    assert point.risk is None
    assert any("GONE" in warning for warning in answer.warnings)


def test_chart_names_the_holding_that_blocks_the_portfolio_figure(losing_market):
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as error:
        scatter({"AAA": 50, "GONE": 50})
    assert error.value.status_code == 422
    assert "GONE" in error.value.detail


# The what if tool

def what_if(portfolio_api, **extra):
    body = {"tickers": ["AAA", "BBB"], "weights": {"AAA": 0.5, "BBB": 0.5}, "volatility_multiplier": 1.0,
            "return_adjustment": 0.0, "time_horizon_months": 12, "capital": 100000}
    return portfolio_api.post(f"{API}/what-if-scenario", json={**body, **extra})


def test_what_if_starts_from_the_portfolio_and_not_from_twelve_percent(losing_market, portfolio_api):
    answer = what_if(portfolio_api)

    assert answer.status_code == 200
    monthly = 0.5 * np.array(LOSING) + 0.5 * np.array([0.005, -0.025] * 30)
    metrics = answer.json()["metrics"]
    assert metrics["baseline_expected_return"] == pytest.approx((1 + monthly.mean()) ** 12 - 1)
    assert metrics["baseline_volatility"] == pytest.approx(monthly.std(ddof=1) * np.sqrt(12))


@pytest.mark.parametrize("extra", [{}, {"scenario_type": "recession", "market_decline": -0.3}])
def test_what_if_without_prices_is_a_clear_error(market_data, portfolio_api, extra):
    answer = what_if(portfolio_api, **extra)

    assert answer.status_code == 422
    assert "AAA" in answer.json()["detail"]


# Two assets and the short lesson

def test_two_asset_comparison_shows_a_loss(losing_market, portfolio_api):
    answer = portfolio_api.get(f"{API}/two-asset-analysis", params={"ticker1": "AAA", "ticker2": "BBB"})

    assert answer.status_code == 200
    assert answer.json()["asset1_stats"]["annualized_return"] < 0


def test_two_asset_comparison_without_prices_is_a_clear_error(losing_market, portfolio_api):
    answer = portfolio_api.get(f"{API}/two-asset-analysis", params={"ticker1": "AAA", "ticker2": "GONE"})

    assert 400 <= answer.status_code < 500
    assert "GONE" in answer.json()["detail"]


# Recommendations

def test_example_portfolios_without_prices_are_an_error_not_ten_percent(market_data, portfolio_api):
    answer = portfolio_api.get(f"{API}/recommendations/moderate")

    assert answer.status_code == 503


def test_example_portfolios_show_a_loss(market_data, portfolio_api):
    for ticker in ("AAPL", "MSFT", "GOOGL", "AMZN"):
        market_data.add(ticker, LOSING)

    answer = portfolio_api.get(f"{API}/recommendations/moderate")

    assert answer.status_code == 200
    assert answer.json()[0]["expectedReturn"] < 0
    assert answer.json()[0]["compoundReturn"] < 0


def test_created_portfolio_uses_real_prices(losing_market, portfolio_api):
    answer = portfolio_api.post(f"{API}/", json={
        "riskProfile": "aggressive", "capital": 100000,
        "selectedStocks": [{"symbol": "AAA", "allocation": 50}, {"symbol": "BBB", "allocation": 50}],
    })

    assert answer.status_code == 200
    assert answer.json()["expectedReturn"] < 0


# Strategy portfolios

def strategy_metrics(weights):
    from utils.redis_first_data_service import redis_first_data_service
    from utils.strategy_portfolio_optimizer import StrategyPortfolioOptimizer

    optimizer = StrategyPortfolioOptimizer(redis_first_data_service, None)
    allocations = [{"symbol": s, "allocation": w, "sector": "Technology"} for s, w in weights.items()]
    return optimizer._calculate_strategy_portfolio_metrics(allocations, "return")


def test_strategy_portfolio_counts_its_losing_half(market_data):
    # Plus 10 percent and minus 30 percent, half each, was shown as plus 10 percent.
    market_data.add("UP", [1.10 ** (1 / 12) - 1] * 60)
    market_data.add("DOWN", [0.70 ** (1 / 12) - 1] * 60)

    assert strategy_metrics({"UP": 0.5, "DOWN": 0.5})["expected_return"] < -0.09


def test_strategy_portfolio_return_is_not_cut_at_ninety_percent(market_data):
    market_data.add("AAA", [0.07] * 60)

    assert strategy_metrics({"AAA": 1.0})["expected_return"] == pytest.approx(1.07 ** 12 - 1)


def test_strategy_portfolio_without_prices_is_an_error(market_data):
    from utils.return_metrics import MissingMarketDataError

    with pytest.raises(MissingMarketDataError):
        strategy_metrics({"GONE": 1.0})


@pytest.mark.parametrize("cached,expected", [
    ({"annualized_return": 0.8}, 0.008),
    ({"annualized_return": -12.0}, -0.12),
    ({"annualized_return": 120.0, "expected_return": 1.2}, 1.2),
    ({}, None),
])
def test_cached_return_is_read_in_the_right_unit(cached, expected):
    from utils.return_metrics import cached_average_return

    value = cached_average_return(cached)
    assert value is None if expected is None else value == pytest.approx(expected)


def test_cached_figures_from_the_old_formula_are_not_read():
    """Portfolios stored before the correction hold preset figures, so the keys must differ."""
    import inspect
    from utils import enhanced_portfolio_generator, redis_portfolio_manager, strategy_portfolio_optimizer
    from utils import portfolio_cache_keys as keys

    assert keys.portfolio_bucket("moderate") != "portfolio_bucket:moderate"
    assert keys.top_pick("moderate") != "portfolio:top_pick:moderate"
    assert keys.strategy_pure("risk") != "strategy_portfolios:pure:risk"
    for module in (enhanced_portfolio_generator, redis_portfolio_manager, strategy_portfolio_optimizer):
        source = inspect.getsource(module)
        assert 'f"portfolio_bucket:{' not in source
        assert 'f"strategy_portfolios:p' not in source


# The list of stocks that the market optimization chooses from

def eligible(**extra):
    from routers.portfolio import _get_eligible_tickers_internal

    answer = _get_eligible_tickers_internal(min_data_points=36, filter_negative_returns=False,
                                            use_cache=False, **extra)
    return {t["ticker"]: t for t in answer["eligible_tickers"]}


def test_eligible_stock_with_8_percent_is_not_listed_with_800_percent(market_data):
    market_data.add("AAA", [0.02, -0.007] * 30)
    market_data.metrics["AAA"] = {"annualized_return": 8.0, "risk": 0.15, "data_points": 60}

    assert eligible()["AAA"]["expected_return"] == pytest.approx(0.08)


def test_eligible_stock_keeps_its_worst_and_best_months(market_data):
    returns = [0.30, -0.05] * 20  # More than 10 percent a month used to switch to another formula
    market_data.add("AAA", returns)

    assert eligible()["AAA"]["expected_return"] == pytest.approx((1 + np.mean(returns)) ** 12 - 1, abs=1e-3)
