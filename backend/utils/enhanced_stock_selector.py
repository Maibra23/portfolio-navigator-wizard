#!/usr/bin/env python3
"""
Enhanced Stock Selector
Supports enhanced portfolio generation with targeting parameters
"""

import logging
import pandas as pd
import numpy as np
from typing import Dict, List, Tuple, Optional
from collections import defaultdict
import random
from .portfolio_stock_selector import PortfolioStockSelector
from .dynamic_weighting_system import DynamicWeightingSystem

logger = logging.getLogger(__name__)

class EnhancedStockSelector(PortfolioStockSelector):
    """
    Enhanced Stock Selector that extends PortfolioStockSelector with:
    1. Support for return targeting
    2. Support for diversification targeting
    3. Support for dynamic stock count
    4. Enhanced sector weighting based on targets
    """
    
    def __init__(self, data_service=None):
        super().__init__(data_service)
        
        # Initialize dynamic weighting system
        self.dynamic_weighting = DynamicWeightingSystem()
        
        # Portfolio size mapping (compatibility with parent class)
        self.PORTFOLIO_SIZE = {
            'very-conservative': 4,
            'conservative': 4,
            'moderate': 4,
            'aggressive': 4,
            'very-aggressive': 4
        }
        
        # Enhanced sector categories with return potential mapping
        self.SECTOR_RETURN_POTENTIAL = {
            'technology': {'very-conservative': 0.04, 'conservative': 0.10, 'moderate': 0.13, 'aggressive': 0.20, 'very-aggressive': 0.35},
            'communication': {'very-conservative': 0.05, 'conservative': 0.11, 'moderate': 0.14, 'aggressive': 0.21, 'very-aggressive': 0.32},
            'healthcare': {'very-conservative': 0.06, 'conservative': 0.12, 'moderate': 0.15, 'aggressive': 0.18, 'very-aggressive': 0.28},
            'financial': {'very-conservative': 0.05, 'conservative': 0.09, 'moderate': 0.12, 'aggressive': 0.16, 'very-aggressive': 0.25},
            'consumer_staples': {'very-conservative': 0.06, 'conservative': 0.08, 'moderate': 0.10, 'aggressive': 0.13, 'very-aggressive': 0.18},
            'consumer_discretionary': {'very-conservative': 0.04, 'conservative': 0.09, 'moderate': 0.13, 'aggressive': 0.19, 'very-aggressive': 0.30},
            'industrial': {'very-conservative': 0.05, 'conservative': 0.10, 'moderate': 0.12, 'aggressive': 0.17, 'very-aggressive': 0.26},
            'energy': {'very-conservative': 0.03, 'conservative': 0.08, 'moderate': 0.11, 'aggressive': 0.18, 'very-aggressive': 0.28},
            'utilities': {'very-conservative': 0.06, 'conservative': 0.08, 'moderate': 0.10, 'aggressive': 0.12, 'very-aggressive': 0.16},
            'materials': {'very-conservative': 0.04, 'conservative': 0.09, 'moderate': 0.12, 'aggressive': 0.17, 'very-aggressive': 0.27},
            'real_estate': {'very-conservative': 0.06, 'conservative': 0.09, 'moderate': 0.11, 'aggressive': 0.14, 'very-aggressive': 0.20}
        }
        
        logger.info("🚀 Enhanced Stock Selector initialized")
    
    def _select_stocks_with_targeting(self, stocks: List[Dict], risk_profile: str, 
                                    portfolio_size: int, return_target: float = None,
                                    diversification_target: float = None) -> List[Dict]:
        """Select stocks with enhanced targeting logic"""
        
        # Enable return targeting for better portfolio performance
        if return_target:
            stocks = self._prioritize_stocks_by_return_potential(stocks, risk_profile, return_target)
        
        # Select diversified stocks
        selected_stocks = self._select_diversified_stocks_enhanced(
            stocks, risk_profile, portfolio_size, diversification_target
        )
        
        return selected_stocks
    
    def _create_dynamic_allocations(self, selected_stocks: List[Dict],
                                  return_target: Optional[float] = None,
                                  risk_range: Optional[Tuple[float, float]] = None) -> List[Dict]:
        """Create allocations using dynamic weighting with return AND risk targeting."""
        try:
            if not selected_stocks:
                return []

            # Fall back to equal-weight templates when no return target is provided
            if return_target is None:
                return self._create_simple_allocations(selected_stocks)

            limited_availability = len(selected_stocks) < 5

            # Pass risk_range to optimizer for multi-objective targeting
            optimal_weights, optimization_results = self.dynamic_weighting.calculate_optimal_weights(
                selected_stocks, return_target,
                limited_availability=limited_availability,
                risk_range=risk_range,
            )
            
            # Create allocations with dynamic weights
            allocations = []
            for i, stock in enumerate(selected_stocks):
                weight = optimal_weights[i] if i < len(optimal_weights) else 1.0 / len(selected_stocks)
                allocations.append({
                    'symbol': stock.get('symbol', 'UNKNOWN'),
                    'allocation': round(weight * 100, 1),  # Convert to percentage
                    'sector': stock.get('sector', 'Unknown')
                })
            
            # Rounded weights must still add up to exactly 100
            if allocations:
                total = sum(a['allocation'] for a in allocations)
                if abs(total - 100.0) > 1e-9:
                    largest = max(allocations, key=lambda a: a['allocation'])
                    rest = sum(a['allocation'] for a in allocations if a is not largest)
                    largest['allocation'] = round(100.0 - rest, 1)

            # Validate weights
            validation = self.dynamic_weighting.validate_weights(optimal_weights)
            if not validation['valid']:
                logger.warning(f"⚠️ Weight validation issues: {validation['issues']}")
            
            logger.debug(f"  📊 Dynamic weighting results:")
            logger.debug(f"    Portfolio return: {optimization_results.get('portfolio_return', 0):.2%}")
            logger.debug(f"    Portfolio risk: {optimization_results.get('portfolio_risk', 0):.2%}")
            logger.debug(f"    Return deviation: {optimization_results.get('return_deviation', 0):.3f}")
            logger.debug(f"    Tolerance used: {optimization_results.get('tolerance_used', 0):.1%}")
            logger.debug(f"    Above target stocks: {optimization_results.get('above_target_stocks', 0)}")
            logger.debug(f"    Below target stocks: {optimization_results.get('below_target_stocks', 0)}")
            
            return allocations
            
        except Exception as e:
            logger.error(f"❌ Dynamic allocation creation failed: {e}")
            # Fallback to simple equal weights
            return self._create_simple_allocations(selected_stocks)
    
    def _prioritize_stocks_by_return_potential(self, stocks: List[Dict], 
                                             risk_profile: str, return_target: float) -> List[Dict]:
        """Prioritize stocks from sectors that can achieve the return target"""
        
        # Calculate sector weights based on return potential
        sector_weights = {}
        for sector, potential_map in self.SECTOR_RETURN_POTENTIAL.items():
            sector_potential = potential_map.get(risk_profile, 0.10)
            
            # Higher weight for sectors closer to target return
            weight = max(0.1, 1.0 - abs(sector_potential - return_target))
            sector_weights[sector] = weight
        
        # Score and sort stocks without mutating the originals
        scored_stocks = []
        for stock in stocks:
            sector = stock.get('sector', 'Unknown')
            sector_weight = sector_weights.get(sector, 0.1)

            stock_return = stock['return']
            return_score = max(0.1, 1.0 - abs(stock_return - return_target))

            # Volatility has to count as well. Scoring on return alone picks a
            # share whose return is near the target whatever its risk, so a
            # low-risk profile ends up holding high-volatility shares and the
            # finished portfolio sits above its own ceiling. The target is the
            # middle of the profile's portfolio range.
            vol_lo, vol_hi = self.RISK_PROFILE_VOLATILITY.get(risk_profile, (0.22, 0.32))
            vol_target = (vol_lo + vol_hi) / 2.0
            stock_vol = stock.get('volatility') or 0.0
            vol_score = max(0.1, 1.0 - abs(stock_vol - vol_target))

            targeting_score = sector_weight * 0.4 + return_score * 0.3 + vol_score * 0.3

            scored_stocks.append({**stock, 'targeting_score': targeting_score})

        # Sort by targeting score (descending) — new list, no mutation
        scored_stocks.sort(key=lambda x: x.get('targeting_score', 0.1), reverse=True)

        logger.debug(f"  Prioritized {len(scored_stocks)} stocks by return potential")
        return scored_stocks
    
    def _select_diversified_stocks_enhanced(self, stocks: List[Dict], risk_profile: str, 
                                          portfolio_size: int, diversification_target: float = None) -> List[Dict]:
        """Enhanced diversified stock selection with targeting support"""
        
        selected_stocks = []
        sector_count = defaultdict(int)
        
        # Group stocks by sector
        stocks_by_sector = defaultdict(list)
        for stock in stocks:
            sector = stock.get('sector', 'Unknown')
            if sector != 'Unknown':
                stocks_by_sector[sector].append(stock)
        
        # Calculate optimal sector distribution based on diversification target
        if diversification_target:
            sector_distribution = self._calculate_optimal_sector_distribution(
                len(stocks_by_sector), portfolio_size, diversification_target
            )
        else:
            # Default distribution
            sector_distribution = {sector: 1 for sector in list(stocks_by_sector.keys())[:portfolio_size]}
        
        # Select stocks from each sector
        for sector, target_count in sector_distribution.items():
            if len(selected_stocks) >= portfolio_size:
                break
                
            if sector in stocks_by_sector:
                sector_stocks = stocks_by_sector[sector]
                
                # Sort by targeting score if available
                if sector_stocks and 'targeting_score' in sector_stocks[0]:
                    sector_stocks.sort(key=lambda x: x.get('targeting_score', 0), reverse=True)
                
                # Select best stocks from this sector
                for _ in range(min(target_count, len(sector_stocks))):
                    if len(selected_stocks) >= portfolio_size:
                        break
                    
                    stock = sector_stocks.pop(0)
                    selected_stocks.append(stock)
                    sector_count[sector] += 1
        
        # If we need more stocks, fill from remaining stocks
        remaining_stocks = [s for stock_list in stocks_by_sector.values() for s in stock_list]
        remaining_stocks = [s for s in remaining_stocks if s not in selected_stocks]
        
        while len(selected_stocks) < portfolio_size and remaining_stocks:
            # Sort by targeting score if available
            if remaining_stocks and 'targeting_score' in remaining_stocks[0]:
                remaining_stocks.sort(key=lambda x: x.get('targeting_score', 0), reverse=True)
            
            stock = remaining_stocks.pop(0)
            selected_stocks.append(stock)
        
        logger.debug(f"  🎯 Selected {len(selected_stocks)} stocks from {len(set(s.get('sector', 'Unknown') for s in selected_stocks))} sectors")
        return selected_stocks
    
    def _calculate_optimal_sector_distribution(self, available_sectors: int, 
                                             portfolio_size: int, diversification_target: float) -> Dict[str, int]:
        """Calculate optimal sector distribution based on diversification target"""
        
        # Higher diversification target = more sectors, fewer stocks per sector
        # Lower diversification target = fewer sectors, more stocks per sector
        
        if diversification_target >= 90:
            # High diversification: use many sectors, 1-2 stocks per sector
            sectors_to_use = min(available_sectors, portfolio_size)
            stocks_per_sector = max(1, portfolio_size // sectors_to_use)
            remainder = portfolio_size % sectors_to_use
            
        elif diversification_target >= 75:
            # Medium-high diversification: balanced approach
            sectors_to_use = min(available_sectors, max(3, portfolio_size // 2))
            stocks_per_sector = max(1, portfolio_size // sectors_to_use)
            remainder = portfolio_size % sectors_to_use
            
        else:
            # Lower diversification: fewer sectors, more concentration
            sectors_to_use = min(available_sectors, max(2, portfolio_size // 3))
            stocks_per_sector = max(1, portfolio_size // sectors_to_use)
            remainder = portfolio_size % sectors_to_use
        
        # Create distribution
        distribution = {}
        sector_names = list(range(sectors_to_use))  # Use indices as sector names
        
        for i, sector in enumerate(sector_names):
            count = stocks_per_sector
            if i < remainder:  # Distribute remainder stocks
                count += 1
            distribution[f'sector_{sector}'] = count
        
        return distribution
    
    def _create_simple_allocations(self, selected_stocks: List[Dict], portfolio_index: int = None) -> List[Dict]:
        """Create allocations using expanded template system with 15-20 templates per stock count"""
        if not selected_stocks:
            return []
        
        import random
        import time
        
        num_stocks = len(selected_stocks)
        
        # Expanded allocation templates for 3 and 4 stock portfolios
        ALLOCATION_TEMPLATES = {
            3: [
                # Equal weight variations
                [33, 33, 34], [34, 33, 33], [33, 34, 33], [33.3, 33.3, 33.4],
                # Balanced patterns
                [35, 35, 30], [40, 30, 30], [30, 40, 30], [38, 32, 30], [32, 38, 30],
                # Concentrated patterns
                [50, 30, 20], [45, 35, 20], [40, 40, 20], [48, 28, 24], [42, 38, 20],
                # Growth-focused patterns
                [60, 25, 15], [55, 30, 15], [50, 35, 15], [58, 28, 14], [52, 32, 16],
                # Conservative patterns
                [36, 32, 32], [34, 34, 32], [32, 36, 32],
                # Specialized patterns
                [45, 30, 25], [40, 35, 25], [35, 40, 25], [43, 32, 25], [37, 38, 25]
            ],
            4: [
                # Equal weight variations
                [25, 25, 25, 25], [26, 25, 25, 24], [25, 26, 25, 24], [25, 25, 26, 24],
                # Balanced concentrated
                [35, 25, 25, 15], [30, 30, 25, 15], [25, 30, 30, 15], [32, 28, 25, 15], [28, 32, 25, 15],
                # Growth-focused
                [40, 25, 20, 15], [35, 30, 20, 15], [30, 35, 20, 15], [38, 27, 20, 15], [33, 32, 20, 15],
                # Conservative spread
                [30, 25, 25, 20], [25, 30, 25, 20], [25, 25, 30, 20], [28, 27, 25, 20], [27, 28, 25, 20],
                # Specialized
                [35, 30, 20, 15], [30, 35, 20, 15], [25, 35, 25, 15], [33, 32, 20, 15], [28, 37, 20, 15],
                # High concentration
                [45, 20, 18, 17], [50, 20, 15, 15], [42, 22, 18, 18], [48, 18, 17, 17]
            ]
        }
        
        # Only support 3 and 4 stock portfolios
        if num_stocks not in [3, 4]:
            # Fallback to equal weight for unexpected stock counts
            base_weight = 100.0 / num_stocks
            weights = [round(base_weight, 1) for _ in range(num_stocks)]
            # Adjust last weight to ensure sum is 100
            total = sum(weights[:-1])
            weights[-1] = round(100.0 - total, 1)
        else:
            # Use portfolio_index and current time for truly random selection
            if portfolio_index is not None:
                # Create unique seed based on portfolio index and current time
                seed_value = int(time.time() * 1000000) + (portfolio_index * 12345) + num_stocks * 789
                random.seed(seed_value)
            
            # Select random template from expanded pool; prefer non-equal-weight to reduce 33/25% clustering
            templates = ALLOCATION_TEMPLATES.get(num_stocks, [])
            if templates:
                equal_weight_pct = 100.0 / num_stocks
                band = 3.0  # treat as equal-weight if each weight within ±3% of 100/n
                non_equal = [
                    t for t in templates
                    if not all(equal_weight_pct - band <= w <= equal_weight_pct + band for w in t)
                ]
                pool = non_equal if non_equal else templates
                weights = list(random.choice(pool))
            else:
                # Fallback to equal weight if no templates available
                base_weight = 100.0 / num_stocks
                weights = [round(base_weight, 1) for _ in range(num_stocks)]
            
            # Normalize to sum to exactly 100%
            total = sum(weights)
            if abs(total - 100.0) > 0.1:
                # Adjust weights proportionally
                factor = 100.0 / total
                weights = [round(w * factor, 1) for w in weights]
            
            # Final adjustment to ensure exact sum
            total = sum(weights)
            diff = 100.0 - total
            if abs(diff) > 0.01:
                # Add/subtract from largest weight to fix rounding
                max_idx = weights.index(max(weights))
                weights[max_idx] = round(weights[max_idx] + diff, 1)
        
        # Create allocations
        allocations = []
        for i, stock in enumerate(selected_stocks):
            allocation = {
                'symbol': stock.get('ticker', stock.get('symbol', 'UNKNOWN')),
                'allocation': weights[i],
                'sector': stock.get('sector', 'Unknown')  # FIXED: Preserve sector information
            }
            allocations.append(allocation)
        
        # Ensure sum is exactly 100%.
        # The remainder is given to the largest holding, so the correction is
        # never visible as an odd weight on a tiny position. Any difference is
        # corrected: three weights of 33.3 add up to 99.9, which is off by
        # exactly 0.1 and was previously left uncorrected.
        if allocations:
            total = sum(a['allocation'] for a in allocations)
            if abs(total - 100.0) > 1e-9:
                largest = max(allocations, key=lambda a: a['allocation'])
                rest = sum(a['allocation'] for a in allocations if a is not largest)
                largest['allocation'] = round(100.0 - rest, 1)
        
        return allocations
