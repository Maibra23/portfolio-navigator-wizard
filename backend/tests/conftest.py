"""
Pytest configuration for backend tests.
Handles graceful skipping when app dependencies (Redis, etc.) are unavailable.
"""

import pytest
import sys
import os

# Add backend to path for imports
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# A test run never downloads prices by itself
os.environ["AUTOMATIC_PRICE_FETCH"] = "false"


def pytest_configure(config):
    """Register custom markers."""
    config.addinivalue_line(
        "markers", "requires_app: mark test as requiring full app (skip if unavailable)"
    )


@pytest.fixture(scope="session")
def app_available():
    """Check if the FastAPI app can be imported (requires Redis, etc.)."""
    try:
        from main import app
        return True
    except Exception:
        return False


@pytest.fixture
def test_client(app_available):
    """Provide a TestClient, skipping if app is unavailable."""
    if not app_available:
        pytest.skip("App not available (missing Redis or dependencies)")

    from fastapi.testclient import TestClient
    from main import app
    return TestClient(app)


class MarketDataStub:
    """Made up monthly prices served in place of Redis and Yahoo Finance.

    Only the source of the prices is replaced. Every calculation under test is
    the real one.
    """

    def __init__(self):
        self.series = {}
        self.metrics = {}
        self.sectors = {}

    def add(self, ticker, monthly_returns, start="2019-01-31", sector="Technology", price=100.0):
        import pandas as pd

        prices = [price]
        for monthly in monthly_returns:
            prices.append(prices[-1] * (1 + monthly))
        index = pd.date_range(start=start, periods=len(prices), freq="ME")
        self.series[ticker] = pd.Series(prices, index=index)
        self.sectors[ticker] = sector
        return self.series[ticker]

    def get_monthly_data(self, ticker):
        series = self.series.get(ticker)
        if series is None:
            return None
        return {
            "prices": series.tolist(),
            "dates": [d.strftime("%Y-%m-%d") for d in series.index],
            "ticker": ticker,
            "sector": self.sectors[ticker],
            "industry": "Test",
            "company_name": ticker,
        }

    def get_cached_metrics(self, ticker):
        return self.metrics.get(ticker)

    def get_ticker_info(self, ticker):
        if ticker not in self.series:
            return None
        return {"ticker": ticker, "sector": self.sectors[ticker]}

    def load_from_cache(self, ticker, data_type="prices"):
        if data_type == "prices":
            return self.series.get(ticker)
        if data_type == "metrics":
            return self.metrics.get(ticker)
        if data_type == "sector" and ticker in self.sectors:
            return {"sector": self.sectors[ticker], "companyName": ticker}
        return None

    def stored_monthly_returns(self, tickers):
        import pandas as pd

        table = pd.DataFrame({t: self.series[t] for t in tickers if t in self.series})
        if table.empty:
            return table
        table.index = table.index.to_period("M")
        return table / table.shift(1) - 1


@pytest.fixture
def market_data(monkeypatch):
    """Serve made up prices to the whole backend, with no Redis and no network."""
    from routers import portfolio
    from utils.redis_first_data_service import redis_first_data_service as service

    stub = MarketDataStub()
    monkeypatch.setattr(portfolio, "_stored_monthly_returns", stub.stored_monthly_returns)
    monkeypatch.setattr(service, "get_monthly_data", stub.get_monthly_data)
    monkeypatch.setattr(service, "get_cached_metrics", stub.get_cached_metrics)
    monkeypatch.setattr(service, "get_ticker_info", stub.get_ticker_info)
    monkeypatch.setattr(service, "_load_from_cache", stub.load_from_cache)
    monkeypatch.setattr(service, "_is_cached", lambda t, k="prices": stub.load_from_cache(t, k) is not None)
    monkeypatch.setattr(service, "tickers_needing_refresh", lambda tickers: [])
    monkeypatch.setattr(service, "_has_cached_monthly_data", lambda t: t in stub.series)
    monkeypatch.setattr(service, "redis_client", None)
    # No test may fetch prices from the internet
    monkeypatch.setattr(type(service), "enhanced_data_fetcher", property(lambda _: None))
    monkeypatch.setattr(type(service), "all_tickers", property(lambda _: list(stub.series)), raising=False)
    return stub


@pytest.fixture
def portfolio_api():
    """A test client with the real portfolio routes only, so no Redis is needed."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from middleware.rate_limiting import limiter
    from routers.portfolio import router

    app = FastAPI()
    app.state.limiter = limiter
    limiter.enabled = False
    app.include_router(router, prefix="/api/v1/portfolio")
    yield TestClient(app)
    limiter.enabled = True
