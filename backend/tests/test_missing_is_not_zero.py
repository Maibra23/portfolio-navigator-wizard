"""Step 8: a figure that can not be calculated is missing. It is never shown as zero."""
import gzip
import json

import numpy as np
import pandas as pd
import pytest

API = "/api/v1/portfolio"
FALLING = [-0.02, 0.01] * 12
RETURNS = pd.Series(FALLING)
AVERAGE = (1 + RETURNS.mean()) ** 12 - 1
RISK = RETURNS.std() * np.sqrt(12)


class StoredPrices:
    """Answers like Redis for prices and company data, from the made up prices of the test."""

    def __init__(self, stub, service):
        self.values = {}
        for ticker, series in stub.series.items():
            prices = {str(day): price for day, price in series.items()}
            self.values[service._get_cache_key(ticker, "prices")] = gzip.compress(json.dumps(prices).encode())
            self.values[service._get_cache_key(ticker, "sector")] = json.dumps(
                {"sector": stub.sectors[ticker], "companyName": ticker}).encode()

    def get(self, key):
        return self.values.get(key)


@pytest.fixture
def table(market_data, monkeypatch, portfolio_api):
    from utils.redis_first_data_service import redis_first_data_service as service

    market_data.add("DOWN", FALLING)
    market_data.add("NEW", [0.05])
    stored = StoredPrices(market_data, service)
    monkeypatch.setattr(type(service), "all_tickers", property(lambda _: ["DOWN", "NEW", "GONE"]), raising=False)
    monkeypatch.setattr(service, "redis_client", stored)
    return portfolio_api


def test_the_table_of_shares_shows_the_real_average_return(table):
    row = table.get(f"{API}/ticker-table/data").json()["tickers"][0]

    assert row["annualizedReturn"] == pytest.approx(AVERAGE * 100, abs=0.01)
    assert row["annualizedReturn"] < 0
    assert row["annualizedRisk"] == pytest.approx(RISK * 100, abs=0.01)


def test_the_table_of_shares_marks_missing_figures(table):
    _, too_new, gone = table.get(f"{API}/ticker-table/data").json()["tickers"]

    assert too_new["lastPrice"] == pytest.approx(105)
    assert too_new["annualizedReturn"] is None and too_new["annualizedRisk"] is None
    assert gone["lastPrice"] is None and gone["annualizedReturn"] is None and gone["annualizedRisk"] is None


def test_the_page_with_all_tables_writes_missing(table):
    page = table.get(f"{API}/consolidated-table")

    assert page.status_code == 200
    assert page.text.count('<td class="number">missing</td>') == 5  # two for NEW, three for GONE


def test_the_enhanced_table_marks_missing_figures(table):
    answer = table.get(f"{API}/ticker-table/enhanced")

    assert answer.status_code == 200
    for row in answer.json()["tickers"]:
        assert row["lastPrice"] is None and row["annualizedReturn"] is None and row["annualizedRisk"] is None


def test_the_table_of_portfolios_marks_missing_figures(portfolio_api, monkeypatch):
    from types import SimpleNamespace
    from routers import portfolio as module

    stored = json.dumps({"name": "Without figures", "allocations": []})
    monkeypatch.setattr(module, "redis_manager", SimpleNamespace(
        PORTFOLIOS_PER_PROFILE=1, redis_client=SimpleNamespace(get=lambda key: stored)))
    rows = portfolio_api.get(f"{API}/portfolios-table/data").json()["portfolios"]

    row = next(r for r in rows if r["portfolio_name"] == "Without figures")
    assert row["expected_return"] is None and row["risk"] is None and row["diversification_score"] is None


def test_two_shares_without_risk_have_no_sharpe_ratio():
    from utils.port_analytics import PortfolioAnalytics

    still = {"annualized_return": 0.0, "risk": 0.0}
    moving = {"annualized_return": -0.10, "risk": 0.2}
    mixes = PortfolioAnalytics()._generate_portfolio_combinations(still, moving, 0.0)

    assert mixes[0]["sharpe_ratio"] is None
    assert [m["is_optimal"] for m in mixes].count(True) == 1
    assert not mixes[0]["is_optimal"]  # an unknown ratio is not the best ratio


def test_sector_figures_leave_out_shares_with_too_short_history(table, market_data, monkeypatch):
    from types import SimpleNamespace
    from routers import portfolio as module

    monkeypatch.setattr(module, "get_price_data_from_redis",
                        lambda tickers: {t: market_data.series[t] for t in tickers if t in market_data.series})
    monkeypatch.setattr(module, "_analytics_redis", lambda: SimpleNamespace(get=lambda key: '{"sector": "Technology"}'))
    monkeypatch.setattr("utils.redis_first_data_service.scan_keys",
                        lambda *args: ["sector_data:DOWN", "sector_data:NEW"])
    answer = table.get(f"{API}/sector-distribution/enhanced")

    assert answer.status_code == 200, answer.text
    sector = answer.json()["sectors"][0]
    assert sector["average_return"] == pytest.approx(AVERAGE)
    assert sector["average_risk"] == pytest.approx(RISK)


@pytest.mark.parametrize("value", [0, -100])
def test_tax_adjusted_figures_need_an_amount(portfolio_api, value):
    answer = portfolio_api.post(f"{API}/metrics/tax-adjusted", json={
        "portfolio": [{"ticker": "AAA", "allocation": 1.0}], "accountType": "ISK", "taxYear": 2026,
        "courtageClass": "medium", "portfolioValue": value, "expectedReturn": 5.0})

    assert answer.status_code == 400
    assert "above zero" in answer.json()["detail"]


def test_a_share_without_a_known_risk_is_not_called_low_risk():
    from utils.redis_first_data_service import redis_first_data_service as service

    assert service._calculate_risk_level({}) == "Unknown"
    assert service._calculate_risk_level({"annualized_volatility": 0.1}) == "Low Risk"
