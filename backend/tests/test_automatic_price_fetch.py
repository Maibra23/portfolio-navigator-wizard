"""Prices are downloaded automatically, unless AUTOMATIC_PRICE_FETCH=false."""
import threading

import pytest

from utils.enhanced_data_fetcher import EnhancedDataFetcher
from utils.redis_startup import automatic_price_fetch_enabled


class EmptyRedis:
    def scan_iter(self, *_, **__):
        return iter(())

    def scan(self, *_, **__):
        return 0, []

    def get(self, _):
        return None


@pytest.fixture
def fetcher(monkeypatch):
    """The real fetcher on an empty Redis. It notes a download instead of making one."""
    asked = []
    one = EnhancedDataFetcher.__new__(EnhancedDataFetcher)
    one.r, one.all_tickers, one.stats, one.asked = EmptyRedis(), ["AAPL"], {"cached": 0}, asked
    monkeypatch.setattr(one, "_load_from_cache", lambda *_: None, raising=False)
    monkeypatch.setattr(one, "_fetch_single_ticker_with_retry", lambda t, **_: asked.append(t), raising=False)
    monkeypatch.setattr(one, "fetch_all_data", lambda *_, **__: asked.append("all"), raising=False)
    monkeypatch.setattr(one, "get_statistics", lambda: {"successful": 0, "failed": 0}, raising=False)
    monkeypatch.setattr(threading.Thread, "start", lambda thread: thread.run())
    return one


@pytest.mark.parametrize("value,expected", [
    (None, True), ("", True), ("true", True), ("false", False), (" FALSE ", False), ("0", False), ("off", False),
])
def test_the_switch_is_on_unless_it_says_false(monkeypatch, value, expected):
    monkeypatch.delenv("AUTOMATIC_PRICE_FETCH", raising=False)
    if value is not None:
        monkeypatch.setenv("AUTOMATIC_PRICE_FETCH", value)

    assert automatic_price_fetch_enabled() is expected


@pytest.mark.parametrize("switch,downloads", [("false", []), ("true", ["all"])])
def test_an_empty_redis_starts_a_download_only_when_allowed(monkeypatch, fetcher, switch, downloads):
    monkeypatch.setenv("AUTOMATIC_PRICE_FETCH", switch)

    fetcher._auto_warm_cache()

    assert fetcher.asked == downloads


@pytest.mark.parametrize("switch,downloads", [("false", []), ("true", ["AAPL"])])
def test_a_missing_price_is_downloaded_only_when_allowed(monkeypatch, fetcher, switch, downloads):
    # The live setting, which used to be enough to start a download
    monkeypatch.setenv("MANUAL_REGENERATION_REQUIRED", "false")
    monkeypatch.setenv("AUTOMATIC_PRICE_FETCH", switch)

    assert fetcher.get_ticker_data("AAPL") is None
    assert fetcher.asked == downloads


@pytest.mark.parametrize("switch,downloads", [("false", []), ("true", ["OLD"])])
def test_changing_weights_downloads_only_when_allowed(monkeypatch, market_data, portfolio_api, switch, downloads):
    from utils.redis_first_data_service import redis_first_data_service as service

    asked = []
    monkeypatch.setenv("AUTOMATIC_PRICE_FETCH", switch)
    monkeypatch.setattr(service, "tickers_needing_refresh", lambda tickers: tickers)
    monkeypatch.setattr(service, "smart_refresh_tickers", asked.extend)
    market_data.add("OLD", [0.01, -0.02, 0.03] * 20)

    answer = portfolio_api.post("/api/v1/portfolio/calculate-metrics", json={
        "allocations": [{"symbol": "OLD", "allocation": 100}], "riskProfile": "moderate"})

    assert answer.status_code == 200, answer.text  # stored prices are still used
    assert asked == downloads


@pytest.mark.parametrize("switch,downloads", [("false", []), ("true", ["YOUNG"])])
def test_the_stress_test_downloads_only_when_allowed(monkeypatch, market_data, switch, downloads):
    from utils.redis_first_data_service import redis_first_data_service as service
    from utils.stress_test_analyzer import StressTestAnalyzer

    asked = []

    class Fetcher:
        def refresh_specific_tickers(self, tickers):
            asked.extend(tickers)

    monkeypatch.setenv("AUTOMATIC_PRICE_FETCH", switch)
    monkeypatch.setattr(type(service), "enhanced_data_fetcher", property(lambda _: Fetcher()))
    monkeypatch.setattr(StressTestAnalyzer, "_older_prices_asked_for", {}, raising=False)
    monkeypatch.setattr(StressTestAnalyzer, "_portfolio_value_cache", {}, raising=False)
    market_data.add("OLD", [0.01, -0.02] * 60, start="2007-01-31")
    market_data.add("YOUNG", [0.01] * 24, start="2024-01-31")

    result = StressTestAnalyzer().analyze_2008_crisis_scenario(["OLD", "YOUNG"], {"OLD": 0.5, "YOUNG": 0.5})

    assert asked == downloads
    assert result["missing_tickers"] == ["YOUNG"]  # still named, and the rest still calculated
    assert result["metrics"] is not None
