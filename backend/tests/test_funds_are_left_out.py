"""Funds (ETFs and similar) are not used anywhere, companies with a fund-like name are."""
import gzip
import json

import numpy as np
import pandas as pd
import pytest

import routers.portfolio as portfolio
from utils.portfolio_stock_selector import PortfolioStockSelector
from utils.redis_first_data_service import is_fund
from utils.return_metrics import summarize_returns
from utils.strategy_portfolio_optimizer import StrategyPortfolioOptimizer

COMPANIES = {
    "CPT": ("Camden Property Trust", "Real Estate"),
    "NTRS": ("Northern Trust Corporation", "Financial Services"),
    "JUP.L": ("Jupiter Fund Management Plc", "Financial Services"),
    "NAMELESS": ("Company Without Details", "Unknown"),
}
FUNDS = {
    "SPY": ("SPDR S&P 500 ETF Trust", "Unknown"),
    "IWM": ("iShares Russell 2000 ETF", None),
    "VFIAX": ("Vanguard 500 Index Fund", ""),
}


def details(name, sector):
    return {"companyName": name, "sector": sector, "industry": "Test", "country": "Test"}


class StoredData:
    """The few Redis commands the lists are built with, on data kept in memory."""

    def __init__(self):
        self.data = {}
        rng = np.random.default_rng(3)
        for i, (ticker, about) in enumerate({**COMPANIES, **FUNDS}.items()):
            prices = 100 * np.cumprod(1 + 0.01 + 0.04 * rng.normal(size=120))
            dates = [f"{2015 + m // 12}-{m % 12 + 1:02d}-28" for m in range(120)]
            self.data[f"ticker_data:prices:{ticker}"] = json.dumps(dict(zip(dates, prices))).encode()
            self.data[f"ticker_data:sector:{ticker}"] = json.dumps(details(*about)).encode()
            metrics = summarize_returns(pd.Series(prices).pct_change().dropna())
            self.data[f"ticker_data:metrics:{ticker}"] = json.dumps(metrics).encode()

    def pipeline(self, **_):
        return Pipeline(self.data)


class Pipeline:
    def __init__(self, data):
        self.data, self.answers = data, []

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def get(self, key):
        self.answers.append(self.data.get(key))

    def exists(self, key):
        self.answers.append(key in self.data)

    def execute(self):
        answers, self.answers = self.answers, []
        return answers


@pytest.mark.parametrize("about", FUNDS.values())
def test_a_fund_is_recognised(about):
    assert is_fund(details(*about))


@pytest.mark.parametrize("about", COMPANIES.values())
def test_a_company_is_not_taken_for_a_fund(about):
    assert not is_fund(details(*about))


def test_missing_details_are_not_taken_for_a_fund():
    assert not is_fund(None)
    assert not is_fund({})


@pytest.fixture
def stored(monkeypatch):
    from utils.redis_first_data_service import redis_first_data_service as service

    monkeypatch.setattr(service, "redis_client", StoredData())
    monkeypatch.setattr(service, "_ticker_list", list(COMPANIES) + list(FUNDS))
    for index in ("_search_index", "_name_prefix_index", "_sector_index"):
        monkeypatch.setattr(service, index, {}, raising=False)
    return service


def test_the_search_does_not_find_funds(stored):
    stored.build_search_index()

    assert set(stored._search_index) == set(COMPANIES)


def test_funds_are_not_eligible_for_the_optimisation(stored):
    eligible, _ = portfolio._compute_eligible_tickers_internal(
        stored.all_tickers, min_data_points=36, filter_negative_returns=False)

    assert {t["ticker"] for t in eligible} == set(COMPANIES)


def test_the_strategy_portfolios_do_not_use_funds(stored):
    optimizer = StrategyPortfolioOptimizer.__new__(StrategyPortfolioOptimizer)
    optimizer.data_service = stored

    assert {s["ticker"] for s in optimizer._get_stocks_from_redis_only()} == set(COMPANIES)


def test_the_suggestions_use_companies_with_a_fund_like_name_but_no_funds(stored):
    selector = PortfolioStockSelector(stored)
    # Unlike the other lists, the suggestions are built from zipped prices
    for key in [k for k in stored.redis_client.data if ":prices:" in k]:
        stored.redis_client.data[key] = gzip.compress(stored.redis_client.data[key])

    stocks = selector._process_ticker_batch_optimized(stored.all_tickers, 0)

    assert {"CPT", "NTRS", "JUP.L"} <= {s["ticker"] for s in stocks}
    assert not set(FUNDS) & {s["ticker"] for s in stocks}
