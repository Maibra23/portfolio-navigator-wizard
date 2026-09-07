"""The portfolio risk floor of each profile must be physically reachable.

``quality_risk_range`` is applied to *portfolio* risk (post-diversification),
but each profile also constrains the *individual stock* volatility it may draw
from via ``volatility_range``. Those two are not independent:

    portfolio_vol = s * sqrt(1/n + (1 - 1/n) * rho)   <=  s        (rho <= 1)

A diversified portfolio's volatility is at most the weighted-average volatility
of its constituents, and strictly below it whenever correlation is under 1. So a
risk floor set above the volatility band the stocks are drawn from is
unreachable: the generator produces portfolios, the storage validator rejects
them all, ``store_portfolio_bucket`` returns False, and the bucket stays empty.

That is exactly what happened to ``very-conservative`` in production
(``available: false``, ``portfolio_count: 0``) and what was already noticed and
patched for ``very-aggressive``:

    'quality_risk_range': (0.20, 0.70),  # Lowered floor: diversification
                                         # reduces portfolio risk below stock vol
"""

import math

import pytest

from utils.risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG

PROFILES = sorted(UNIFIED_RISK_PROFILE_CONFIG)

# Typical equity cross-correlation. Well above the 0.0-0.3 range real diversified
# equity baskets show, so this is a generous (easy to satisfy) assumption.
TYPICAL_CORRELATION = 0.5

# The storage validator accepts violations up to 2 percentage points.
VALIDATOR_TOLERANCE = 0.02


def portfolio_volatility(stock_vol: float, n_stocks: int, correlation: float) -> float:
    """Volatility of n equally-weighted stocks with equal vol and uniform correlation."""
    return stock_vol * math.sqrt(1 / n_stocks + (1 - 1 / n_stocks) * correlation)


@pytest.mark.parametrize("profile", PROFILES)
def test_risk_floor_is_below_the_stock_volatility_midpoint(profile):
    """A portfolio of *average* stocks for the profile must be able to clear the floor.

    Necessary (not sufficient) condition: since diversification only pushes
    portfolio risk below the average constituent volatility, a floor above that
    average can never be met.
    """
    config = UNIFIED_RISK_PROFILE_CONFIG[profile]
    vol_low, vol_high = config["volatility_range"]
    risk_floor, _ = config["quality_risk_range"]

    midpoint = (vol_low + vol_high) / 2

    assert risk_floor <= midpoint, (
        f"{profile}: risk floor {risk_floor:.1%} exceeds the midpoint "
        f"{midpoint:.1%} of its own stock volatility band "
        f"{vol_low:.1%}-{vol_high:.1%}. No diversified portfolio can comply."
    )


@pytest.mark.parametrize("profile", PROFILES)
def test_a_realistic_diversified_portfolio_clears_the_risk_floor(profile):
    """End-to-end reachability at the profile's own stock count and a typical correlation."""
    config = UNIFIED_RISK_PROFILE_CONFIG[profile]
    vol_low, vol_high = config["volatility_range"]
    risk_floor, _ = config["quality_risk_range"]
    _, max_stocks = config["stock_count_range"]

    mid_vol = (vol_low + vol_high) / 2
    achievable = portfolio_volatility(mid_vol, max_stocks, TYPICAL_CORRELATION)
    effective_floor = risk_floor - VALIDATOR_TOLERANCE

    assert achievable >= effective_floor, (
        f"{profile}: a {max_stocks}-stock portfolio of {mid_vol:.1%}-vol stocks at "
        f"correlation {TYPICAL_CORRELATION} reaches only {achievable:.1%} risk, "
        f"below the effective floor {effective_floor:.1%} "
        f"(quality_risk_range floor {risk_floor:.1%} - {VALIDATOR_TOLERANCE:.0%} tolerance). "
        f"Every generated portfolio would be rejected at storage."
    )


@pytest.mark.parametrize("profile", PROFILES)
def test_risk_range_is_ordered_and_positive(profile):
    """Guard against a floor/ceiling inversion sneaking in with a future edit."""
    risk_floor, risk_ceiling = UNIFIED_RISK_PROFILE_CONFIG[profile]["quality_risk_range"]

    assert 0 < risk_floor < risk_ceiling


@pytest.mark.parametrize("profile", PROFILES)
def test_fallback_risk_sits_inside_the_quality_risk_range(profile):
    """The fallback portfolio must itself pass the validator it falls back to."""
    config = UNIFIED_RISK_PROFILE_CONFIG[profile]
    risk_floor, risk_ceiling = config["quality_risk_range"]
    fallback_risk = config["fallback_risk"]

    assert risk_floor <= fallback_risk <= risk_ceiling, (
        f"{profile}: fallback_risk {fallback_risk:.1%} is outside its own "
        f"quality_risk_range {risk_floor:.1%}-{risk_ceiling:.1%}"
    )
