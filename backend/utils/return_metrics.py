"""
Return and risk figures from monthly prices.

Every figure is either calculated from real prices or reported as missing with
MissingMarketDataError. There are no default values in this module.

Two different returns are used in the app and must not be confused:

* Average yearly return: (1 + average monthly return) ** 12 - 1. It describes a
  typical year and is what mean variance optimization and Monte Carlo need.
  It can be positive even when money was lost.
* Compound yearly return: the yearly growth that takes the first value to the
  last one. This is what the money really did, so it is the main figure shown.
"""
from typing import Any, Dict, Iterable, List, Optional

import numpy as np
import pandas as pd

MONTHS_PER_YEAR = 12
MIN_MONTHS = 12  # A yearly figure needs at least one year of monthly returns


class MissingMarketDataError(ValueError):
    """A figure can not be calculated because prices are missing."""

    def __init__(self, tickers: Iterable[str], reason: str = "no price history"):
        self.tickers: List[str] = list(tickers)
        self.reason = reason
        super().__init__(
            f"The figures can not be calculated for {', '.join(self.tickers)}: {reason}."
        )


def average_yearly_return(returns: pd.Series) -> float:
    """Typical year: the average monthly return repeated twelve times."""
    return float((1 + returns.mean()) ** MONTHS_PER_YEAR - 1)


def compound_yearly_return(returns: pd.Series) -> float:
    """What the money did: yearly growth from the first value to the last."""
    growth = float(np.prod(1 + np.asarray(returns, dtype=float)))
    return float(growth ** (MONTHS_PER_YEAR / len(returns)) - 1)


def yearly_risk(returns: pd.Series) -> float:
    """Standard deviation of monthly returns, scaled to one year."""
    return float(returns.std() * np.sqrt(MONTHS_PER_YEAR))


def log_growth(average_return: float) -> float:
    """ln(1 + r): the continuous yearly growth that gives the average return r after one year."""
    if average_return is None or not np.isfinite(average_return) or average_return <= -1:
        raise ValueError("The average yearly return must be a number above minus 100 percent")
    return float(np.log1p(average_return))


def checked_risk(risk: float) -> float:
    """The yearly risk, or a ValueError when it is missing or negative."""
    if risk is None or not np.isfinite(risk) or risk < 0:
        raise ValueError("The yearly risk must be a number that is zero or higher")
    return float(risk)


def max_drawdown(returns: pd.Series) -> float:
    """Largest fall from an earlier top, as a negative number. The start counts as a top."""
    value = np.concatenate([[1.0], np.cumprod(1 + np.asarray(returns, dtype=float))])
    top = np.maximum.accumulate(value)
    return float((value / top - 1).min())


def sharpe_ratio(yearly_return: float, risk: float, risk_free_rate: float) -> Optional[float]:
    """Return above the risk free rate per unit of risk. None when there is no risk to divide by."""
    if not risk > 0:
        return None
    return float((yearly_return - risk_free_rate) / risk)


# Above these levels the history is unusually good. The figure is still shown as it is.
UNUSUAL_RETURN = 0.50
UNUSUAL_SHARPE = 2.5
HISTORY_WARNING = (
    "These figures are calculated from past prices and are shown without any limit. "
    "History says little about the future, and results this high rarely last."
)


def unusual_figures(metrics: Dict[str, Any]) -> List[str]:
    """Which figures are so high that the user needs a warning beside them."""
    found = []
    returns = {"average": metrics["expected_return"], "compound": metrics.get("compound_return")}
    for name, value in returns.items():
        if value is not None and value > UNUSUAL_RETURN:
            found.append(f"The {name} yearly return is {value * 100:.1f} percent")
    if metrics["sharpe_ratio"] is not None and metrics["sharpe_ratio"] > UNUSUAL_SHARPE:
        found.append(f"The Sharpe ratio is {metrics['sharpe_ratio']:.2f}")
    return found


def returns_from_prices(prices: Iterable[float]) -> pd.Series:
    """Monthly returns for one asset from a plain list of monthly prices."""
    series = pd.Series(list(prices), dtype=float)
    series = series[np.isfinite(series) & (series > 0)]
    return series.pct_change().dropna()


def prices_by_month(ticker: str, data: Optional[Dict[str, Any]]) -> pd.Series:
    """Prices with one value per calendar month. Raises MissingMarketDataError without usable prices."""
    prices = (data or {}).get("prices")
    dates = (data or {}).get("dates")
    if prices is None or dates is None or len(prices) == 0 or len(prices) != len(dates):
        raise MissingMarketDataError([ticker])
    series = pd.Series(np.asarray(prices, dtype=float), index=pd.to_datetime(list(dates)))
    series = series[np.isfinite(series) & (series > 0)].sort_index()
    if series.empty:
        raise MissingMarketDataError([ticker])
    series.index = series.index.to_period("M")
    return series[~series.index.duplicated(keep="last")]


def aligned_monthly_returns(data_by_ticker: Dict[str, Optional[Dict[str, Any]]]) -> pd.DataFrame:
    """Monthly returns for the months that every ticker has in common.

    Args:
        data_by_ticker: ticker to {'prices': [...], 'dates': [...]}

    Raises:
        MissingMarketDataError: names every ticker without usable prices.
    """
    series, missing, short = {}, [], []
    for ticker, data in data_by_ticker.items():
        try:
            series[ticker] = prices_by_month(ticker, data)
        except MissingMarketDataError:
            missing.append(ticker)
            continue
        if len(series[ticker]) <= MIN_MONTHS:
            short.append(ticker)
    if missing:
        raise MissingMarketDataError(missing)
    if short:
        raise MissingMarketDataError(short, f"fewer than {MIN_MONTHS} months of prices")
    if not series:
        raise ValueError("The portfolio has no holdings")

    prices = pd.concat(series, axis=1, join="inner").sort_index()
    returns = prices.pct_change()
    # A gap in the calendar would otherwise count several months as one
    position = pd.Series(prices.index.year * 12 + prices.index.month, index=prices.index)
    returns = returns[position.diff() == 1]
    if len(returns) < MIN_MONTHS:
        raise MissingMarketDataError(
            series, f"the holdings share fewer than {MIN_MONTHS} months of prices"
        )
    return returns


def summarize_returns(returns: pd.Series) -> Dict[str, Any]:
    """All return and risk figures for one series of monthly returns."""
    if len(returns) < MIN_MONTHS:
        raise ValueError(f"At least {MIN_MONTHS} months of returns are needed")
    return {
        "expected_return": average_yearly_return(returns),
        "compound_return": compound_yearly_return(returns),
        "risk": yearly_risk(returns),
        "max_drawdown": max_drawdown(returns),
        "data_points": int(len(returns)),
    }


def cached_average_return(metrics: Optional[Dict[str, Any]]) -> Optional[float]:
    """Average yearly return as a decimal from the cached figures of one stock.

    The cache holds 'expected_return' as a decimal (0.13) and the older
    'annualized_return' in percent (13.0). Guessing the unit from the size of the
    number is wrong: 0.8 percent would be read as 80 percent.
    """
    if not metrics:
        return None
    if metrics.get("expected_return") is not None:
        value = float(metrics["expected_return"])
    elif metrics.get("annualized_return") is not None:
        value = float(metrics["annualized_return"]) / 100.0
    else:
        return None
    return value if np.isfinite(value) else None
