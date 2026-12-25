"""
Portfolio analytics — return, risk, Sharpe, drawdown, diversification, MVO.

Input: monthly adjusted close prices (typically from Redis/cache, ultimately Yahoo Finance).
Formulas: average yearly return (1+r)^12-1 and compound yearly return, both in utils/return_metrics.py;
annualized volatility = monthly_std * sqrt(12);
max drawdown from cumulative returns; Sharpe with risk_free_rate=0.038. Data quality:
'good' if >= 180 months, else 'limited'. Used for two-asset analysis, risk portfolios,
efficient frontier, and optimization. Risk-free rate and annualization are documented in
docs/DATA_SOURCES_AND_METHODOLOGY.md (Section 4).
"""
import quantstats as qs
import pypfopt
from pypfopt import EfficientFrontier, risk_models, expected_returns
import numpy as np
import pandas as pd
from typing import Dict, List, Tuple, Optional, Any
import logging

from utils.return_metrics import (
    MIN_MONTHS,
    MissingMarketDataError,
    aligned_monthly_returns,
    average_yearly_return,
    returns_from_prices,
    sharpe_ratio,
    summarize_returns,
    yearly_risk,
)

logger = logging.getLogger(__name__)

class PortfolioAnalytics:
    """
    Comprehensive portfolio analytics using QuantStats and PyPortfolioOpt
    Handles all mathematical calculations for the portfolio wizard
    """
    
    def __init__(self):
        self.risk_free_rate = 0.038  # 3.8% assumed risk-free rate
        qs.extend_pandas()  # Extend pandas with QuantStats methods
    
    def calculate_asset_metrics(self, prices: List[float]) -> Dict:
        """
        Return and risk for a single asset from monthly adjusted close prices.

        Raises:
            ValueError: fewer than 12 monthly returns. No default values are used.
        """
        returns = returns_from_prices(prices or [])
        if len(returns) < MIN_MONTHS:
            raise ValueError(f"At least {MIN_MONTHS} months of returns are needed, got {len(returns)}")

        summary = summarize_returns(returns)
        return {
            'annualized_return': summary['expected_return'],
            'compound_return': summary['compound_return'],
            'risk': summary['risk'],
            'max_drawdown': summary['max_drawdown'],
            'data_points': summary['data_points'],
            'data_quality': 'good' if len(returns) >= 180 else 'limited'  # 15 years of monthly data
        }
    
    def two_asset_analysis(self, ticker1: str, data1: Dict,
                          ticker2: str, data2: Dict) -> Dict:
        """
        Educational two-asset comparison.

        Both assets are measured over the months they have in common, so their
        figures and the correlation describe the same period.

        Args:
            ticker1, ticker2: Asset tickers
            data1, data2: {'prices': [...], 'dates': [...]} with monthly prices
        Raises:
            MissingMarketDataError: prices are missing for one of the assets
        """
        ticker1, ticker2 = ticker1.upper(), ticker2.upper()
        returns = aligned_monthly_returns({ticker1: data1, ticker2: data2})[[ticker1, ticker2]]
        metrics = []
        for position in (0, 1):
            summary = summarize_returns(returns.iloc[:, position])
            metrics.append({
                'annualized_return': summary['expected_return'],
                'compound_return': summary['compound_return'],
                'risk': summary['risk'],
                'data_points': summary['data_points'],
                'data_quality': 'good' if summary['data_points'] >= 180 else 'limited'
            })
        correlation = returns.iloc[:, 0].corr(returns.iloc[:, 1])
        if pd.isna(correlation):
            raise ValueError("The correlation is undefined because one of the prices never changed")

        def stats(ticker, data, asset):
            return {
                'ticker': ticker,
                'annualized_return': asset['annualized_return'],
                'compound_return': asset['compound_return'],
                'annualized_volatility': asset['risk'],
                'price_history': data['prices'],
                'last_price': data['prices'][-1],
                'data_points': asset['data_points'],
                'data_quality': asset['data_quality']
            }

        return {
            'ticker1': ticker1,
            'ticker2': ticker2,
            'asset1_stats': stats(ticker1, data1, metrics[0]),
            'asset2_stats': stats(ticker2, data2, metrics[1]),
            'correlation': float(correlation),
            'portfolios': self._generate_portfolio_combinations(metrics[0], metrics[1], correlation),
            'educational_insights': self._generate_educational_insights(metrics[0], metrics[1], correlation)
        }
    
    def _generate_portfolio_combinations(self, asset1_metrics: Dict, 
                                       asset2_metrics: Dict, correlation: float) -> List[Dict]:
        """Generate portfolio combinations with different weights"""
        combinations = [
            [1.0, 0.0],    # 100% asset1
            [0.75, 0.25],  # 75% asset1, 25% asset2
            [0.5, 0.5],    # 50% each
            [0.25, 0.75],  # 25% asset1, 75% asset2
            [0.0, 1.0]     # 100% asset2
        ]
        
        portfolios = []
        for w1, w2 in combinations:
            # Portfolio return
            portfolio_return = w1 * asset1_metrics['annualized_return'] + w2 * asset2_metrics['annualized_return']
            
            # Portfolio risk
            portfolio_risk = np.sqrt(
                w1**2 * asset1_metrics['risk']**2 + 
                w2**2 * asset2_metrics['risk']**2 + 
                2 * w1 * w2 * asset1_metrics['risk'] * 
                asset2_metrics['risk'] * correlation
            )
            
            # Sharpe ratio
            sharpe_ratio = (portfolio_return - self.risk_free_rate) / portfolio_risk if portfolio_risk > 0 else 0
            
            portfolios.append({
                "weights": [w1, w2],
                "return": portfolio_return,
                "risk": portfolio_risk,
                "sharpe_ratio": sharpe_ratio,
                "weight_asset1_pct": w1 * 100,
                "weight_asset2_pct": w2 * 100,
                "is_optimal": False  # Will be set later
            })
        
        # Find optimal portfolio (highest Sharpe ratio)
        if portfolios:
            optimal_idx = max(range(len(portfolios)), key=lambda i: portfolios[i]['sharpe_ratio'])
            portfolios[optimal_idx]['is_optimal'] = True
        
        return portfolios
    
    def calculate_custom_portfolio(self, weight1: float, asset1_metrics: Dict, 
                                 asset2_metrics: Dict, correlation: float) -> Dict:
        """
        Calculate portfolio metrics for custom weight allocation
        Args:
            weight1: Weight for asset 1 (0-1)
            asset1_metrics: Metrics for asset 1
            asset2_metrics: Metrics for asset 2
            correlation: Correlation between assets
        Returns:
            Dict with portfolio metrics
        """
        w1 = weight1
        w2 = 1.0 - weight1

        portfolio_return = w1 * asset1_metrics['annualized_return'] + w2 * asset2_metrics['annualized_return']
        portfolio_risk = np.sqrt(
            w1**2 * asset1_metrics['risk']**2 +
            w2**2 * asset2_metrics['risk']**2 +
            2 * w1 * w2 * asset1_metrics['risk'] *
            asset2_metrics['risk'] * correlation
        )

        return {
            "weights": [w1, w2],
            "return": portfolio_return,
            "risk": portfolio_risk,
            "weight_asset1_pct": w1 * 100,
            "weight_asset2_pct": w2 * 100,
            "diversification_benefit": self._calculate_diversification_benefit(
                asset1_metrics, asset2_metrics, correlation, w1, w2
            )
        }
    
    def _calculate_diversification_benefit(self, asset1_metrics: Dict, asset2_metrics: Dict, 
                                         correlation: float, w1: float, w2: float) -> float:
        """Calculate diversification benefit compared to individual assets"""
        try:
            # Portfolio risk
            portfolio_risk = np.sqrt(
                w1**2 * asset1_metrics['risk']**2 + 
                w2**2 * asset2_metrics['risk']**2 + 
                2 * w1 * w2 * asset1_metrics['risk'] * 
                asset2_metrics['risk'] * correlation
            )
            
            # Weighted average of individual risks
            weighted_avg_risk = w1 * asset1_metrics['risk'] + w2 * asset2_metrics['risk']
            
            # Diversification benefit (risk reduction)
            benefit = (weighted_avg_risk - portfolio_risk) / weighted_avg_risk if weighted_avg_risk > 0 else 0
            
            return max(0, benefit * 100)  # Return as percentage
            
        except Exception as e:
            logger.error(f"Error calculating diversification benefit: {e}")
            return 0.0
    
    def _generate_educational_insights(self, asset1_metrics: Dict, 
                                     asset2_metrics: Dict, correlation: float) -> Dict:
        """Generate educational insights for two-asset comparison"""
        insights = {
            'risk_comparison': '',
            'return_comparison': '',
            'diversification_benefit': '',
            'recommendation': ''
        }
        
        # Risk comparison
        if asset1_metrics['risk'] > asset2_metrics['risk']:
            insights['risk_comparison'] = f"{asset1_metrics.get('ticker', 'Asset 1')} is more volatile than {asset2_metrics.get('ticker', 'Asset 2')}"
        else:
            insights['risk_comparison'] = f"{asset2_metrics.get('ticker', 'Asset 2')} is more volatile than {asset1_metrics.get('ticker', 'Asset 1')}"
        
        # Return comparison
        if asset1_metrics['annualized_return'] > asset2_metrics['annualized_return']:
            insights['return_comparison'] = f"{asset1_metrics.get('ticker', 'Asset 1')} has higher historical returns than {asset2_metrics.get('ticker', 'Asset 2')}"
        else:
            insights['return_comparison'] = f"{asset2_metrics.get('ticker', 'Asset 2')} has higher historical returns than {asset1_metrics.get('ticker', 'Asset 1')}"
        
        # Diversification benefit
        if abs(correlation) < 0.3:
            insights['diversification_benefit'] = "These assets have low correlation, providing good diversification benefits"
        elif abs(correlation) < 0.7:
            insights['diversification_benefit'] = "These assets have moderate correlation, providing some diversification benefits"
        else:
            insights['diversification_benefit'] = "These assets have high correlation, providing limited diversification benefits"
        
        return insights
    
    def calculate_real_portfolio_metrics(self, portfolio_data: Dict, risk_profile: str = None) -> Dict:
        """
        Portfolio return, risk, drawdown and diversification from real monthly prices.

        Weights are kept constant by monthly rebalancing. All holdings are measured
        over the months they have in common.

        Args:
            portfolio_data: {'allocations': [{'symbol', 'allocation' in percent}, ...]}
            risk_profile: accepted for older callers. It never changes the figures.
        Returns:
            expected_return (average yearly return), compound_return, risk,
            max_drawdown, sharpe_ratio and diversification_score. A loss is a negative number.
        Raises:
            MissingMarketDataError: names the holdings without usable prices.
            ValueError: the portfolio is empty or the weights are not usable.
        """
        weights: Dict[str, float] = {}
        for allocation in portfolio_data.get('allocations') or []:
            weight = float(allocation['allocation'])
            if not np.isfinite(weight) or weight < 0:
                raise ValueError(f"The weight of {allocation['symbol']} is not usable: {weight}")
            if weight > 0:
                weights[allocation['symbol']] = weights.get(allocation['symbol'], 0.0) + weight
        total = sum(weights.values())
        if total <= 0:
            raise ValueError("The portfolio has no holdings")

        returns = self._load_monthly_returns(list(weights))
        shares = pd.Series(weights) / total
        summary = summarize_returns(returns[list(weights)] @ shares)
        summary['sharpe_ratio'] = sharpe_ratio(summary['expected_return'], summary['risk'], self.risk_free_rate)
        summary['diversification_score'] = self._calculate_sophisticated_diversification_score(
            portfolio_data['allocations'], returns
        )
        return summary

    def _load_monthly_returns(self, tickers: List[str]) -> pd.DataFrame:
        """Monthly returns over the shared months. Raises MissingMarketDataError for missing prices."""
        from utils.redis_first_data_service import redis_first_data_service

        return aligned_monthly_returns(
            {ticker: redis_first_data_service.get_monthly_data(ticker) for ticker in tickers}
        )
    
    def _calculate_sophisticated_diversification_score(self, allocations: List[Dict],
                                                       returns: Optional[pd.DataFrame] = None) -> float:
        """
        Diversification score from 0 to 100: weights, sectors and correlation.

        This is the app's own index, not an established measure. The formula is in
        docs/DATA_SOURCES_AND_METHODOLOGY.md.

        Args:
            allocations: [{'symbol', 'allocation' in percent, 'sector' optional}]
            returns: monthly returns per symbol. Loaded when not given.
        Raises:
            MissingMarketDataError: prices are missing, so correlation is unknown.
        """
        allocations = [a for a in allocations if float(a.get('allocation') or 0) > 0]
        if len(allocations) < 2:
            return 0.0

        tickers = [a['symbol'] for a in allocations]
        weights_array = np.array([float(a['allocation']) for a in allocations])
        weights_array = weights_array / weights_array.sum()
        weights = weights_array.tolist()
        if returns is None:
            returns = self._load_monthly_returns(list(dict.fromkeys(tickers)))

        sectors = [a.get('sector') or 'Unknown' for a in allocations]
        if 'Unknown' in sectors:
            from utils.redis_first_data_service import redis_first_data_service
            for position, sector in enumerate(sectors):
                if sector == 'Unknown':
                    info = redis_first_data_service.get_ticker_info(tickers[position]) or {}
                    sectors[position] = info.get('sector') or 'Unknown'

        # Calculate concentration metrics
        max_weight = np.max(weights_array)
        min_weight = np.min(weights_array)
        weight_std = np.std(weights_array)
        
        # Calculate Herfindahl-Hirschman Index (HHI) - concentration measure
        hhi = np.sum(weights_array ** 2)
        
        # Convert HHI to base diversification score
        base_diversification = max(0.0, (1 - hhi) * 100)
        
        # Stock count adjustment (more stocks = higher potential diversification) - INCREASED
        n_stocks = len(weights)
        stock_bonus = min(10.0, (n_stocks - 3) * 2.0)  # Increased from 1.5 to 2.0, max from 8 to 10
        
        # Weight distribution evenness (more even = higher diversification) - INCREASED
        weight_evenness = 1 - (max_weight - min_weight)
        evenness_bonus = weight_evenness * 5  # Increased from 3 to 5
        
        # Weight variance penalty (higher variance = lower diversification) - INCREASED
        variance_penalty = min(10.0, weight_std * 30)  # Increased from 5 to 10, multiplier from 20 to 30
        
        # IMPROVED Sector diversification analysis
        sector_counts = {}
        sector_weights = {}
        
        for sector, weight in zip(sectors, weights):
            if sector in sector_counts:
                sector_counts[sector] += 1
                sector_weights[sector] += weight
            else:
                sector_counts[sector] = 1
                sector_weights[sector] = weight
        
        # Calculate sector concentration using HHI
        total_sector_weight = sum(sector_weights.values())
        sector_hhi = sum((w / total_sector_weight) ** 2 for w in sector_weights.values()) if total_sector_weight > 0 else 1.0
        
        # Sector concentration penalty - IMPROVED
        sector_concentration = max(sector_weights.values()) if sector_weights else 1.0
        sector_penalty = max(0, (sector_concentration - 0.4) * 15)  # Increased penalty, starts at 40% instead of 50%
        
        # Sector diversity bonus - IMPROVED
        num_unique_sectors = len([s for s in sector_counts.keys() if s != 'Unknown'])
        # Use sector HHI for more accurate bonus
        sector_diversity_score = (1 - sector_hhi) * 15  # Up to 15 points (increased from 12)
        sector_bonus = min(15.0, sector_diversity_score + (num_unique_sectors * 1.5))  # Increased multipliers
        
        # Weighted average correlation between the holdings
        correlations = returns.corr()
        weighted_corr = 0.0
        total_weight = 0.0
        for i, first in enumerate(tickers):
            for j in range(i + 1, len(tickers)):
                value = correlations.loc[first, tickers[j]]
                if not pd.isna(value):  # undefined when a price never moved
                    weighted_corr += weights[i] * weights[j] * abs(value)
                    total_weight += weights[i] * weights[j]
        avg_correlation = weighted_corr / total_weight if total_weight > 0 else 0.0
        correlation_penalty = max(0, (avg_correlation - 0.3) * 20)  # Penalize above 0.3

        # ADDED: Shannon entropy for weight distribution
        weight_entropy = -sum(w * np.log(w + 1e-10) for w in weights_array if w > 0)
        max_entropy = np.log(n_stocks)
        entropy_ratio = weight_entropy / max_entropy if max_entropy > 0 else 0
        entropy_bonus = entropy_ratio * 8  # Up to 8 points bonus for high entropy
        
        # Calculate final score with all factors
        final_score = (base_diversification + stock_bonus + evenness_bonus + 
                      sector_bonus + entropy_bonus - variance_penalty - sector_penalty - correlation_penalty)
        
        # REMOVED: Random variation and hash-based variation causes inconsistency
        # Use deterministic score based on actual portfolio characteristics only
        # This ensures consistency when same portfolio is calculated multiple times
        # and matches recommendation system behavior
        
        # Normalize to match recommendation system range (0-100)
        # Strategy optimizer caps at 100, we use same range for consistency
        return max(0.0, min(100.0, round(final_score, 1)))

    # NEW: Dynamic Portfolio Generation Methods
    def generate_dynamic_portfolios(self, risk_profile: str, available_assets: List[str], 
                                  target_return: Optional[float] = None, 
                                  max_risk: Optional[float] = None,
                                  num_portfolios: int = 5) -> List[Dict]:
        """
        Generate dynamic portfolios based on risk profile and available assets
        Uses advanced optimization techniques for personalized recommendations
        
        Args:
            risk_profile: User's risk tolerance level
            available_assets: List of available ticker symbols
            target_return: Optional target return constraint
            max_risk: Optional maximum risk constraint
            num_portfolios: Number of portfolios to generate
            
        Returns:
            List of optimized portfolio configurations
        """
        try:
            # Get asset metrics for all available assets
            asset_metrics = self._get_asset_metrics_batch(available_assets)
            if not asset_metrics:
                logger.warning("No asset metrics available for dynamic portfolio generation")
                raise ValueError("No asset metrics available")
            
            # Apply risk profile constraints
            filtered_assets = self._filter_assets_by_risk_profile(asset_metrics, risk_profile)
            
            # Generate optimized portfolios using different strategies
            portfolios = []
            
            # Strategy 1: Risk-Adjusted Return Optimization (Sharpe Ratio)
            sharpe_portfolio = self._optimize_sharpe_ratio(filtered_assets, target_return, max_risk)
            if sharpe_portfolio:
                portfolios.append(sharpe_portfolio)
            
            # Strategy 2: Risk Parity Optimization
            risk_parity_portfolio = self._optimize_risk_parity(filtered_assets, target_return, max_risk)
            if risk_parity_portfolio:
                portfolios.append(risk_parity_portfolio)
            
            # Strategy 3: Maximum Diversification
            max_div_portfolio = self._optimize_diversification(filtered_assets, target_return, max_risk)
            if max_div_portfolio:
                portfolios.append(max_div_portfolio)
            
            # Strategy 4: Target Return Optimization
            if target_return:
                target_portfolio = self._optimize_target_return(filtered_assets, target_return, max_risk)
                if target_portfolio:
                    portfolios.append(target_portfolio)
            
            # Strategy 5: Minimum Risk (for conservative profiles)
            if risk_profile in ['very-conservative', 'conservative']:
                min_risk_portfolio = self._optimize_minimum_risk(filtered_assets)
                if min_risk_portfolio:
                    portfolios.append(min_risk_portfolio)
            
            # Fill remaining slots with random combinations if needed
            while len(portfolios) < num_portfolios:
                random_portfolio = self._generate_random_portfolio(filtered_assets, risk_profile)
                if random_portfolio:
                    portfolios.append(random_portfolio)
            
            # Rank portfolios by risk-adjusted performance
            ranked_portfolios = self._rank_portfolios_by_performance(portfolios, risk_profile)
            
            return ranked_portfolios[:num_portfolios]
            
        except Exception as e:
            logger.error(f"Error generating dynamic portfolios: {e}")
            raise

    def _get_asset_metrics_batch(self, tickers: List[str]) -> Dict[str, Dict]:
        """Get metrics for multiple assets efficiently"""
        # This would integrate with your enhanced data fetcher
        # For now, return mock data structure
        asset_metrics = {}
        for ticker in tickers:
            asset_metrics[ticker] = {
                'expected_return': np.random.uniform(0.08, 0.35),
                'risk': np.random.uniform(0.15, 0.45),
                'sector': 'Technology',  # Mock sector
                'correlation_data': np.random.uniform(-0.3, 0.8, 100)  # Mock correlation
            }
        return asset_metrics

    def _filter_assets_by_risk_profile(self, asset_metrics: Dict[str, Dict], risk_profile: str) -> Dict[str, Dict]:
        """Filter assets based on risk profile constraints"""
        risk_constraints = {
            'very-conservative': {'max_risk': 0.15, 'min_return': 0.05, 'max_return': 0.12},
            'conservative': {'max_risk': 0.20, 'min_return': 0.08, 'max_return': 0.15},
            'moderate': {'max_risk': 0.25, 'min_return': 0.10, 'max_return': 0.20},
            'aggressive': {'max_risk': 0.35, 'min_return': 0.15, 'max_return': 0.30},
            'very-aggressive': {'max_risk': 0.50, 'min_return': 0.20, 'max_return': 0.40}
        }
        
        constraints = risk_constraints.get(risk_profile, risk_constraints['moderate'])
        
        filtered = {}
        for ticker, metrics in asset_metrics.items():
            if (constraints['min_return'] <= metrics['expected_return'] <= constraints['max_return'] and
                metrics['risk'] <= constraints['max_risk']):
                filtered[ticker] = metrics
        
        return filtered

    def _optimize_sharpe_ratio(self, assets: Dict[str, Dict], target_return: Optional[float] = None, 
                              max_risk: Optional[float] = None) -> Optional[Dict]:
        """Optimize portfolio for maximum Sharpe ratio"""
        try:
            # Create returns matrix (mock data for now)
            returns_matrix = self._create_returns_matrix(assets)
            
            # Use PyPortfolioOpt for optimization
            ef = EfficientFrontier.from_returns(returns_matrix)
            
            if target_return:
                ef.efficient_return(target_return)
            elif max_risk:
                ef.efficient_risk(max_risk)
            else:
                ef.max_sharpe()
            
            weights = ef.clean_weights()
            
            # Calculate portfolio metrics
            portfolio_return = ef.portfolio_return()
            portfolio_risk = ef.portfolio_risk()
            sharpe_ratio = ef.portfolio_sharpe()
            
            return {
                'strategy': 'Sharpe Ratio Optimization',
                'weights': weights,
                'expected_return': portfolio_return,
                'risk': portfolio_risk,
                'sharpe_ratio': sharpe_ratio,
                'diversification_score': self._calculate_diversification_from_weights(weights, returns_matrix)
            }
            
        except Exception as e:
            logger.error(f"Error in Sharpe ratio optimization: {e}")
            return None

    def _optimize_risk_parity(self, assets: Dict[str, Dict], target_return: Optional[float] = None, 
                             max_risk: Optional[float] = None) -> Optional[Dict]:
        """Optimize portfolio for risk parity (equal risk contribution)"""
        try:
            returns_matrix = self._create_returns_matrix(assets)
            
            # Risk parity optimization
            ef = EfficientFrontier.from_returns(returns_matrix)
            ef.risk_parity()
            
            weights = ef.clean_weights()
            
            # Calculate metrics
            portfolio_return = ef.portfolio_return()
            portfolio_risk = ef.portfolio_risk()
            
            return {
                'strategy': 'Risk Parity Optimization',
                'weights': weights,
                'expected_return': portfolio_return,
                'risk': portfolio_risk,
                'sharpe_ratio': (portfolio_return - self.risk_free_rate) / portfolio_risk,
                'diversification_score': self._calculate_diversification_from_weights(weights, returns_matrix)
            }
            
        except Exception as e:
            logger.error(f"Error in risk parity optimization: {e}")
            return None

    def _optimize_diversification(self, assets: Dict[str, Dict], target_return: Optional[float] = None, 
                                max_risk: Optional[float] = None) -> Optional[Dict]:
        """Optimize portfolio for maximum diversification"""
        try:
            # Simple diversification optimization: minimize correlation
            tickers = list(assets.keys())
            n_assets = len(tickers)
            
            # Generate correlation matrix (mock for now)
            correlation_matrix = np.random.uniform(-0.3, 0.8, (n_assets, n_assets))
            np.fill_diagonal(correlation_matrix, 1.0)
            
            # Find assets with lowest average correlation
            avg_correlations = np.mean(np.abs(correlation_matrix), axis=1)
            best_indices = np.argsort(avg_correlations)[:min(5, n_assets)]
            
            # Equal weight allocation
            weights = {tickers[i]: 1.0/len(best_indices) for i in best_indices}
            
            # Calculate portfolio metrics
            portfolio_return = sum(assets[tickers[i]]['expected_return'] * weights[tickers[i]] for i in best_indices)
            portfolio_risk = sum(assets[tickers[i]]['risk'] * weights[tickers[i]] for i in best_indices)
            
            return {
                'strategy': 'Maximum Diversification',
                'weights': weights,
                'expected_return': portfolio_return,
                'risk': portfolio_risk,
                'sharpe_ratio': (portfolio_return - self.risk_free_rate) / portfolio_risk,
                'diversification_score': 95.0  # High diversification score
            }
            
        except Exception as e:
            logger.error(f"Error in diversification optimization: {e}")
            return None

    def _optimize_target_return(self, assets: Dict[str, Dict], target_return: float, 
                               max_risk: Optional[float] = None) -> Optional[Dict]:
        """Optimize portfolio for target return with minimum risk"""
        try:
            returns_matrix = self._create_returns_matrix(assets)
            
            ef = EfficientFrontier.from_returns(returns_matrix)
            ef.efficient_return(target_return)
            
            weights = ef.clean_weights()
            
            portfolio_return = ef.portfolio_return()
            portfolio_risk = ef.portfolio_risk()
            
            return {
                'strategy': f'Target Return ({target_return:.1%})',
                'weights': weights,
                'expected_return': portfolio_return,
                'risk': portfolio_risk,
                'sharpe_ratio': (portfolio_return - self.risk_free_rate) / portfolio_risk,
                'diversification_score': self._calculate_diversification_from_weights(weights, returns_matrix)
            }
            
        except Exception as e:
            logger.error(f"Error in target return optimization: {e}")
            return None

    def _optimize_minimum_risk(self, assets: Dict[str, Dict]) -> Optional[Dict]:
        """Optimize portfolio for minimum risk"""
        try:
            returns_matrix = self._create_returns_matrix(assets)
            
            ef = EfficientFrontier.from_returns(returns_matrix)
            ef.min_volatility()
            
            weights = ef.clean_weights()
            
            portfolio_return = ef.portfolio_return()
            portfolio_risk = ef.portfolio_risk()
            
            return {
                'strategy': 'Minimum Risk',
                'weights': weights,
                'expected_return': portfolio_return,
                'risk': portfolio_risk,
                'sharpe_ratio': (portfolio_return - self.risk_free_rate) / portfolio_risk,
                'diversification_score': self._calculate_diversification_from_weights(weights, returns_matrix)
            }
            
        except Exception as e:
            logger.error(f"Error in minimum risk optimization: {e}")
            return None

    def _generate_random_portfolio(self, assets: Dict[str, Dict], risk_profile: str) -> Optional[Dict]:
        """Generate a random portfolio for diversity"""
        try:
            tickers = list(assets.keys())
            if len(tickers) < 3:
                return None
            
            # Random selection of 3-5 assets
            n_assets = min(5, max(3, len(tickers)))
            selected_tickers = np.random.choice(tickers, n_assets, replace=False)
            
            # Random weights (will be normalized)
            weights_array = np.random.uniform(0.1, 1.0, n_assets)
            weights_array = weights_array / weights_array.sum()
            
            weights = {ticker: weight for ticker, weight in zip(selected_tickers, weights_array)}
            
            # Calculate metrics
            portfolio_return = sum(assets[ticker]['expected_return'] * weights[ticker] for ticker in selected_tickers)
            portfolio_risk = sum(assets[ticker]['risk'] * weights[ticker] for ticker in selected_tickers)
            
            return {
                'strategy': 'Random Diversification',
                'weights': weights,
                'expected_return': portfolio_return,
                'risk': portfolio_risk,
                'sharpe_ratio': (portfolio_return - self.risk_free_rate) / portfolio_risk,
                'diversification_score': np.random.uniform(60, 85)
            }
            
        except Exception as e:
            logger.error(f"Error generating random portfolio: {e}")
            return None

    def _rank_portfolios_by_performance(self, portfolios: List[Dict], risk_profile: str) -> List[Dict]:
        """Rank portfolios by performance based on risk profile preferences"""
        def scoring_function(portfolio):
            # Base score from Sharpe ratio
            sharpe_score = portfolio.get('sharpe_ratio', 0) * 10
            
            # Risk profile adjustment
            risk_adjustments = {
                'very-conservative': {'risk_penalty': 2.0, 'return_bonus': 0.5},
                'conservative': {'risk_penalty': 1.5, 'return_bonus': 0.8},
                'moderate': {'risk_penalty': 1.0, 'return_bonus': 1.0},
                'aggressive': {'risk_penalty': 0.5, 'return_bonus': 1.5},
                'very-aggressive': {'risk_penalty': 0.2, 'return_bonus': 2.0}
            }
            
            adjustment = risk_adjustments.get(risk_profile, risk_adjustments['moderate'])
            
            # Risk penalty (higher risk = lower score for conservative profiles)
            risk_penalty = portfolio.get('risk', 0) * adjustment['risk_penalty']
            
            # Return bonus (higher returns = higher score for aggressive profiles)
            return_bonus = portfolio.get('expected_return', 0) * adjustment['return_bonus']
            
            # Diversification bonus
            div_bonus = portfolio.get('diversification_score', 50) / 100
            
            return sharpe_score - risk_penalty + return_bonus + div_bonus
        
        # Sort portfolios by score
        ranked_portfolios = sorted(portfolios, key=scoring_function, reverse=True)
        
        # Add ranking information
        for i, portfolio in enumerate(ranked_portfolios):
            portfolio['rank'] = i + 1
            portfolio['score'] = scoring_function(portfolio)
        
        return ranked_portfolios

    def _create_returns_matrix(self, assets: Dict[str, Dict]) -> pd.DataFrame:
        """Create returns matrix for optimization (mock data for now)"""
        # In real implementation, this would use actual historical returns
        # For now, create synthetic returns based on asset metrics
        
        returns_data = {}
        for ticker, metrics in assets.items():
            # Generate synthetic monthly returns based on annual metrics
            monthly_return = (1 + metrics['expected_return']) ** (1/12) - 1
            monthly_risk = metrics['risk'] / np.sqrt(12)
            
            # Generate 60 months of returns
            returns = np.random.normal(monthly_return, monthly_risk, 60)
            returns_data[ticker] = returns
        
        return pd.DataFrame(returns_data)

    def _calculate_diversification_from_weights(self, weights: Dict[str, float], returns_matrix: pd.DataFrame) -> float:
        """Calculate diversification score from weights and returns"""
        try:
            # Calculate correlation matrix
            corr_matrix = returns_matrix.corr()
            
            # Calculate weighted average correlation
            tickers = list(weights.keys())
            total_weight = 0
            weighted_correlation = 0
            
            for i, ticker1 in enumerate(tickers):
                for j, ticker2 in enumerate(tickers):
                    if i < j:  # Avoid double counting
                        weight_pair = weights[ticker1] * weights[ticker2]
                        correlation = abs(corr_matrix.loc[ticker1, ticker2])
                        
                        weighted_correlation += weight_pair * correlation
                        total_weight += weight_pair
            
            if total_weight > 0:
                avg_correlation = weighted_correlation / total_weight
                diversification_score = max(0, 100 - (avg_correlation * 100))
                return round(diversification_score, 1)
            else:
                return 50.0
                
        except Exception as e:
            logger.error(f"Error calculating diversification: {e}")
            return 50.0

    # ==================== NEW: Monte Carlo Simulation ====================
    
    def run_monte_carlo_simulation(self, 
                                   expected_return: float, 
                                   risk: float, 
                                   num_simulations: int = 10000,
                                   time_horizon_years: float = 1.0,
                                   seed: Optional[int] = None) -> Dict[str, Any]:
        """
        Run Monte Carlo simulation to generate return distribution
        
        Args:
            expected_return: Annual expected return (e.g., 0.12 for 12%)
            risk: Annual volatility/risk (e.g., 0.20 for 20%)
            num_simulations: Number of simulations to run (default 10,000)
            time_horizon_years: Investment time horizon in years (default 1 year)
            seed: Optional RNG seed for reproducible results; None for non-deterministic.
            
        Returns:
            Dict with simulation results including:
            - simulated_returns: List of simulated returns
            - percentiles: Dict with 5th, 25th, 50th, 75th, 95th percentiles
            - probability_positive: Probability of positive returns
            - probability_loss_thresholds: Dict with probabilities of various loss levels
            - histogram_data: Binned data for histogram visualization
            - statistics: Mean, std, min, max of simulated returns
        """
        try:
            # Generate random returns using log-normal distribution (GBM)
            # Log-normal is more realistic: returns are bounded at -100% (can't lose more than you have)
            # and exhibit right-skewed distribution matching actual market behavior

            # Guard against zero or negative volatility
            risk_effective = max(float(risk), 0.01) if risk is not None else 0.01

            # GBM parameters with Ito correction
            # For log-normal terminal distribution:
            # ln(S_T/S_0) ~ N((mu - 0.5*sigma^2)*T, sigma*sqrt(T))
            # where mu = expected_return, sigma = volatility, T = time_horizon
            drift = (expected_return - 0.5 * risk_effective ** 2) * time_horizon_years
            diffusion = risk_effective * np.sqrt(time_horizon_years)

            # Generate simulated returns (optional seed for reproducibility)
            if seed is not None:
                np.random.seed(seed)

            # Generate log-returns from normal distribution
            log_returns = np.random.normal(drift, diffusion, num_simulations)

            # Convert to simple returns: R = exp(log_return) - 1
            # This ensures returns are bounded at -100% (minimum value is -1)
            simulated_returns = np.exp(log_returns) - 1
            
            # Calculate percentiles
            percentiles = {
                'p5': float(np.percentile(simulated_returns, 5)),
                'p25': float(np.percentile(simulated_returns, 25)),
                'p50': float(np.percentile(simulated_returns, 50)),  # Median
                'p75': float(np.percentile(simulated_returns, 75)),
                'p95': float(np.percentile(simulated_returns, 95)),
            }
            
            # Calculate probability of positive returns
            probability_positive = float(np.sum(simulated_returns > 0) / num_simulations * 100)
            
            # Calculate probability of various loss levels
            probability_loss_thresholds = {
                'loss_5pct': float(np.sum(simulated_returns < -0.05) / num_simulations * 100),
                'loss_10pct': float(np.sum(simulated_returns < -0.10) / num_simulations * 100),
                'loss_20pct': float(np.sum(simulated_returns < -0.20) / num_simulations * 100),
                'loss_30pct': float(np.sum(simulated_returns < -0.30) / num_simulations * 100),
            }
            
            # Create histogram data for visualization (30 bins)
            hist_counts, bin_edges = np.histogram(simulated_returns, bins=30)
            histogram_data = []
            for i in range(len(hist_counts)):
                bin_center = (bin_edges[i] + bin_edges[i+1]) / 2
                histogram_data.append({
                    'return': float(bin_center),
                    'return_pct': float(bin_center * 100),
                    'count': int(hist_counts[i]),
                    'frequency': float(hist_counts[i] / num_simulations * 100)
                })
            
            # Calculate statistics
            statistics = {
                'mean': float(np.mean(simulated_returns)),
                'std': float(np.std(simulated_returns)),
                'min': float(np.min(simulated_returns)),
                'max': float(np.max(simulated_returns)),
                'median': float(np.median(simulated_returns)),
            }
            
            # Generate probability statements for UI
            probability_statements = self._generate_probability_statements(
                percentiles, probability_positive, probability_loss_thresholds, time_horizon_years
            )
            
            return {
                'simulated_returns': simulated_returns.tolist()[:100],  # Return only first 100 for size
                'percentiles': percentiles,
                'probability_positive': probability_positive,
                'probability_loss_thresholds': probability_loss_thresholds,
                'histogram_data': histogram_data,
                'statistics': statistics,
                'probability_statements': probability_statements,
                'parameters': {
                    'expected_return': expected_return,
                    'risk': risk,
                    'num_simulations': num_simulations,
                    'time_horizon_years': time_horizon_years,
                    'seed': seed
                }
            }
            
        except Exception as e:
            logger.error(f"Error running Monte Carlo simulation: {e}")
            return self._get_fallback_monte_carlo()
    
    def _generate_probability_statements(self, 
                                        percentiles: Dict[str, float],
                                        probability_positive: float,
                                        probability_loss: Dict[str, float],
                                        time_horizon: float) -> List[str]:
        """Generate human-readable probability statements"""
        statements = []
        
        horizon_text = f"{int(time_horizon)} year" if time_horizon == 1 else f"{time_horizon:.1f} years"
        
        # Positive return statement
        statements.append(f"{probability_positive:.0f}% chance of positive returns over {horizon_text}")
        
        # Expected range statement
        statements.append(
            f"Expected range: {percentiles['p25']*100:.1f}% to {percentiles['p75']*100:.1f}% (50% confidence)"
        )
        
        # Wider range statement
        statements.append(
            f"Wider range: {percentiles['p5']*100:.1f}% to {percentiles['p95']*100:.1f}% (90% confidence)"
        )
        
        # Loss probability statements
        if probability_loss['loss_10pct'] > 5:
            statements.append(f"{probability_loss['loss_10pct']:.0f}% chance of losing more than 10%")
        
        if probability_loss['loss_20pct'] > 2:
            statements.append(f"{probability_loss['loss_20pct']:.0f}% chance of losing more than 20%")
        
        return statements
    
    def _get_fallback_monte_carlo(self) -> Dict[str, Any]:
        """Fallback Monte Carlo results when calculation fails"""
        return {
            'simulated_returns': [],
            'percentiles': {'p5': -0.15, 'p25': 0.0, 'p50': 0.10, 'p75': 0.20, 'p95': 0.35},
            'probability_positive': 65.0,
            'probability_loss_thresholds': {'loss_5pct': 20.0, 'loss_10pct': 10.0, 'loss_20pct': 3.0, 'loss_30pct': 1.0},
            'histogram_data': [],
            'statistics': {'mean': 0.10, 'std': 0.15, 'min': -0.30, 'max': 0.50, 'median': 0.10},
            'probability_statements': ['Unable to calculate probabilities'],
            'parameters': {'expected_return': 0.10, 'risk': 0.15, 'num_simulations': 0, 'time_horizon_years': 1.0, 'seed': None}
        }

    # ==================== NEW: Quality Score Metrics ====================
    
    def calculate_sortino_ratio(self, returns: pd.Series) -> Optional[float]:
        """
        Return above the risk free rate per unit of downside risk.

        Only months below the risk free rate count as risk. All months are in the
        denominator, which is the standard definition. None when no month fell below.
        """
        below_target = np.minimum(returns - self.risk_free_rate / 12, 0)
        downside_deviation = float(np.sqrt((below_target ** 2).mean()) * np.sqrt(12))
        if downside_deviation < 1e-12:
            return None
        return round((average_yearly_return(returns) - self.risk_free_rate) / downside_deviation, 3)
    
    def calculate_consistency_score(self, returns: pd.Series) -> float:
        """
        Score from 0 to 100 for how steady the growth is: 100 * exp(-risk / return).

        This is the app's own index. A portfolio that does not grow on average gets 0.
        """
        average = average_yearly_return(returns)
        if average <= 0:
            return 0.0
        return round(float(100 * np.exp(-yearly_risk(returns) / average)), 1)
    
    def calculate_risk_profile_compliance(self, 
                                         portfolio_risk: float, 
                                         risk_profile: str) -> float:
        """
        Calculate how well the portfolio risk matches the user's risk profile
        
        Uses UNIFIED configuration from risk_profile_config.py for consistency
        with portfolio generation and optimization.
        
        Args:
            portfolio_risk: Portfolio volatility (e.g., 0.20 for 20%)
            risk_profile: User's risk profile ('very-conservative' to 'very-aggressive')
            
        Returns:
            Compliance score (0-100), where 100 means perfect match
        """
        # Import unified configuration (single source of truth)
        from .risk_profile_config import get_quality_risk_range_for_profile
        
        # Get risk ranges from unified config (returns tuple: (min_risk, max_risk))
        min_risk, max_risk = get_quality_risk_range_for_profile(risk_profile)
        
        # Calculate ideal risk as midpoint of the range
        ideal_risk = (min_risk + max_risk) / 2.0
        
        # Perfect score if within ideal range
        if min_risk <= portfolio_risk <= max_risk:
            # Calculate how close to ideal
            distance_from_ideal = abs(portfolio_risk - ideal_risk)
            range_width = max_risk - min_risk
            
            # Score based on distance from ideal (closer = higher)
            compliance = 100 - (distance_from_ideal / range_width * 50)
        else:
            # Outside acceptable range - penalize
            if portfolio_risk < min_risk:
                distance = min_risk - portfolio_risk
            else:
                distance = portfolio_risk - max_risk
            
            # Penalize based on how far outside
            range_width = max_risk - min_risk
            penalty = min(50, (distance / range_width) * 100)
            compliance = 50 - penalty
        
        return round(max(0, min(100, float(compliance))), 1)
    
    def calculate_quality_score(self,
                               risk_profile: str,
                               diversification_score: float,
                               returns: pd.Series) -> Dict[str, Any]:
        """
        The app's own score from 0 to 100, from the portfolio's real monthly returns.

        Weights: risk profile match 40 %, Sortino ratio 30 %, diversification 20 %
        and consistency 10 %.

        Args:
            risk_profile: User's risk profile
            diversification_score: Pre-calculated diversification score (0-100)
            returns: Monthly returns of the portfolio
        Raises:
            ValueError: fewer than twelve months of returns.
        """
        if returns is None:
            raise ValueError("The quality score needs monthly returns")
        risk = summarize_returns(returns)['risk']
        sortino = self.calculate_sortino_ratio(returns)
        consistency = self.calculate_consistency_score(returns)
        risk_compliance = self.calculate_risk_profile_compliance(risk, risk_profile)
        
        # Normalize Sortino to 0-100 scale
        # Sortino of 0 = 0, Sortino of 2+ = 100
        sortino_normalized = 100 if sortino is None else min(100, max(0, sortino * 50))
        
        # Calculate weighted composite score
        weights = {
            'risk_profile_compliance': 0.40,
            'sortino_ratio': 0.30,
            'diversification': 0.20,
            'consistency': 0.10
        }
        
        composite_score = (
            risk_compliance * weights['risk_profile_compliance'] +
            sortino_normalized * weights['sortino_ratio'] +
            diversification_score * weights['diversification'] +
            consistency * weights['consistency']
        )
        
        # Factor breakdown for UI
        factor_breakdown = {
            'risk_profile_compliance': {
                'score': risk_compliance,
                'weight': weights['risk_profile_compliance'] * 100,
                'label': 'Risk Profile Match',
                'description': 'How well risk matches your profile'
            },
            'sortino_ratio': {
                'score': sortino_normalized,
                'raw_value': sortino,
                'weight': weights['sortino_ratio'] * 100,
                'label': 'Downside Protection',
                'description': 'Risk-adjusted return focusing on losses'
            },
            'diversification': {
                'score': diversification_score,
                'weight': weights['diversification'] * 100,
                'label': 'Diversification',
                'description': 'Spread across sectors and correlations'
            },
            'consistency': {
                'score': consistency,
                'weight': weights['consistency'] * 100,
                'label': 'Return Consistency',
                'description': 'Stability of returns over time'
            }
        }
        
        # Generate quality rating
        if composite_score >= 85:
            rating = 'Excellent'
            rating_color = 'green'
        elif composite_score >= 70:
            rating = 'Good'
            rating_color = 'blue'
        elif composite_score >= 55:
            rating = 'Fair'
            rating_color = 'yellow'
        else:
            rating = 'Needs Improvement'
            rating_color = 'red'
        
        return {
            'composite_score': round(composite_score, 1),
            'rating': rating,
            'rating_color': rating_color,
            'factor_breakdown': factor_breakdown,
            'weights_used': weights
        }
