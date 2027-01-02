"""
Monte Carlo projection of a portfolio over several years.

The value follows geometric Brownian motion. For one month:

    S(t + dt) = S(t) * exp((mu - 0.5 * sigma^2) * dt + sigma * sqrt(dt) * Z),  Z ~ N(0, 1)

mu is ln(1 + r), where r is the AVERAGE yearly return. The average of all outcomes after n years
is then exactly S * (1 + r)^n, the same as ordinary compounding. The middle outcome is lower,
because of the term 0.5 * sigma^2: a fall of 50 % needs a rise of 100 % to recover.

With a limited number of paths the average is off by chance, and more so at high risk. Every path
therefore has a mirror image, and there are 20,000 of them. The average of a projection then stays
within 2 % of ordinary compounding up to a risk of about 40 %, and the middle outcome before tax
and costs is exact.

Do not use the compound yearly return as r. It is already reduced by the ups and downs, so they
would be counted twice.

Tax and costs are taken from every simulated path. A calculation that fails raises an error.
There are no substitute results.
"""

import math
from typing import Any, Dict, Optional

import numpy as np

from .return_metrics import checked_risk, log_growth
from .swedish_tax_calculator import SwedishTaxCalculator
from .swedish_tax_rates import rate_year
from .transaction_cost_calculator import AvanzaCourtageCalculator

PERCENTILES = (5, 10, 25, 50, 75, 90, 95)
NUM_SIMULATIONS = 20_000


def mirrored_normals(seed: Optional[int], paths: int, steps: int) -> np.ndarray:
    """
    Standard normal draws, one row per path. The second half is the first half with the opposite
    sign, so good and bad luck weigh the same. The same seed gives the same draws.
    """
    # A local generator never touches the global state of numpy
    half = np.random.default_rng(seed).standard_normal(((paths + 1) // 2, steps))
    return np.concatenate([half, -half])[:paths]


class MonteCarloProjector:
    """Simulates portfolio values month by month."""

    def __init__(self):
        self.tax_calc = SwedishTaxCalculator()
        self.cost_calc = AvanzaCourtageCalculator()

    def simulate_paths(
        self,
        initial_capital: float,
        annual_expected_return: float,
        annual_volatility: float,
        years: int = 5,
        num_simulations: int = NUM_SIMULATIONS,
        monthly_steps: bool = True,
        seed: Optional[int] = None,
        shock: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Simulate values before tax and costs.

        Args:
            initial_capital: Amount invested, above zero
            annual_expected_return: Average yearly return (0.08 is 8 %)
            annual_volatility: Yearly risk (0.15 is 15 %)
            years: Number of years
            num_simulations: Number of simulated paths
            monthly_steps: Monthly steps, otherwise yearly
            seed: The same seed gives the same paths
            shock: Optional period with other figures, see shock_scenarios.py

        Raises:
            ValueError: when a figure is missing or impossible

        Returns:
            time_points, percentiles (p5 to p95), mean_path, probability_loss,
            probability_loss_20pct, statistics and parameters
        """
        steps = 12 if monthly_steps else 1
        paths = self._draw(initial_capital, annual_expected_return, annual_volatility, years,
                           num_simulations, steps, seed, shock)
        return self._summary(paths, initial_capital, steps, {
            'annual_expected_return': annual_expected_return,
            'annual_volatility': annual_volatility,
            'years': years,
            'num_simulations': num_simulations,
        })

    def simulate_paths_with_tax_drag(
        self,
        initial_capital: float,
        annual_expected_return: float,
        annual_volatility: float,
        account_type: str,
        tax_year: int,
        courtage_class: str,
        weights: Dict[str, float],
        rebalancing_frequency: str = "quarterly",
        years: int = 5,
        num_simulations: int = NUM_SIMULATIONS,
        seed: Optional[int] = None,
        shock: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Simulate values after Swedish tax and trading costs.

        The buying cost is deducted at the start. Rebalancing costs, and for ISK and KF the yearly
        standard tax, are deducted at the end of each year. AF values are shown as if everything is
        sold at that date, with tax on the gain above what was paid, buying cost included.

        Args:
            account_type: "ISK", "KF" or "AF"
            tax_year: The first year. Later years use their own rates, or the latest confirmed ones
            courtage_class: Avanza courtage class
            weights: Ticker to weight, fractions that sum to 1
            rebalancing_frequency: "monthly", "quarterly", "semi-annual" or "annual"
            The rest as in simulate_paths
        """
        account = account_type.upper()
        paths = self._draw(initial_capital, annual_expected_return, annual_volatility, years,
                           num_simulations, 12, seed, shock)

        positions = [{"ticker": t, "value": initial_capital * w} for t, w in weights.items() if w > 0]
        setup_cost = float(self.cost_calc.estimate_setup_cost(positions, courtage_class)["total_setup_cost"])
        paths *= max(0.0, initial_capital - setup_cost) / initial_capital

        for year in range(1, years + 1):
            month = year * 12
            value = paths[:, month]
            drag = self.cost_calc.rebalancing_costs(value, weights, courtage_class, rebalancing_frequency)
            if account != "AF":
                drag = drag + self.tax_calc.isk_tax(value, rate_year(tax_year + year - 1))
            kept = np.maximum(0.0, value - drag) / value
            paths[:, month:] *= kept[:, None]

        if account == "AF":
            paths -= self.tax_calc.AF_CAPITAL_GAINS_TAX_RATE * np.maximum(0.0, paths - initial_capital)

        return self._summary(paths, initial_capital, 12, {
            'annual_expected_return': annual_expected_return,
            'annual_volatility': annual_volatility,
            'years': years,
            'num_simulations': num_simulations,
            'setup_cost': round(setup_cost, 2),
            'af_value_basis': 'after_tax_if_sold' if account == 'AF' else None,
            'account_type': account_type,
            'tax_year': tax_year,
            'courtage_class': courtage_class,
            'rebalancing_frequency': rebalancing_frequency,
        })

    @staticmethod
    def _draw(capital: float, average_return: float, risk: float, years: int, num_simulations: int,
              steps_per_year: int, seed: Optional[int], shock: Optional[Dict[str, Any]]) -> np.ndarray:
        """Simulated values, one row per path and one column per step, with the start in column 0."""
        if capital is None or not math.isfinite(capital) or capital <= 0:
            raise ValueError("The amount invested must be above zero")
        steps = years * steps_per_year
        growth = np.full(steps, log_growth(average_return))
        sigma = np.full(steps, checked_risk(risk))
        if shock:
            start = shock["year_of_shock"] * steps_per_year
            period = slice(start, start + round(shock["duration_months"] / 12 * steps_per_year))
            growth[period] = log_growth(average_return + shock["return_modifier"])
            sigma[period] = risk * shock["volatility_modifier"]

        dt = 1.0 / steps_per_year
        shocks = mirrored_normals(seed, num_simulations, steps)
        log_returns = (growth - 0.5 * sigma ** 2) * dt + sigma * math.sqrt(dt) * shocks
        paths = np.empty((num_simulations, steps + 1))
        paths[:, 0] = capital
        paths[:, 1:] = capital * np.exp(np.cumsum(log_returns, axis=1))
        return paths

    @staticmethod
    def _summary(paths: np.ndarray, capital: float, steps_per_year: int, parameters: Dict[str, Any]) -> Dict[str, Any]:
        final = paths[:, -1]
        percentiles = np.percentile(paths, PERCENTILES, axis=0)
        return {
            'time_points': [i / steps_per_year for i in range(paths.shape[1])],
            'percentiles': {f'p{p}': path.tolist() for p, path in zip(PERCENTILES, percentiles)},
            'mean_path': paths.mean(axis=0).tolist(),
            'probability_loss': float(np.mean(final < capital) * 100),
            'probability_loss_20pct': float(np.mean(final < 0.8 * capital) * 100),
            'statistics': {
                'mean_final': float(final.mean()),
                'median_final': float(np.median(final)),
                'std_final': float(final.std()),
                'min_final': float(final.min()),
                'max_final': float(final.max()),
            },
            'parameters': parameters,
        }


# Module-level instance for convenience
monte_carlo_projector = MonteCarloProjector()
