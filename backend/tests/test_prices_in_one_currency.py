"""Prices are stored in US dollars. A missing exchange rate is never replaced by a guess,
and the reports say which currency the figures are in."""
import pandas as pd
import pytest

from utils.fx_fetcher import FXRateFetcher
from utils.report_model import build_report_model

MONTHS = pd.date_range("2020-01-31", periods=24, freq="ME")
PRICES = pd.Series([100.0] * 24, index=MONTHS)


def with_rates(monkeypatch, rates):
    monkeypatch.setattr(FXRateFetcher, "get_fx_rates", lambda *args, **kwargs: rates)
    return FXRateFetcher()


def test_without_exchange_rates_there_is_no_converted_price(monkeypatch):
    with pytest.raises(ValueError, match="SEK"):
        with_rates(monkeypatch, {}).convert_series(PRICES, "SEK")


def test_months_before_the_first_exchange_rate_are_left_out(monkeypatch):
    # A rate of 1.0 in their place would look like a fall of 90 % when the real rates start
    converted = with_rates(monkeypatch, {"2020-06-30": 0.1}).convert_series(PRICES, "SEK")

    assert converted.index[0] == pd.Timestamp("2020-06-30")
    assert converted.tolist() == pytest.approx([10.0] * 19)


def test_a_share_without_exchange_rates_is_not_stored(monkeypatch):
    from unittest.mock import MagicMock
    from utils import enhanced_data_fetcher as module

    with_rates(monkeypatch, {})
    fetcher = module.EnhancedDataFetcher.__new__(module.EnhancedDataFetcher)
    fetcher.r = MagicMock()

    assert fetcher._save_to_cache("VOLV-B.ST", {"prices": PRICES.copy(), "sector": {}}) is False
    fetcher.r.setex.assert_not_called()


def test_the_report_says_that_the_figures_are_in_dollars():
    model = build_report_model({
        "portfolio": [{"ticker": "VOLV-B.ST", "allocation": 0.5}, {"ticker": "AAPL", "allocation": 0.5}],
        "portfolioValue": 100_000, "accountType": "ISK", "taxYear": 2026, "courtageClass": "start",
        "metrics": {"expectedReturn": 0.06, "compoundReturn": 0.05, "risk": 0.1}})
    methodology = dict(model["methodology"])

    assert "converted to US dollars" in methodology["Data"]
    assert "converted to SEK" not in methodology["Data"]
    assert "SEK returns" not in methodology["Stress tests"]
    assert any("US dollars" in risk for risk in model["key_risks"])


def test_the_closing_price_of_a_month_uses_the_exchange_rate_at_its_end(monkeypatch):
    # Yahoo dates the last price of a month on the first of that month
    prices = pd.Series([100.0, 100.0], index=pd.to_datetime(["2008-10-01", "2008-11-01"]))
    rates = {"2008-10-01": 0.145, "2008-10-31": 0.128, "2008-11-03": 0.129, "2008-11-28": 0.123}

    assert with_rates(monkeypatch, rates).convert_series(prices, "SEK").tolist() == pytest.approx([12.8, 12.3])


def test_exchange_rates_are_fetched_to_the_end_of_the_last_month(monkeypatch):
    asked = []
    monkeypatch.setattr(FXRateFetcher, "get_fx_rates", lambda self, *args: asked.append(args) or {"2020-01-31": 0.1})
    FXRateFetcher().convert_series(pd.Series([1.0], index=pd.to_datetime(["2020-01-01"])), "SEK")

    assert asked == [("SEK", "2020-01-01", "2020-01-31")]


class FakeYahoo:
    """Monthly prices in kronor as Yahoo sends them, to and including the current month."""
    asset_profile = quote_type = summary_detail = {}

    def __init__(self, ticker):
        self.ticker = ticker

    def history(self, start, **_):
        months = pd.date_range(end=pd.Timestamp.now().normalize().replace(day=1), periods=40, freq="MS")
        months = months[months >= start]
        index = pd.MultiIndex.from_product([[self.ticker], [m.date() for m in months]])
        return pd.DataFrame({"close": [100.0 + i % 3 for i in range(len(months))]}, index=index)


class MemoryStore(dict):
    """The three Redis commands that the fetcher needs."""

    def __bool__(self):
        return True

    def setex(self, key, seconds, value):
        self[key] = value

    def exists(self, key):
        return key in self


@pytest.fixture
def fetcher(monkeypatch):
    from utils import enhanced_data_fetcher as module

    monkeypatch.setattr(module, "YQTicker", FakeYahoo)
    monkeypatch.setattr(module, "REQUEST_DELAY", (0, 0))
    monkeypatch.setattr(module.EnhancedDataFetcher, "_get_random_delay", lambda self: 0)
    monkeypatch.setattr(module.EnhancedDataFetcher, "all_tickers", ["VOLV-B.ST"], raising=False)
    made = module.EnhancedDataFetcher.__new__(module.EnhancedDataFetcher)
    made.r = MemoryStore()
    made.last_reset_date, made.daily_requests = None, 0
    made.stats = module.defaultdict(int, errors=module.defaultdict(int))
    return made


def test_an_unfinished_month_is_not_counted_as_a_month(monkeypatch, fetcher):
    with_rates(monkeypatch, {"2000-01-31": 0.1})
    fetcher._fetch_single_ticker_with_retry("VOLV-B.ST")

    last = fetcher._load_from_cache("VOLV-B.ST").index[-1]
    assert last.strftime("%Y-%m") == (pd.Timestamp.now().to_period("M") - 1).strftime("%Y-%m")


def test_the_monthly_refresh_does_not_convert_the_old_months_again(monkeypatch, fetcher):
    from utils import enhanced_data_fetcher as module

    with_rates(monkeypatch, {"2000-01-31": 0.1})
    fetcher._fetch_single_ticker_with_retry("VOLV-B.ST")
    whole = fetcher._load_from_cache("VOLV-B.ST")
    stored = {str(d): float(p) for d, p in whole.iloc[:-2].items()}
    fetcher._validate_and_cache_price_data("VOLV-B.ST", stored)
    monkeypatch.setattr(module, "END_DATE", module.END_DATE - module.timedelta(days=70))

    fetcher.smart_monthly_refresh()

    assert fetcher._load_from_cache("VOLV-B.ST").tolist() == pytest.approx(whole.tolist())


def test_a_share_that_could_not_be_converted_is_not_returned(monkeypatch, fetcher):
    with_rates(monkeypatch, {})
    monkeypatch.setattr("utils.enhanced_data_fetcher.RETRY_DELAY", 0)

    assert fetcher._fetch_single_ticker_with_retry("VOLV-B.ST") is None


def test_the_report_says_that_dividends_are_not_in_the_returns():
    model = build_report_model({
        "portfolio": [{"ticker": "PFE", "allocation": 0.5}, {"ticker": "AAPL", "allocation": 0.5}],
        "portfolioValue": 100_000, "accountType": "ISK", "taxYear": 2026, "courtageClass": "start",
        "metrics": {"expectedReturn": 0.06, "compoundReturn": 0.05, "risk": 0.1}})

    assert "Dividends are not included" in dict(model["methodology"])["Data"]


def test_a_known_sector_is_kept_when_yahoo_refuses_to_answer(monkeypatch, fetcher):
    with_rates(monkeypatch, {"2000-01-31": 0.1})
    known = {"sector": "Industrials", "companyName": "AB Volvo"}
    fetcher._save_to_cache("VOLV-B.ST", {"sector": known})

    # Yahoo's answer when it refuses
    monkeypatch.setattr(FakeYahoo, "asset_profile", {"VOLV-B.ST": "Invalid Crumb"})
    data = fetcher._fetch_single_ticker_with_retry("VOLV-B.ST", force_fetch=True)

    assert fetcher._load_from_cache("VOLV-B.ST", "sector") == known
    assert data["sector"] == known


def test_a_share_that_is_no_longer_traded_is_not_stored(monkeypatch, fetcher):
    with_rates(monkeypatch, {"2000-01-31": 0.1})
    monkeypatch.setattr("utils.enhanced_data_fetcher.RETRY_DELAY", 0)
    history = FakeYahoo.history
    monkeypatch.setattr(FakeYahoo, "history", lambda self, start, **_: history(self, start).iloc[:-8])

    assert fetcher._fetch_single_ticker_with_retry("VOLV-B.ST") is None
    assert len(fetcher.r) == 0
