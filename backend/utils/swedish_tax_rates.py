"""Confirmed Swedish tax rates, read from config/swedish_tax_rates.json.

To add a year: take the rates from skatteverket.se, fill in the source and the check date, and copy the
file to frontend/src/data/swedishTaxRates.json. Never add a year that Skatteverket has not confirmed.
"""

import json
from pathlib import Path
from typing import Any, Dict

RATES: Dict[str, Any] = json.loads(
    (Path(__file__).resolve().parent.parent / "config" / "swedish_tax_rates.json").read_text(encoding="utf-8")
)
CHECKED_ON: str = RATES["checked_on"]
CAPITAL_TAX_RATE: float = RATES["capital_tax_rate"]
FUND_STANDARD_INCOME_RATE: float = RATES["fund_standard_income_rate"]
ISK_KF_RATES: Dict[int, Dict[str, Any]] = {int(year): rates for year, rates in RATES["isk_kf"].items()}
LATEST_YEAR: int = max(ISK_KF_RATES)


def rates_for_year(year: int) -> Dict[str, Any]:
    """The confirmed ISK and KF rates of one year, or a ValueError that names the years that exist."""
    if year not in ISK_KF_RATES:
        years = ", ".join(str(y) for y in sorted(ISK_KF_RATES))
        raise ValueError(
            f"There are no tax rates confirmed by Skatteverket for {year} in this app. Available years: {years}."
        )
    return ISK_KF_RATES[year]


def rate_year(year: int) -> int:
    """The year whose rates a projection uses: the year itself, or the latest confirmed one."""
    return min(year, LATEST_YEAR)


def assumption_text(start_year: int, years: int = 5) -> str:
    """Says which years of a projection use rates that are not confirmed yet."""
    rates_for_year(start_year)
    last = start_year + years - 1
    confirmed = f"Skatteverket has confirmed the tax rates to and including {LATEST_YEAR}."
    if last <= LATEST_YEAR:
        return confirmed
    first = LATEST_YEAR + 1
    period = str(first) if first == last else f"{first} to {last}"
    return f"{confirmed} For {period} the projection assumes the same rates as in {LATEST_YEAR}."
