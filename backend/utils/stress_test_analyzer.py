"""
Stress test analyzer — historical crisis scenarios and recovery metrics.

Uses cached monthly prices (source: Yahoo Finance via Redis). Scenarios include COVID-19
(Feb–Apr 2020) and 2008 crisis (Sep 2008–Mar 2010). Computes peak, trough, recovery
(100% of pre-crisis peak), volatility over period; portfolio value = sum(weight * price / first price)
over shared months, bought at the start and held. Full methodology: docs/DATA_SOURCES_AND_METHODOLOGY.md (Section 4.9).
"""

import pandas as pd
import numpy as np
from typing import Dict, List, Tuple, Optional, Any
from collections import defaultdict
from datetime import datetime
import logging
from .redis_first_data_service import redis_first_data_service
from .redis_startup import automatic_price_fetch_enabled
from .return_metrics import MissingMarketDataError, average_yearly_return, prices_by_month, yearly_risk

logger = logging.getLogger(__name__)

class StressTestAnalyzer:
    """
    Analyzes portfolio resilience during historical market stress scenarios
    """
    
    # First stored date per share when older prices were last asked for, shared by all analyzers
    _older_prices_asked_for: Dict[str, str] = {}

    def __init__(self):
        self.data_service = redis_first_data_service
        # Cache for portfolio value calculations to avoid redundant computations
        self._portfolio_value_cache = {}
    
    def detect_peaks_and_troughs(
        self,
        portfolio_values: List[float],
        dates: List[str],
        crisis_start_date: Optional[str] = None,
        crisis_end_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Detect peaks and troughs in portfolio value series.

        This helper is used in multiple contexts:
        - For crisis analysis, we want a **pre-crisis peak** and **crisis trough**
        - For generic usage, we fall back to the simple global peak/trough logic

        Args:
            portfolio_values: List of portfolio values (normalized, starting at 1.0)
            dates: List of date strings corresponding to values (format: 'YYYY-MM-DD')
            crisis_start_date: Optional crisis start date to anchor the peak
            crisis_end_date: Optional crisis end date to bound the trough search

        Returns:
            Dict with peak, trough, recovery_peak, all_peaks, all_troughs
        """
        try:
            if len(portfolio_values) == 0 or len(dates) == 0:
                return {
                    'peak': None,
                    'trough': None,
                    'recovery_peak': None,
                    'all_peaks': [],
                    'all_troughs': []
                }

            values_array = np.array(portfolio_values)

            # --- Determine analysis window for crisis-aware mode ---
            if crisis_start_date is not None or crisis_end_date is not None:
                # Parse dates once
                parsed_dates = [datetime.strptime(d, '%Y-%m-%d') for d in dates]

                if crisis_start_date is not None:
                    crisis_start_dt = datetime.strptime(crisis_start_date, '%Y-%m-%d')
                    start_idx_candidates = [
                        i for i, dt in enumerate(parsed_dates) if dt >= crisis_start_dt
                    ]
                    start_idx = start_idx_candidates[0] if start_idx_candidates else 0
                else:
                    start_idx = 0

                if crisis_end_date is not None:
                    crisis_end_dt = datetime.strptime(crisis_end_date, '%Y-%m-%d')
                    end_idx_candidates = [
                        i for i, dt in enumerate(parsed_dates) if dt <= crisis_end_dt
                    ]
                    end_idx = end_idx_candidates[-1] if end_idx_candidates else len(values_array) - 1
                else:
                    end_idx = len(values_array) - 1

                # Ensure valid window
                if start_idx >= len(values_array):
                    start_idx = 0
                if end_idx < start_idx:
                    end_idx = len(values_array) - 1

                # The largest fall that ends during the crisis. The top may be before the crisis or inside it.
                until_end = values_array[:end_idx + 1]
                falls = until_end / np.maximum.accumulate(until_end) - 1
                trough_idx = start_idx + int(np.argmin(falls[start_idx:]))
                peak_idx = int(np.argmax(until_end[:trough_idx + 1]))
                peak, trough = (
                    {'value': float(values_array[i]), 'date': dates[i], 'index': i} for i in (peak_idx, trough_idx)
                )
            else:
                # --- Generic global peak / post-peak trough (legacy behaviour) ---
                peak_idx = int(np.argmax(values_array))
                peak = {
                    'value': float(values_array[peak_idx]),
                    'date': dates[peak_idx],
                    'index': peak_idx
                }

                if peak_idx < len(values_array) - 1:
                    post_peak_values = values_array[peak_idx + 1:]
                    if len(post_peak_values) > 0:
                        trough_relative_idx = int(np.argmin(post_peak_values))
                        trough_idx = peak_idx + 1 + trough_relative_idx
                    else:
                        trough_idx = peak_idx
                else:
                    trough_idx = peak_idx

                trough = {
                    'value': float(values_array[trough_idx]),
                    'date': dates[trough_idx],
                    'index': trough_idx
                }

            # Find recovery peak (maximum value after trough) - post-recovery peak
            recovery_peak = None
            if trough['index'] < len(values_array) - 1:
                post_trough_values = values_array[trough['index'] + 1:]
                if len(post_trough_values) > 0:
                    recovery_relative_idx = int(np.argmax(post_trough_values))
                    recovery_idx = trough['index'] + 1 + recovery_relative_idx
                    recovery_value = float(values_array[recovery_idx])
                    # Only consider it recovery if it's at least 95% of peak value
                    if recovery_value >= peak['value'] * 0.95:
                        recovery_peak = {
                            'value': recovery_value,
                            'date': dates[recovery_idx],
                            'index': recovery_idx
                        }

            # Detect local peaks and troughs using simple neighbour comparison
            all_peaks: List[Dict[str, Any]] = []
            all_troughs: List[Dict[str, Any]] = []

            for i in range(1, len(values_array) - 1):
                if values_array[i] > values_array[i - 1] and values_array[i] > values_array[i + 1]:
                    all_peaks.append({
                        'value': float(values_array[i]),
                        'date': dates[i],
                        'index': i,
                    })

                if values_array[i] < values_array[i - 1] and values_array[i] < values_array[i + 1]:
                    all_troughs.append({
                        'value': float(values_array[i]),
                        'date': dates[i],
                        'index': i,
                    })

            return {
                'peak': peak,
                'trough': trough,
                'recovery_peak': recovery_peak,
                'all_peaks': all_peaks,
                'all_troughs': all_troughs,
            }
        except Exception as e:
            logger.error(f"❌ Error detecting peaks and troughs: {e}")
            raise
    
    def calculate_portfolio_values_over_period(
        self,
        tickers: List[str],
        weights: Dict[str, float],
        start_date: str,
        end_date: str,
        include_recovery: bool = True,
        use_cache: bool = True
    ) -> Dict[str, Any]:
        """
        Value of the portfolio month by month, bought at the start and then held.

        Each holding grows from its own first price, so a high share price does not
        weigh more than a low one. A holding without prices from the first to the last
        month is left out and named. Its development is unknown and is never assumed.

        Args:
            tickers: List of ticker symbols
            weights: Dict mapping ticker to weight
            start_date, end_date: 'YYYY-MM-DD'
            include_recovery: If True, extend end_date by 6 months

        Returns:
            Dict with
            - dates: first day of each month
            - values: portfolio value, 1.0 in the first month
            - monthly_returns: one fewer than the values
            - holding_values: value per holding, 1.0 in the first month
            - missing_tickers and covered_weight: what the figures do not cover
            - data_availability: ticker to True or False
        """
        months = pd.period_range(start_date, end_date, freq='M')
        if include_recovery:
            months = pd.period_range(months[0], months[-1] + 6, freq='M')
        held = {t: float(weights.get(t, 0.0)) for t in tickers if float(weights.get(t, 0.0)) > 0}
        cache_key = (tuple(sorted(held.items())), str(months[0]), str(months[-1]))
        if use_cache and cache_key in self._portfolio_value_cache:
            return self._portfolio_value_cache[cache_key]

        prices = {}
        for ticker, data in self._monthly_data_from(list(held), start_date).items():
            try:
                series = prices_by_month(ticker, data)
            except MissingMarketDataError:
                continue
            if months[0] in series.index and months[-1] in series.index:
                prices[ticker] = series[(series.index >= months[0]) & (series.index <= months[-1])]

        missing = [t for t in held if t not in prices]
        total = sum(held.values())
        result = {
            'dates': [], 'values': [], 'monthly_returns': [], 'holding_values': {},
            'missing_tickers': missing,
            'covered_weight': sum(held[t] for t in prices) / total if total > 0 else 0.0,
            'data_availability': {t: t in prices for t in tickers},
        }
        if prices:
            # Only months where every holding has a price
            table = pd.concat(prices, axis=1, join='inner').sort_index()
            growth = table / table.iloc[0]
            covered = pd.Series({t: held[t] for t in prices})
            values = (growth * (covered / covered.sum())).sum(axis=1)
            result.update(
                dates=[f"{month}-01" for month in growth.index],
                values=values.tolist(),
                monthly_returns=values.pct_change().dropna().tolist(),
                holding_values={t: growth[t].tolist() for t in growth.columns},
            )
        self._portfolio_value_cache[cache_key] = result
        return result

    def _monthly_data_from(self, tickers: List[str], start_date: str) -> Dict[str, Optional[Dict[str, Any]]]:
        """Monthly prices per ticker, fetching older history once when the saved prices start too late and that is allowed."""
        data = {t: self.data_service.get_monthly_data(t) for t in tickers}
        fetcher = getattr(self.data_service, 'enhanced_data_fetcher', None)
        starts = {t: str(min(d['dates'])) for t, d in data.items() if d and d.get('dates')}
        # A share that is younger than the crisis has no older prices, so it is asked for once only
        too_short = [t for t, first in starts.items()
                     if first > start_date and self._older_prices_asked_for.get(t) != first]
        if fetcher and too_short and automatic_price_fetch_enabled():
            try:
                fetcher.refresh_specific_tickers(too_short)
                self._older_prices_asked_for.update({t: starts[t] for t in too_short})
                data.update({t: self.data_service.get_monthly_data(t) for t in too_short})
            except Exception as e:
                logger.warning(f"Older prices could not be fetched for {', '.join(too_short)}: {e}")
        return data
    
    def calculate_maximum_drawdown(
        self,
        portfolio_values: List[float],
        dates: List[str],
        crisis_start_date: Optional[str] = None,
        crisis_end_date: Optional[str] = None,
        drawdown_threshold: float = 0.03
    ) -> Dict[str, Any]:
        """
        Calculate maximum drawdown from peak to trough.
        
        Drawdown is calculated as: (Trough Value - Peak Value) / Peak Value
        Only meaningful if drawdown exceeds threshold (default 3%).
        
        Args:
            portfolio_values: List of normalized portfolio values
            dates: List of date strings
            crisis_start_date: Optional crisis start date to find pre-crisis peak
            crisis_end_date: Optional crisis end date to limit trough search
            drawdown_threshold: Minimum drawdown percentage to be considered meaningful (default 3%)
        
        Returns:
            Dict with max_drawdown, peak_value, peak_date, trough_value, trough_date,
            drawdown_duration_months, is_significant (bool)
        """
        try:
            # Use crisis-aware peak/trough detection when boundaries are provided
            peaks_troughs = self.detect_peaks_and_troughs(
                portfolio_values,
                dates,
                crisis_start_date=crisis_start_date,
                crisis_end_date=crisis_end_date,
            )

            if not peaks_troughs['peak'] or not peaks_troughs['trough']:
                return {
                    'max_drawdown': 0.0,
                    'peak_value': 1.0,
                    'peak_date': dates[0] if dates else '',
                    'trough_value': 1.0,
                    'trough_date': dates[0] if dates else '',
                    'drawdown_duration_months': 0,
                    'is_significant': False,
                }

            peak = peaks_troughs['peak']
            trough = peaks_troughs['trough']

            # Calculate drawdown: (Trough - Peak) / Peak
            # Negative value means portfolio dropped
            if peak['value'] > 0:
                max_drawdown = (trough['value'] - peak['value']) / peak['value']
            else:
                max_drawdown = 0.0

            # Check if drawdown is significant (exceeds threshold)
            is_significant = abs(max_drawdown) >= drawdown_threshold

            # Calculate duration in months between peak and trough indices
            drawdown_duration_months = trough['index'] - peak['index']

            return {
                'max_drawdown': float(max_drawdown),
                'peak_value': peak['value'],
                'peak_date': peak['date'],
                'trough_value': trough['value'],
                'trough_date': trough['date'],
                'drawdown_duration_months': drawdown_duration_months,
                'is_significant': is_significant,
            }
        except Exception as e:
            logger.error(f"❌ Error calculating maximum drawdown: {e}")
            raise
    
    def calculate_enhanced_trajectory_projections(
        self,
        portfolio_values: List[float],
        dates: List[str],
        peak_value: float,
        lookback_months: int = 6
    ) -> Dict[str, Any]:
        """
        Enhanced trajectory calculation with adaptive lookback, imputation, and confidence levels.

        Calculates three recovery scenarios using linear regression with robust data handling:
        - Conservative: Slower recovery (lower confidence bound)
        - Moderate: Realistic recovery (mean projection)
        - Aggressive: Faster recovery (upper confidence bound)

        Features:
        - Adaptive lookback window (uses available data, minimum 2 months)
        - Multi-level data imputation for missing values
        - Confidence levels based on data quality and regression fit
        - Graceful degradation with fallbacks

        Args:
            portfolio_values: List of normalized portfolio values (can contain None for missing data)
            dates: List of date strings
            peak_value: Peak value to recover to (100%)
            lookback_months: Desired number of recent months to use (default 6)

        Returns:
            Dict with conservative_months, moderate_months, aggressive_months, trajectory_data,
            and regression_quality metrics
        """
        try:
            # 1. Data Quality Assessment
            data_quality = self._assess_portfolio_data_quality(portfolio_values, dates)

            # 2. Handle missing values with imputation
            imputed_values, imputed_dates = self._impute_missing_portfolio_values(
                portfolio_values, dates, method='linear_interpolation'
            )

            # 3. Adaptive Lookback Window Selection
            available_months = len(imputed_values)

            if available_months < 2:
                return self._get_fallback_trajectory("insufficient_data")

            # Use what's available, minimum 2 months, warn if < 6 months
            effective_lookback = min(lookback_months, available_months)

            if effective_lookback < 6:
                logger.warning(
                    f"⚠️ Limited data: Only {effective_lookback} months available for trajectory. "
                    f"Using all available data (lower confidence)."
                )

            # 4. Use imputed data for regression
            recent_values = imputed_values[-effective_lookback:]
            recent_indices = list(range(len(imputed_values) - len(recent_values), len(imputed_values)))

            if len(recent_values) < 2:
                return self._get_fallback_trajectory("insufficient_data")

            # 5. Multiple Regression Windows (if enough data)
            regressions = {}
            for window in [3, 6, 12]:
                if len(imputed_values) >= window:
                    window_values = imputed_values[-window:]
                    window_indices = list(range(len(imputed_values) - len(window_values), len(imputed_values)))

                    regression_result = self._calculate_linear_regression(window_indices, window_values)
                    if regression_result and regression_result['r_squared'] > 0.1:  # Minimum quality
                        regressions[window] = regression_result

            # 6. Select Best Regression (prefer 6-month, fallback to 3 or 12)
            base_regression = (
                regressions.get(6) or
                regressions.get(3) or
                regressions.get(12) or
                self._calculate_linear_regression(recent_indices, recent_values)
            )

            if not base_regression or base_regression['slope'] <= 0:
                return self._get_fallback_trajectory("negative_trend")

            # 7. Calculate trajectories with confidence intervals
            base_slope = base_regression['slope']
            base_std_error = base_regression['std_error']

            current_value = imputed_values[-1]
            if current_value >= peak_value:
                # Already above the old top: there is no recovery left to project
                return self._get_fallback_trajectory("already_recovered")

            # Conservative: Lower bound (slope - 1.5 * std_error, or 0.7x slope)
            # Ensure minimum 15% divergence from moderate for visual distinction
            conservative_slope_calc = max(0.001, base_slope - 1.5 * base_std_error) if base_std_error > 0 else base_slope * 0.7
            conservative_slope = min(conservative_slope_calc, base_slope * 0.85)  # At least 15% slower than moderate

            # Moderate: Mean (base slope)
            moderate_slope = base_slope

            # Aggressive: Upper bound (slope + 1.5 * std_error, or 1.3x slope)
            # Ensure minimum 15% divergence from moderate for visual distinction
            aggressive_slope_calc = base_slope + 1.5 * base_std_error if base_std_error > 0 else base_slope * 1.3
            aggressive_slope = max(aggressive_slope_calc, base_slope * 1.15)  # At least 15% faster than moderate

            # 8. Calculate months to peak for each scenario
            months_to_peak_conservative = (peak_value - current_value) / conservative_slope if conservative_slope > 0 else None
            months_to_peak_moderate = (peak_value - current_value) / moderate_slope if moderate_slope > 0 else None
            months_to_peak_aggressive = (peak_value - current_value) / aggressive_slope if aggressive_slope > 0 else None

            # 9. Generate trajectory data (24 months forward)
            trajectory_data = []
            for months_ahead in range(1, 25):
                # Conservative trajectory
                conservative_value = current_value + conservative_slope * months_ahead
                # No cap for educational trajectory projections

                # Moderate trajectory
                moderate_value = current_value + moderate_slope * months_ahead
                # No cap for educational trajectory projections

                # Aggressive trajectory
                aggressive_value = current_value + aggressive_slope * months_ahead
                # No cap for educational trajectory projections

                trajectory_data.append({
                    'months_ahead': months_ahead,
                    'conservative': float(conservative_value),
                    'moderate': float(moderate_value),
                    'aggressive': float(aggressive_value)
                })

            # 10. Calculate confidence level
            confidence_level = self._calculate_confidence_level(effective_lookback, base_regression['r_squared'])

            return {
                'conservative_months': float(months_to_peak_conservative) if months_to_peak_conservative and months_to_peak_conservative > 0 else None,
                'moderate_months': float(months_to_peak_moderate) if months_to_peak_moderate and months_to_peak_moderate > 0 else None,
                'aggressive_months': float(months_to_peak_aggressive) if months_to_peak_aggressive and months_to_peak_aggressive > 0 else None,
                'trajectory_data': trajectory_data,
                'regression_quality': {
                    'r_squared': float(base_regression['r_squared']),
                    'std_error': float(base_std_error),
                    'data_points_used': effective_lookback,
                    'confidence_level': confidence_level,
                    'imputation_used': len(imputed_values) > len([v for v in portfolio_values if v is not None]),
                    'data_quality': data_quality
                }
            }

        except Exception as e:
            logger.error(f"❌ Error calculating enhanced trajectory: {e}")
            return self._get_fallback_trajectory("error")

    def _assess_portfolio_data_quality(self, portfolio_values: List[float], dates: List[str]) -> str:
        """Assess the quality of portfolio data."""
        if not portfolio_values:
            return "empty"

        total_points = len(portfolio_values)
        missing_points = sum(1 for v in portfolio_values if v is None)
        missing_percentage = missing_points / total_points

        if missing_percentage > 0.5:
            return "poor"
        elif missing_percentage > 0.2:
            return "fair"
        elif total_points >= 12:
            return "good"
        else:
            return "limited"

    def _impute_missing_portfolio_values(
        self,
        portfolio_values: List[float],
        dates: List[str],
        method: str = 'linear_interpolation'
    ) -> Tuple[List[float], List[str]]:
        """
        Impute missing portfolio values using linear interpolation.
        """
        if len(portfolio_values) == len(dates) and not any(v is None for v in portfolio_values):
            return portfolio_values, dates

        imputed_values = []
        imputed_dates = []

        for i, (value, date) in enumerate(zip(portfolio_values, dates)):
            if value is not None:
                imputed_values.append(value)
                imputed_dates.append(date)
            else:
                # Missing value - apply linear interpolation
                if method == 'linear_interpolation':
                    # Find previous and next non-null values
                    prev_value = None
                    next_value = None

                    # Find previous non-null value
                    for j in range(i - 1, -1, -1):
                        if portfolio_values[j] is not None:
                            prev_value = portfolio_values[j]
                            break

                    # Find next non-null value
                    for j in range(i + 1, len(portfolio_values)):
                        if portfolio_values[j] is not None:
                            next_value = portfolio_values[j]
                            break

                    if prev_value is not None and next_value is not None:
                        # Linear interpolation
                        gap_size = (i - (i - 1 - (i - 1 - j))) if j < i else 1
                        interpolated = prev_value + (next_value - prev_value) / gap_size
                        imputed_values.append(interpolated)
                        imputed_dates.append(date)
                    elif prev_value is not None:
                        # Forward fill
                        imputed_values.append(prev_value)
                        imputed_dates.append(date)
                    elif next_value is not None:
                        # Backward fill
                        imputed_values.append(next_value)
                        imputed_dates.append(date)
                    else:
                        # No surrounding data - use average of all available
                        available_values = [v for v in portfolio_values if v is not None]
                        if available_values:
                            imputed_values.append(np.mean(available_values))
                            imputed_dates.append(date)
                        else:
                            # Last resort: use 1.0 (100% baseline)
                            imputed_values.append(1.0)
                            imputed_dates.append(date)

        return imputed_values, imputed_dates

    def _calculate_linear_regression(self, indices: List[int], values: List[float]) -> Optional[Dict[str, float]]:
        """Calculate linear regression for given data points."""
        try:
            if len(indices) < 2 or len(values) < 2:
                return None

            x = np.array(indices, dtype=float)
            y = np.array(values, dtype=float)

            n = len(x)
            sum_x = np.sum(x)
            sum_y = np.sum(y)
            sum_xy = np.sum(x * y)
            sum_x2 = np.sum(x * x)

            denominator = n * sum_x2 - sum_x * sum_x
            if abs(denominator) < 1e-10:
                # No trend, use average return
                avg_return = (y[-1] - y[0]) / len(y) if len(y) > 1 else 0
                slope = avg_return
                intercept = y[-1] - slope * x[-1]
                r_squared = 0.0
            else:
                slope = (n * sum_xy - sum_x * sum_y) / denominator
                intercept = (sum_y - slope * sum_x) / n

                # Calculate R-squared
                y_pred = slope * x + intercept
                ss_res = np.sum((y - y_pred) ** 2)
                ss_tot = np.sum((y - np.mean(y)) ** 2)
                r_squared = 1 - (ss_res / ss_tot) if ss_tot > 0 else 0

            # Calculate standard error
            residuals = y - y_pred
            mse = np.mean(residuals ** 2) if len(residuals) > 0 else 0
            std_error = np.sqrt(mse) if mse > 0 else 0

            return {
                'slope': float(slope),
                'intercept': float(intercept),
                'r_squared': float(r_squared),
                'std_error': float(std_error)
            }
        except Exception as e:
            logger.warning(f"Error in linear regression: {e}")
            return None

    def _calculate_confidence_level(self, data_points: int, r_squared: float) -> str:
        """Calculate confidence level for trajectory projection."""
        if data_points >= 12 and r_squared >= 0.7:
            return 'high'
        elif data_points >= 6 and r_squared >= 0.5:
            return 'medium'
        elif data_points >= 3 and r_squared >= 0.3:
            return 'low'
        else:
            return 'very_low'

    def _get_fallback_trajectory(self, reason: str) -> Dict[str, Any]:
        """No projection: the months are missing and the reason is given."""
        return {
            'conservative_months': None,
            'moderate_months': None,
            'aggressive_months': None,
            'trajectory_data': [],
            'regression_quality': {'confidence_level': 'none', 'fallback_reason': reason}
        }

    def calculate_recovery_time(
        self,
        portfolio_values: List[float],
        dates: List[str],
        peak_value: float,
        trough_index: Optional[int] = None,
        lookback_months: int = 6,
    ) -> Dict[str, Any]:
        """
        Calculate time to recover to peak value at multiple thresholds (90%, 95%, 100%).

        Args:
            portfolio_values: List of normalized portfolio values
            dates: List of date strings
            peak_value: Peak value to recover to
            trough_index: Optional index of crisis trough (if already known)
            lookback_months: Number of months to use for trajectory regression (default 6, use 12 for longer crises like 2008)

        Returns:
            Dict with recovery_months, recovery_date, recovery_index, recovered, recovery_trajectory,
            and recovery_thresholds (90%, 95%, 100%)
        """
        try:
            # Prefer explicit trough index from crisis-aware drawdown calculation
            if trough_index is not None and 0 <= trough_index < len(portfolio_values):
                trough_idx = trough_index
                trough_value = float(portfolio_values[trough_idx])
            else:
                peaks_troughs = self.detect_peaks_and_troughs(portfolio_values, dates)

                if not peaks_troughs['trough']:
                    return {
                        'recovery_months': None,
                        'recovery_date': None,
                        'recovery_index': None,
                        'recovered': False,
                        'recovery_trajectory': 'No Recovery',
                        'recovery_thresholds': {
                            '90': None,
                            '95': None,
                            '100': None,
                        },
                        'recovery_needed_pct': 0.0,
                        'trajectory_projections': {},
                    }

                trough = peaks_troughs['trough']
                trough_idx = trough['index']
                trough_value = trough['value']

            # The rise that takes the last value back to the peak (more than the fall, 100 to 80 needs 25 percent)
            current_value = portfolio_values[-1] if portfolio_values else trough_value
            recovery_needed_pct = (peak_value / current_value - 1) * 100

            # Calculate trajectory-based projections to peak with adaptive lookback
            trajectory_projections = self.calculate_enhanced_trajectory_projections(
                portfolio_values,
                dates,
                peak_value,
                lookback_months=lookback_months,
            )

            # Calculate recovery times for multiple thresholds (including 100% = peak)
            recovery_thresholds: Dict[str, Any] = {
                '90': None,
                '95': None,
                '100': None,  # Full recovery to peak
            }

            # Recovery thresholds: percentage of peak to recover to
            # 90% = recover to 90% of peak (10% below peak)
            # 95% = recover to 95% of peak (5% below peak)
            # 100% = recover to 100% of peak (full recovery) - PRIMARY TARGET
            thresholds = {
                '90': 0.90,   # 10% below peak
                '95': 0.95,   # 5% below peak
                '100': 1.0,   # 100% of peak (full recovery)
            }

            # Search for recovery after trough for each threshold
            for threshold_key, threshold_pct in thresholds.items():
                threshold_value = peak_value * threshold_pct
                recovery_idx = None

                # Only search if trough is below threshold
                if trough_value < threshold_value:
                    for i in range(trough_idx + 1, len(portfolio_values)):
                        if portfolio_values[i] >= threshold_value:
                            recovery_idx = i
                            break

                    if recovery_idx is not None:
                        months_to_recover = recovery_idx - trough_idx
                        recovery_thresholds[threshold_key] = {
                            'months': months_to_recover,
                            'date': dates[recovery_idx],
                            'index': recovery_idx,
                            'recovered': True,
                            'progress_pct': 100.0,
                        }
                    else:
                        # Not recovered yet - calculate progress towards threshold
                        final_value = portfolio_values[-1] if portfolio_values else trough_value
                        if final_value > trough_value and threshold_value > trough_value:
                            progress_pct = ((final_value - trough_value) / (threshold_value - trough_value)) * 100
                            progress_pct = float(max(0.0, min(100.0, progress_pct)))
                        else:
                            progress_pct = 0.0

                        recovery_thresholds[threshold_key] = {
                            'months': None,
                            'date': None,
                            'index': None,
                            'recovered': False,
                            'progress_pct': progress_pct,
                        }
                else:
                    # Trough is already above threshold, recovery is immediate
                    recovery_thresholds[threshold_key] = {
                        'months': 0,
                        'date': dates[trough_idx] if trough_idx < len(dates) else dates[0],
                        'index': trough_idx,
                        'recovered': True,
                        'progress_pct': 100.0,
                    }

            # Primary recovery metric: 100% recovery to peak (full recovery)
            primary_recovery = recovery_thresholds.get('100') or recovery_thresholds.get('95')
            if primary_recovery and primary_recovery.get('recovered'):
                recovery_months = primary_recovery['months']
                recovery_date = primary_recovery['date']
                recovery_idx = primary_recovery['index']
                recovered = True

                # Determine trajectory pattern
                if recovery_months is not None:
                    if recovery_months <= 6:
                        trajectory = 'V-shaped'
                    elif recovery_months <= 12:
                        trajectory = 'U-shaped'
                    else:
                        trajectory = 'L-shaped'
                else:
                    trajectory = 'Unknown'
            else:
                # Not recovered within the period. The projection is shown separately.
                recovery_months = None
                recovery_date = None
                recovery_idx = None
                recovered = False
                projected_months = trajectory_projections.get('moderate_months')
                if projected_months is None:
                    trajectory = 'Not recovered'
                elif projected_months <= 6:
                    trajectory = 'V-shaped (projected)'
                elif projected_months <= 12:
                    trajectory = 'U-shaped (projected)'
                else:
                    trajectory = 'L-shaped (projected)'

            return {
                'recovery_months': recovery_months,
                'recovery_date': recovery_date,
                'recovery_index': recovery_idx,
                'recovered': recovered,
                'recovery_trajectory': trajectory,
                'recovery_needed_pct': float(recovery_needed_pct),
                'trajectory_projections': trajectory_projections,
                'recovery_thresholds': recovery_thresholds,
            }
        except Exception as e:
            logger.error(f"❌ Error calculating recovery time: {e}")
            raise
    
    def calculate_sector_impact(
        self,
        tickers: List[str],
        weights: Dict[str, float],
        period: Tuple[str, str]
    ) -> Dict[str, Any]:
        """
        Real return per sector from the month before the crisis to its last month.

        Returns:
            Dict with sector returns, worst_sector, best_sector, sector_exposure
        """
        data = self.calculate_portfolio_values_over_period(
            tickers, weights, period[0], period[1], include_recovery=False)
        sector_exposure = defaultdict(float)
        sector_gain = defaultdict(float)
        for ticker, values in data['holding_values'].items():
            sector = (self.data_service.get_ticker_info(ticker) or {}).get('sector') or 'Unknown'
            sector_exposure[sector] += weights[ticker]
            sector_gain[sector] += weights[ticker] * (values[-1] - 1)
        sector_returns = {s: float(sector_gain[s] / sector_exposure[s]) for s in sector_exposure}

        def describe(sector):
            return {
                'name': sector,
                'return': sector_returns[sector],
                'weight_in_portfolio': sector_exposure[sector]
            }

        return {
            'sector_returns': sector_returns,
            'worst_sector': describe(min(sector_returns, key=sector_returns.get)) if sector_returns else None,
            'best_sector': describe(max(sector_returns, key=sector_returns.get)) if sector_returns else None,
            'sector_exposure': dict(sector_exposure)
        }
    
    def analyze_covid19_scenario(self, tickers: List[str], weights: Dict[str, float]) -> Dict[str, Any]:
        """
        Portfolio performance during the COVID-19 crash (February to April 2020).

        The graph starts at the highest month end before the crash, so the whole fall is counted.
        """
        return self._analyze_crisis(
            tickers, weights,
            name='2020 COVID-19 Crash', short_name='COVID-19 crisis',
            graph_start='2019-12-01', crisis=('2020-02-01', '2020-04-30'), recovery_end='2020-08-31',
            normal=('2019-02-01', '2020-01-31'),
            lookback_months=6,
        )

    def analyze_2008_crisis_scenario(self, tickers: List[str], weights: Dict[str, float]) -> Dict[str, Any]:
        """
        Portfolio performance during the 2008 Financial Crisis (September 2008 to March 2010).

        The graph starts in October 2007, when the market stood highest. From August 2008 a large part
        of the fall would already be over.
        """
        return self._analyze_crisis(
            tickers, weights,
            name='2008 Financial Crisis', short_name='2008 Financial Crisis',
            graph_start='2007-10-01', crisis=('2008-09-01', '2010-03-31'), recovery_end='2011-03-31',
            normal=('2007-09-01', '2008-08-31'),
            lookback_months=12,
        )

    def _analyze_crisis(self, tickers: List[str], weights: Dict[str, float], *, name: str, short_name: str,
                        graph_start: str, crisis: Tuple[str, str], recovery_end: str,
                        normal: Tuple[str, str], lookback_months: int) -> Dict[str, Any]:
        """
        All figures for one historical crisis.

        A figure that can not be calculated is None. When no holding has prices for the
        period, 'metrics' is None and 'error' explains why.
        """
        data = self.calculate_portfolio_values_over_period(tickers, weights, graph_start, recovery_end)
        scenario = {
            'scenario_name': name,
            'period': {'start': crisis[0], 'end': crisis[1], 'recovery_end': recovery_end},
            'missing_tickers': data['missing_tickers'],
            'covered_weight': data['covered_weight'],
            'data_availability': data['data_availability'],
        }
        if not data['values']:
            return {
                **scenario,
                'metrics': None, 'monte_carlo': None, 'forward_monte_carlo': None, 'peaks_troughs': None,
                'sector_impact': None, 'monthly_performance': [],
                'error': f"No holding has prices for this period: {', '.join(data['missing_tickers'])}."
            }

        values, dates, returns = data['values'], data['dates'], pd.Series(data['monthly_returns'])
        window = {'crisis_start_date': crisis[0], 'crisis_end_date': crisis[1]}
        drawdown = self.calculate_maximum_drawdown(values, dates, **window)
        trough_index = dates.index(drawdown['trough_date']) if drawdown['trough_date'] in dates else None
        recovery = self.calculate_recovery_time(
            values, dates, drawdown['peak_value'], trough_index=trough_index, lookback_months=lookback_months)

        crisis_returns = returns[[crisis[0][:7] <= d[:7] <= crisis[1][:7] for d in dates[1:]]]
        crisis_volatility = yearly_risk(crisis_returns)

        # The year before, for the same holdings. Unknown when one of them is younger.
        covered = {t: weights[t] for t in data['holding_values']}
        before = self.calculate_portfolio_values_over_period(
            list(covered), covered, normal[0], normal[1], include_recovery=False)
        normal_returns = None if before['missing_tickers'] else pd.Series(before['monthly_returns'])
        normal_volatility = None if normal_returns is None else yearly_risk(normal_returns)
        volatility_ratio = crisis_volatility / normal_volatility if normal_volatility else None

        recovery_pattern = recovery['recovery_trajectory']
        recovery_months, recovery_date = recovery['recovery_months'], recovery['recovery_date']
        recovered = recovery['recovered']
        if not drawdown.get('is_significant'):
            if abs(drawdown['max_drawdown']) < 0.005:
                recovery_months, recovery_date, recovered = 0, drawdown['trough_date'], True
                recovery_pattern = 'Minimal Impact'
            elif recovered:
                recovery_pattern = f"Quick Recovery ({recovery_pattern})"
            else:
                recovery_pattern = 'Minor Drawdown (Recovering)'

        return {
            **scenario,
            'metrics': {
                'total_return': float((1 + crisis_returns).prod() - 1),
                'worst_month_return': float(crisis_returns.min()),
                'max_drawdown': drawdown['max_drawdown'],
                'max_drawdown_data': drawdown,
                'volatility_during_crisis': crisis_volatility,
                'volatility_normal_period': normal_volatility,
                'volatility_ratio': volatility_ratio,
                'recovery_months': recovery_months,
                'recovery_date': recovery_date,
                'recovery_pattern': recovery_pattern,
                'recovered': recovered,
                'recovery_thresholds': recovery.get('recovery_thresholds', {}),
                'recovery_needed_pct': recovery.get('recovery_needed_pct'),
                'trajectory_projections': recovery.get('trajectory_projections', {}),
                'advanced_risk': self.calculate_advanced_risk_metrics(returns)
            },
            'monte_carlo': self._simulate(
                returns, 'historical_crisis', f'One year like the average month of {short_name}, with the recovery after it included'),
            'forward_monte_carlo': None if normal_returns is None else self._simulate(
                normal_returns, 'forward_looking',
                "Simulates outcomes if a year like the one before the crisis is repeated"),
            'peaks_troughs': self.detect_peaks_and_troughs(values, dates, **window),
            'sector_impact': self.calculate_sector_impact(tickers, weights, (graph_start, crisis[1])),
            # The first month is the starting value, so it has no return
            'monthly_performance': [
                {'month': date[:7], 'return': None if i == 0 else data['monthly_returns'][i - 1], 'value': values[i]}
                for i, date in enumerate(dates)
            ],
        }

    def _simulate(self, returns: pd.Series, context: str, description: str) -> Dict[str, Any]:
        """One year Monte Carlo from the average return and risk of real monthly returns."""
        from utils.port_analytics import PortfolioAnalytics

        simulation = PortfolioAnalytics().run_monte_carlo_simulation(
            expected_return=average_yearly_return(returns),
            risk=yearly_risk(returns),
            num_simulations=5000,
            time_horizon_years=1.0
        )
        return {**simulation, 'context': context, 'description': description}
    
    
    def calculate_advanced_risk_metrics(self, returns: pd.Series) -> Dict[str, float]:
        """
        Monthly tail figures: VaR, CVaR, tail risk and downside deviation.

        Beta is not included, because it needs a market index that the app does not have.
        """
        var_95 = float(np.percentile(returns, 5))
        tail_threshold = returns.mean() - 2 * returns.std()
        return {
            'var_95': var_95,
            'cvar_95': float(returns[returns <= var_95].mean()),
            'tail_risk': float((returns < tail_threshold).mean() * 100),
            'downside_deviation': float(np.sqrt((np.minimum(returns, 0) ** 2).mean()))
        }
    