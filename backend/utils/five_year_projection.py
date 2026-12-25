#!/usr/bin/env python3
"""
Five year portfolio projection with Swedish tax and transaction costs.

A Monte Carlo simulation (see monte_carlo_projection.py) with percentile bands. When a part of
the calculation fails there is no projection, only an error.
"""

import hashlib
from typing import Any, Dict, List, Optional

from .monte_carlo_projection import monte_carlo_projector
from .shock_scenarios import get_scenario, list_scenarios
from .swedish_tax_rates import assumption_text

YEARS = 5


def run_five_year_projection(
    initial_capital: float,
    weights: Dict[str, float],
    expected_return: float,
    risk: float,
    account_type: str,
    tax_year: int,
    courtage_class: str,
    rebalancing_frequency: str = "quarterly",
    shock_scenario: Optional[str] = None,
    num_simulations: int = 5000,
    seed: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Project the portfolio value over five years after tax and costs.

    The simulation is seeded from its inputs (unless a seed is given), so the app, the PDF and the
    CSV export get identical numbers for the same portfolio and settings.

    Args:
        initial_capital: Amount invested (SEK).
        weights: Ticker to weight (fractions that sum to 1).
        expected_return: AVERAGE yearly return (0.08 is 8 %). Not the compound return.
        risk: Yearly volatility (0.15 is 15 %).
        account_type: "ISK", "KF", or "AF".
        tax_year: The first year. Later years use their own rates, or the latest confirmed ones.
        courtage_class: Avanza courtage class.
        rebalancing_frequency: "monthly", "quarterly", "semi-annual", "annual".
        shock_scenario: Name of a scenario in shock_scenarios.py.
        num_simulations: Number of simulated paths.

    Raises:
        ValueError: when a figure is missing or impossible, or the year or scenario is unknown.

    Returns:
        years, optimistic (75th percentile), base (median) and pessimistic (25th percentile) per year,
        confidence_bands per month, monthly_points, probability_loss, statistics and parameters.
        tax_assumption says which years use rates that are not confirmed yet.
    """
    tax_assumption = assumption_text(tax_year)
    shock = None
    if shock_scenario:
        shock = get_scenario(shock_scenario)
        if shock is None:
            raise ValueError(f"Unknown shock scenario: {shock_scenario}")
    if seed is None:
        seed = projection_seed(initial_capital, weights, expected_return, risk, account_type,
                               tax_year, courtage_class, rebalancing_frequency, num_simulations)

    result = monte_carlo_projector.simulate_paths_with_tax_drag(
        initial_capital=initial_capital,
        annual_expected_return=expected_return,
        annual_volatility=risk,
        account_type=account_type,
        tax_year=tax_year,
        courtage_class=courtage_class,
        weights=weights,
        rebalancing_frequency=rebalancing_frequency,
        years=YEARS,
        num_simulations=num_simulations,
        seed=seed,
        shock=shock,
    )

    bands = {name: [round(v, 2) for v in path] for name, path in result["percentiles"].items()}
    parameters = result["parameters"]
    return {
        "years": list(range(YEARS + 1)),
        "optimistic": bands["p75"][::12],
        "base": bands["p50"][::12],
        "pessimistic": bands["p25"][::12],
        "confidence_bands": bands,
        "monthly_points": [round(t, 3) for t in result["time_points"]],
        "probability_loss": round(result["probability_loss"], 1),
        "probability_loss_20pct": round(result["probability_loss_20pct"], 1),
        "seed": seed,
        "setup_cost": parameters["setup_cost"],
        "af_value_basis": parameters["af_value_basis"],
        "shock_scenario": shock_scenario,
        "statistics": {
            "mean_final": round(result["statistics"]["mean_final"], 2),
            "median_final": round(result["statistics"]["median_final"], 2),
            "p5_final": bands["p5"][-1],
            "p95_final": bands["p95"][-1],
        },
        "parameters": {
            "expected_return": expected_return,
            "risk": risk,
            "account_type": account_type,
            "num_simulations": num_simulations,
            "rebalancing_frequency": rebalancing_frequency,
        },
        "tax_assumption": tax_assumption,
    }


def projection_seed(initial_capital, weights, expected_return, risk, account_type, tax_year,
                    courtage_class, rebalancing_frequency, num_simulations) -> int:
    """Stable 32-bit seed derived from the projection inputs (same inputs -> same numbers).

    The shock scenario is left out, so the same draws are used with and without a shock and the
    difference between the two is the shock alone.
    """
    key = "|".join([
        str(initial_capital),
        ",".join(f"{k}:{v}" for k, v in sorted(weights.items())),
        str(expected_return), str(risk),
        str(account_type).upper(), str(tax_year), str(courtage_class).lower(),
        str(rebalancing_frequency), str(num_simulations),
    ])
    return int(hashlib.sha256(key.encode("utf-8")).hexdigest()[:8], 16)


def get_projection_scenarios() -> List[Dict[str, Any]]:
    """Get available shock scenarios for projection."""
    return list_scenarios()
