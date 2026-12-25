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
