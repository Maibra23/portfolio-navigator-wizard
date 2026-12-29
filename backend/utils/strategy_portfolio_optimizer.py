#!/usr/bin/env python3
"""
Strategy Portfolio Optimizer
Generates strategy-specific portfolios with Pure vs Personalized variants
"""

import logging
import random
import numpy as np
import pandas as pd
from typing import Dict, List, Tuple, Optional
from datetime import datetime
from collections import defaultdict
import sys
import os

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from .portfolio_stock_selector import PortfolioStockSelector
from .port_analytics import PortfolioAnalytics
from . import portfolio_cache_keys as cache_keys
from .redis_first_data_service import is_fund
from .redis_portfolio_manager import RedisPortfolioManager
from .return_metrics import MIN_MONTHS, cached_average_return, returns_from_prices, summarize_returns

logger = logging.getLogger(__name__)

class StrategyPortfolioOptimizer:
    """Generates strategy-specific portfolios with Pure vs Personalized variants
    
    Optimized version with:
    - Stock pool caching (loads all tickers once)
    - Pre-generation support
    - Redis storage and retrieval
    - Fast cache-first operation
    """
    
    def __init__(self, data_service=None, redis_manager=None):
        self.data_service = data_service
        self.redis_manager = redis_manager
        self.stock_selector = PortfolioStockSelector(data_service) if data_service else None
        self.portfolio_analytics = PortfolioAnalytics()
        
        # Strategy configuration
        self.STRATEGIES = {
            'diversification': {'name': 'Diversification', 'description': 'Low correlation, balanced sector exposure'},
            'risk': {'name': 'Risk Minimization', 'description': 'Low volatility, defensive positioning'},
            'return': {'name': 'Return Maximization', 'description': 'High expected return, growth focus'}
        }
        
        # Risk profile constraints
        self.RISK_PROFILE_CONSTRAINTS = {
            'very-conservative': {'max_volatility': 0.22, 'max_single_stock_weight': 0.30, 'min_sectors': 4},
            'conservative': {'max_volatility': 0.26, 'max_single_stock_weight': 0.35, 'min_sectors': 4},
            'moderate': {'max_volatility': 0.32, 'max_single_stock_weight': 0.40, 'min_sectors': 3},
            'aggressive': {'max_volatility': 0.42, 'max_single_stock_weight': 0.45, 'min_sectors': 3},
            'very-aggressive': {'max_volatility': 1.0, 'max_single_stock_weight': 0.50, 'min_sectors': 3}
        }
        
        self.PORTFOLIOS_PER_STRATEGY = 6  # Generate 6 portfolios per strategy for better variety
        
        # Stock pool caching - loads all stocks once
        self._stock_pool_cache = None
        self._cache_timestamp = None
        self._cache_ttl_seconds = 3600  # 1 hour TTL
    
    def _generate_pure_strategy_portfolios(self, strategy: str) -> List[Dict]:
        """Generate Pure Strategy portfolios with NO risk profile constraints"""
        logger.info(f"🔓 Generating Pure Strategy portfolios for '{strategy}' (unconstrained)")
        
        portfolios = []
        strategy_config = self.STRATEGIES[strategy]
        used_compositions = set()  # Enforce unique ticker compositions within pure set
        
        for portfolio_id in range(self.PORTFOLIOS_PER_STRATEGY):
            try:
                # Retry a few times to avoid duplicate compositions
                success = False
                for attempt in range(5):
                    seed = self._generate_strategy_seed(strategy, portfolio_id + attempt * 13, is_pure=True)
                    random.seed(seed)
                    
                    selected_stocks = self._select_stocks_for_strategy_pure(strategy, portfolio_id + attempt)
                    if not selected_stocks:
                        continue
                    
                    allocations = self._create_strategy_allocations(selected_stocks, strategy, is_pure=True, portfolio_id=portfolio_id + attempt)
                    # Enforce ETF / Unknown sector filtering defensively
                    allocations = [a for a in allocations if a.get('sector') not in (None, 'Unknown')]
                    # Composition key
                    comp = tuple(sorted(a.get('symbol') for a in allocations))
                    if comp and comp not in used_compositions and len(comp) >= 2:
                        used_compositions.add(comp)
                        metrics = self._calculate_strategy_portfolio_metrics(allocations, strategy)
                        portfolio = {
                            'id': f"pure_{strategy}_{portfolio_id}",
                            'name': f"Pure {strategy_config['name']} Portfolio {portfolio_id + 1}",
                            'description': f"Unconstrained {strategy_config['description']} portfolio",
                            'strategy': strategy,
                            'type': 'pure',
                            'risk_profile': None,
                            'allocations': allocations,
                            'metrics': metrics,
                            'generated_at': datetime.now().isoformat(),
                            'constraints_applied': 'none'
                        }
                        portfolios.append(portfolio)
                        success = True
                        break
                if not success:
                    logger.warning(f"⚠️ Could not generate unique composition for pure {strategy} portfolio {portfolio_id}")
                
            except Exception as e:
                logger.error(f"❌ Failed to generate Pure Strategy portfolio {portfolio_id}: {e}")
                continue
        
        logger.info(f"✅ Generated {len(portfolios)} Pure Strategy portfolios for '{strategy}'")
        return portfolios
    
    def _generate_personalized_strategy_portfolios(self, strategy: str, risk_profile: str) -> List[Dict]:
        """Generate Personalized Strategy portfolios with risk profile constraints"""
        logger.info(f"🎯 Generating Personalized Strategy portfolios for '{strategy}' + '{risk_profile}'")
        
        portfolios = []
        strategy_config = self.STRATEGIES[strategy]
        risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
        
        for portfolio_id in range(self.PORTFOLIOS_PER_STRATEGY):
            try:
                seed = self._generate_strategy_seed(strategy, portfolio_id, is_pure=False, risk_profile=risk_profile)
                random.seed(seed)
                
                selected_stocks = self._select_stocks_for_strategy_personalized(strategy, risk_profile, portfolio_id)
                if not selected_stocks:
                    continue
                
                allocations = self._create_strategy_allocations(selected_stocks, strategy, is_pure=False, risk_profile=risk_profile, portfolio_id=portfolio_id)
                metrics = self._calculate_strategy_portfolio_metrics(allocations, strategy)
                
                portfolio = {
                    'id': f"personalized_{strategy}_{risk_profile}_{portfolio_id}",
                    'name': f"Personalized {strategy_config['name']} Portfolio {portfolio_id + 1}",
                    'description': f"{strategy_config['description']} portfolio adjusted for {risk_profile} risk profile",
                    'strategy': strategy,
                    'type': 'personalized',
                    'risk_profile': risk_profile,
                    'allocations': allocations,
                    'metrics': metrics,
                    'generated_at': datetime.now().isoformat(),
                    'constraints_applied': f"strategy_{strategy}_risk_{risk_profile}"
                }
                
                portfolios.append(portfolio)
                
            except Exception as e:
                logger.error(f"❌ Failed to generate Personalized Strategy portfolio {portfolio_id}: {e}")
                continue
        
        logger.info(f"✅ Generated {len(portfolios)} Personalized Strategy portfolios for '{strategy}' + '{risk_profile}'")
        return portfolios
    
    def _select_stocks_for_strategy_pure(self, strategy: str, portfolio_id: int) -> List[Dict]:
        """Select stocks for Pure Strategy portfolio (no risk profile constraints)"""
        try:
            available_stocks = self._get_available_stocks()
            if not available_stocks:
                return []
            
            # FIRST: Filter out negative returns
            available_stocks = self._filter_negative_returns(available_stocks)
            if not available_stocks:
                logger.warning(f"⚠️ No stocks with positive returns available for {strategy} strategy")
                return []
            
            if strategy == 'diversification':
                return self._filter_for_diversification_pure(available_stocks, portfolio_id)
            elif strategy == 'risk':
                return self._filter_for_risk_pure(available_stocks, portfolio_id)
            elif strategy == 'return':
                return self._filter_for_return_pure(available_stocks, portfolio_id)
            else:
                logger.error(f"❌ Unknown strategy: {strategy}")
                return []
                
        except Exception as e:
            logger.error(f"❌ Error selecting stocks for Pure Strategy: {e}")
            return []
    
    def _select_stocks_for_strategy_personalized(self, strategy: str, risk_profile: str, portfolio_id: int) -> List[Dict]:
        """Select stocks for Personalized Strategy portfolio (with risk profile constraints)"""
        try:
            available_stocks = self._get_available_stocks()
            if not available_stocks:
                return []
            
            constrained_stocks = self._apply_risk_profile_constraints(available_stocks, risk_profile)
            
            if strategy == 'diversification':
                return self._filter_for_diversification_personalized(constrained_stocks, risk_profile, portfolio_id)
            elif strategy == 'risk':
                return self._filter_for_risk_personalized(constrained_stocks, risk_profile, portfolio_id)
            elif strategy == 'return':
                return self._filter_for_return_personalized(constrained_stocks, risk_profile, portfolio_id)
            else:
                logger.error(f"❌ Unknown strategy: {strategy}")
                return []
                
        except Exception as e:
            logger.error(f"❌ Error selecting stocks for Personalized Strategy: {e}")
            return []
    
    def _filter_for_diversification_pure(self, stocks: List[Dict], portfolio_id: int) -> List[Dict]:
        """Filter stocks for Pure Diversification strategy"""
        try:
            df = pd.DataFrame(stocks)
            if 'sector' not in df.columns:
                return self._select_diversified_stocks_basic(df.to_dict('records'), 5)
            
            if 'volatility' in df.columns:
                df = df[df['volatility'] <= 0.8]
            
            selected_stocks = self._select_diversified_stocks_by_sector(df, 5, portfolio_id, 3, 'diversification')
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in Pure Diversification filtering: {e}")
            return self._select_diversified_stocks_basic(stocks, 5)
    
    def _filter_for_risk_pure(self, stocks: List[Dict], portfolio_id: int) -> List[Dict]:
        """Filter stocks for Pure Risk strategy"""
        try:
            df = pd.DataFrame(stocks)
            
            if 'volatility' in df.columns:
                volatility_threshold = df['volatility'].quantile(0.3)
                df = df[df['volatility'] <= volatility_threshold]
            
            defensive_sectors = ['utilities', 'consumer_staples', 'healthcare', 'real_estate']
            df['defensive_score'] = df['sector'].apply(
                lambda x: 1 if any(def_sector in str(x).lower() for def_sector in defensive_sectors) else 0
            )
            
            df = df.sort_values(['defensive_score', 'volatility'], ascending=[False, True])
            selected_stocks = self._select_diversified_stocks_by_sector(df, 5, portfolio_id, 3, 'risk')
            
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in Pure Risk filtering: {e}")
            return self._select_diversified_stocks_basic(stocks, 5)
    
    def _filter_for_return_pure(self, stocks: List[Dict], portfolio_id: int) -> List[Dict]:
        """Filter stocks for Pure Return strategy"""
        try:
            df = pd.DataFrame(stocks)
            
            # Ensure no negative returns (already filtered, but double-check)
            if 'expected_return' in df.columns:
                df = df[df['expected_return'] > 0]
                if len(df) == 0:
                    logger.warning("⚠️ No stocks with positive returns after filtering")
                    return []
            
            if 'expected_return' in df.columns:
                return_threshold = df['expected_return'].quantile(0.6)
                df = df[df['expected_return'] >= return_threshold]
            
            growth_sectors = ['technology', 'healthcare', 'consumer_discretionary', 'communication']
            df['growth_score'] = df['sector'].apply(
                lambda x: 1 if any(growth_sector in str(x).lower() for growth_sector in growth_sectors) else 0
            )
            
            df = df.sort_values(['growth_score', 'expected_return'], ascending=[False, False])
            selected_stocks = self._select_diversified_stocks_by_sector(df, 5, portfolio_id, 3, 'return')
            
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in Pure Return filtering: {e}")
            return self._select_diversified_stocks_basic(stocks, 5)
    
    def _filter_for_diversification_personalized(self, stocks: List[Dict], risk_profile: str, portfolio_id: int) -> List[Dict]:
        """Filter stocks for Personalized Diversification strategy"""
        try:
            df = pd.DataFrame(stocks)
            risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
            
            if 'volatility' in df.columns:
                max_vol = risk_constraints['max_volatility']
                df = df[df['volatility'] <= max_vol]
            
            min_sectors = risk_constraints['min_sectors']
            selected_stocks = self._select_diversified_stocks_by_sector(df, 5, portfolio_id, min_sectors, 'diversification')
            
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in Personalized Diversification filtering: {e}")
            return self._select_diversified_stocks_basic(stocks, 5)
    
    def _filter_for_risk_personalized(self, stocks: List[Dict], risk_profile: str, portfolio_id: int) -> List[Dict]:
        """Filter stocks for Personalized Risk strategy"""
        try:
            df = pd.DataFrame(stocks)
            risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
            
            if 'volatility' in df.columns:
                max_vol = risk_constraints['max_volatility']
                df = df[df['volatility'] <= max_vol]
            
            defensive_sectors = ['utilities', 'consumer_staples', 'healthcare', 'real_estate']
            df['defensive_score'] = df['sector'].apply(
                lambda x: 1 if any(def_sector in str(x).lower() for def_sector in defensive_sectors) else 0
            )
            
            df = df.sort_values(['defensive_score', 'volatility'], ascending=[False, True])
            min_sectors = risk_constraints['min_sectors']
            selected_stocks = self._select_diversified_stocks_by_sector(df, 5, portfolio_id, min_sectors, 'risk')
            
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in Personalized Risk filtering: {e}")
            return self._select_diversified_stocks_basic(stocks, 5)
    
    def _filter_for_return_personalized(self, stocks: List[Dict], risk_profile: str, portfolio_id: int) -> List[Dict]:
        """Filter stocks for Personalized Return strategy"""
        try:
            df = pd.DataFrame(stocks)
            risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
            
            # Ensure no negative returns (already filtered, but double-check)
            if 'expected_return' in df.columns:
                df = df[df['expected_return'] > 0]
                if len(df) == 0:
                    logger.warning("⚠️ No stocks with positive returns after filtering")
                    return []
            
            if 'volatility' in df.columns:
                max_vol = risk_constraints['max_volatility']
                df = df[df['volatility'] <= max_vol]
            
            if 'expected_return' in df.columns:
                return_threshold = df['expected_return'].quantile(0.5)
                df = df[df['expected_return'] >= return_threshold]
            
            growth_sectors = ['technology', 'healthcare', 'consumer_discretionary', 'communication']
            df['growth_score'] = df['sector'].apply(
                lambda x: 1 if any(growth_sector in str(x).lower() for growth_sector in growth_sectors) else 0
            )
            
            df = df.sort_values(['growth_score', 'expected_return'], ascending=[False, False])
            min_sectors = risk_constraints['min_sectors']
            selected_stocks = self._select_diversified_stocks_by_sector(df, 5, portfolio_id, min_sectors, 'return')
            
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in Personalized Return filtering: {e}")
            return self._select_diversified_stocks_basic(stocks, 5)
    
    def _filter_negative_returns(self, stocks: List[Dict]) -> List[Dict]:
        """Filter out stocks with negative expected returns - STRICT NO NEGATIVE RETURNS"""
        if not stocks:
            return []
        
        try:
            # Filter out any stock with negative or zero expected return
            positive_return_stocks = [
                s for s in stocks 
                if s.get('expected_return', 0) > 0
            ]
            
            filtered_count = len(stocks) - len(positive_return_stocks)
            if filtered_count > 0:
                logger.info(f"🚫 Filtered out {filtered_count} stocks with non-positive returns")
            
            return positive_return_stocks
            
        except Exception as e:
            logger.error(f"❌ Error filtering negative returns: {e}")
            return stocks
    
    def _apply_risk_profile_constraints(self, stocks: List[Dict], risk_profile: str) -> List[Dict]:
        """Apply risk profile constraints to stock selection"""
        try:
            # FIRST: Filter out negative returns
            stocks = self._filter_negative_returns(stocks)
            
            risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
            df = pd.DataFrame(stocks)
            
            if 'volatility' in df.columns:
                max_vol = risk_constraints['max_volatility']
                df = df[df['volatility'] <= max_vol]
            
            logger.debug(f"✅ Applied risk profile constraints for {risk_profile}: {len(df)} stocks remain")
            return df.to_dict('records')
            
        except Exception as e:
            logger.error(f"❌ Error applying risk profile constraints: {e}")
            return stocks
    
    def _select_diversified_stocks_by_sector(self, df: pd.DataFrame, count: int, portfolio_id: int, min_sectors: int = 3, strategy: str = 'diversification') -> List[Dict]:
        """Select stocks ensuring sector diversity"""
        if len(df) < count:
            return df.to_dict('records')
        
        try:
            # Use portfolio_id as seed for deterministic but diverse selection
            random.seed(portfolio_id)
            
            # Shuffle sectors to get variety across portfolios
            sectors = df['sector'].unique()
            sectors = list(sectors)
            random.shuffle(sectors)
            if len(sectors) < min_sectors:
                min_sectors = len(sectors)
            
            selected_stocks = []
            sectors_per_stock = max(1, count // min_sectors)
            
            for sector in sectors[:min_sectors]:
                sector_stocks = df[df['sector'] == sector]
                if len(sector_stocks) > 0:
                    # Shuffle and select to get variety
                    sector_list = sector_stocks.to_dict('records')
                    random.shuffle(sector_list)
                    selected_stocks.extend(sector_list[:sectors_per_stock])
            
            if len(selected_stocks) < count:
                # Get symbols of already selected stocks
                selected_symbols = [stock.get('symbol', '') for stock in selected_stocks]
                # Filter out already selected stocks
                remaining_stocks = df[~df['symbol'].isin(selected_symbols)]
                additional_needed = count - len(selected_stocks)
                if len(remaining_stocks) > 0:
                    remaining_list = remaining_stocks.to_dict('records')
                    random.shuffle(remaining_list)
                    selected_stocks.extend(remaining_list[:additional_needed])
            
            selected_stocks = selected_stocks[:count]
            stock_symbols = [s.get('symbol', 'UNKNOWN') for s in selected_stocks]
            logger.info(f"✅ Selected {len(selected_stocks)} stocks from {min_sectors} sectors: {stock_symbols}")
            return selected_stocks
            
        except Exception as e:
            logger.error(f"❌ Error in sector-based stock selection: {e}")
            return df.head(count).to_dict('records')
    
    def _select_diversified_stocks_basic(self, stocks: List[Dict], count: int) -> List[Dict]:
        """Basic stock selection when advanced filtering fails"""
        if len(stocks) <= count:
            return stocks
        return stocks[:count]
    
    def _create_strategy_allocations(self, stocks: List[Dict], strategy: str, 
                                   is_pure: bool, risk_profile: str = None, portfolio_id: int = 0) -> List[Dict]:
        """
        Create portfolio allocations using strategy-specific weighting logic.
        
        - Diversification: sector-balanced allocations
        - Risk: inverse-volatility weighting (with risk-profile caps when personalized)
        - Return: return-proportional weighting (with risk-profile caps when personalized)
        
        Falls back to equal-weighted allocations on error.
        """
        if not stocks:
            return []
        
        try:
            # Normalize stock data to ensure required fields are present
            normalized_stocks = []
            for stock in stocks:
                normalized_stock = {
                    'symbol': stock.get('symbol', stock.get('ticker', 'UNKNOWN')),
                    'name': stock.get('name', stock.get('company_name', stock.get('symbol', 'Unknown'))),
                    'sector': stock.get('sector', 'Unknown'),
                    'volatility': stock['volatility'],
                    'expected_return': stock['expected_return'],
                }
                normalized_stocks.append(normalized_stock)
            
            # Strategy-specific allocation
            if strategy == 'diversification':
                allocations = self._create_diversification_allocations(normalized_stocks, is_pure, risk_profile)
            elif strategy == 'risk':
                allocations = self._create_risk_allocations(normalized_stocks, is_pure, risk_profile)
            elif strategy == 'return':
                allocations = self._create_return_allocations(normalized_stocks, is_pure, risk_profile)
            else:
                logger.warning(f"⚠️ Unknown strategy '{strategy}', using equal-weight allocations")
                allocations = self._create_equal_allocations(normalized_stocks)
            
            # Validate allocations (sum to 1.0, respect risk constraints when provided)
            if not self._validate_allocations(allocations, risk_profile):
                logger.warning(
                    f"⚠️ Strategy allocations failed validation (total={sum(a['allocation'] for a in allocations):.4f}), "
                    f"falling back to equal-weight allocations"
                )
                return self._create_equal_allocations(normalized_stocks)
            
            logger.info(f"✅ Created allocations using strategy-specific logic for {strategy} strategy ({len(allocations)} stocks)")
            return allocations
            
        except Exception as e:
            logger.error(f"❌ Error creating strategy allocations for {strategy}: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return self._create_equal_allocations(stocks)
    
    def _create_diversification_allocations(self, stocks: List[Dict], is_pure: bool, risk_profile: str = None) -> List[Dict]:
        """Create allocations optimized for diversification strategy"""
        try:
            sector_groups = defaultdict(list)
            for stock in stocks:
                sector = stock.get('sector', 'Unknown')
                sector_groups[sector].append(stock)
            
            num_sectors = len(sector_groups)
            if num_sectors == 0:
                return self._create_equal_allocations(stocks)
            
            sector_weight = 1.0 / num_sectors
            allocations = []
            
            for sector, sector_stocks in sector_groups.items():
                stock_weight = sector_weight / len(sector_stocks)
                for stock in sector_stocks:
                    allocations.append({
                        'symbol': stock.get('symbol', 'UNKNOWN'),
                        'allocation': stock_weight,
                        'sector': sector
                    })
            
            return allocations
            
        except Exception as e:
            logger.error(f"❌ Error in diversification allocations: {e}")
            return self._create_equal_allocations(stocks)
    
    def _create_risk_allocations(self, stocks: List[Dict], is_pure: bool, risk_profile: str = None) -> List[Dict]:
        """Create allocations optimized for risk minimization strategy"""
        try:
            sorted_stocks = sorted(stocks, key=lambda x: x.get('volatility', 1.0))
            
            if is_pure:
                total_inverse_vol = sum(1.0 / max(stock.get('volatility', 0.01), 0.01) for stock in sorted_stocks)
                
                allocations = []
                for stock in sorted_stocks:
                    inverse_vol = 1.0 / max(stock.get('volatility', 0.01), 0.01)
                    weight = inverse_vol / total_inverse_vol
                    allocations.append({
                        'symbol': stock.get('symbol', 'UNKNOWN'),
                        'allocation': weight,
                        'sector': stock.get('sector', 'Unknown')
                    })
                
                return allocations
            else:
                return self._create_constrained_risk_allocations(sorted_stocks, risk_profile)
                
        except Exception as e:
            logger.error(f"❌ Error in risk allocations: {e}")
            return self._create_equal_allocations(stocks)
    
    def _create_return_allocations(self, stocks: List[Dict], is_pure: bool, risk_profile: str = None) -> List[Dict]:
        """Create allocations optimized for return maximization strategy"""
        try:
            sorted_stocks = sorted(stocks, key=lambda x: x.get('expected_return', 0.0), reverse=True)
            
            if is_pure:
                total_return = sum(max(stock.get('expected_return', 0.0), 0.0) for stock in sorted_stocks)
                
                if total_return <= 0:
                    return self._create_equal_allocations(stocks)
                
                allocations = []
                for stock in sorted_stocks:
                    return_value = max(stock.get('expected_return', 0.0), 0.0)
                    weight = return_value / total_return
                    allocations.append({
                        'symbol': stock.get('symbol', 'UNKNOWN'),
                        'allocation': weight,
                        'sector': stock.get('sector', 'Unknown')
                    })
                
                return allocations
            else:
                return self._create_constrained_return_allocations(sorted_stocks, risk_profile)
                
        except Exception as e:
            logger.error(f"❌ Error in return allocations: {e}")
            return self._create_equal_allocations(stocks)
    
    def _create_equal_allocations(self, stocks: List[Dict]) -> List[Dict]:
        """Create equal-weighted allocations"""
        if not stocks:
            return []
        
        weight_per_stock = 1.0 / len(stocks)
        return [
            {
                'symbol': stock.get('symbol', 'UNKNOWN'),
                'allocation': weight_per_stock,
                'sector': stock.get('sector', 'Unknown')
            }
            for stock in stocks
        ]
    
    def _create_constrained_risk_allocations(self, stocks: List[Dict], risk_profile: str) -> List[Dict]:
        """Create risk allocations with risk profile constraints using iterative capping"""
        try:
            risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
            max_single_weight = risk_constraints.get('max_single_stock_weight', 0.4)
            
            # Calculate initial inverse-volatility weights
            weights = {}
            for stock in stocks:
                symbol = stock.get('symbol', 'UNKNOWN')
                inverse_vol = 1.0 / max(stock.get('volatility', 0.01), 0.01)
                weights[symbol] = {'weight': inverse_vol, 'stock': stock, 'capped': False}
            
            # Iterative capping and redistribution
            allocations = self._iterative_cap_and_normalize(weights, max_single_weight)
            
            return allocations
            
        except Exception as e:
            logger.error(f"❌ Error in constrained risk allocations: {e}")
            return self._create_equal_allocations(stocks)
    
    def _create_constrained_return_allocations(self, stocks: List[Dict], risk_profile: str) -> List[Dict]:
        """Create return allocations with risk profile constraints using iterative capping"""
        try:
            risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
            max_single_weight = risk_constraints.get('max_single_stock_weight', 0.4)
            
            # Calculate initial return-proportional weights
            weights = {}
            for stock in stocks:
                symbol = stock.get('symbol', 'UNKNOWN')
                return_value = max(stock.get('expected_return', 0.0), 0.0)
                weights[symbol] = {'weight': return_value, 'stock': stock, 'capped': False}
            
            # Check if all returns are zero or negative
            total_weight = sum(w['weight'] for w in weights.values())
            if total_weight <= 0:
                return self._create_equal_allocations(stocks)
            
            # Iterative capping and redistribution
            allocations = self._iterative_cap_and_normalize(weights, max_single_weight)
            
            return allocations
            
        except Exception as e:
            logger.error(f"❌ Error in constrained return allocations: {e}")
            return self._create_equal_allocations(stocks)
    
    def _iterative_cap_and_normalize(self, weights: Dict, max_weight: float, max_iterations: int = 10) -> List[Dict]:
        """Iteratively cap and normalize weights to ensure sum=1.0 and no weight exceeds max"""
        try:
            for iteration in range(max_iterations):
                # Normalize weights
                total = sum(w['weight'] for w in weights.values() if not w['capped'])
                capped_total = sum(max_weight for w in weights.values() if w['capped'])
                remaining = 1.0 - capped_total
                
                if total <= 0:
                    # All remaining weights are zero, distribute equally among uncapped
                    uncapped = [k for k, v in weights.items() if not v['capped']]
                    if uncapped:
                        equal_weight = remaining / len(uncapped)
                        for symbol in uncapped:
                            weights[symbol]['weight'] = equal_weight
                    break
                
                # Normalize uncapped weights to fill remaining allocation
                scale_factor = remaining / total
                any_exceeded = False
                
                for symbol, data in weights.items():
                    if not data['capped']:
                        normalized_weight = data['weight'] * scale_factor
                        if normalized_weight > max_weight:
                            data['weight'] = max_weight
                            data['capped'] = True
                            any_exceeded = True
                        else:
                            data['weight'] = normalized_weight
                
                if not any_exceeded:
                    break
            
            # Build final allocations
            allocations = []
            for symbol, data in weights.items():
                stock = data['stock']
                allocations.append({
                    'symbol': symbol,
                    'allocation': data['weight'],
                    'sector': stock.get('sector', 'Unknown')
                })
            
            # Final normalization to ensure sum = 1.0
            total_allocation = sum(a['allocation'] for a in allocations)
            if total_allocation > 0 and abs(total_allocation - 1.0) > 0.0001:
                for alloc in allocations:
                    alloc['allocation'] /= total_allocation
            
            return allocations
            
        except Exception as e:
            logger.error(f"❌ Error in iterative cap and normalize: {e}")
            # Return equal weights as fallback
            return [
                {
                    'symbol': symbol,
                    'allocation': 1.0 / len(weights),
                    'sector': data['stock'].get('sector', 'Unknown')
                }
                for symbol, data in weights.items()
            ]
    
    def _validate_allocations(self, allocations: List[Dict], risk_profile: str = None) -> bool:
        """Validate portfolio allocations with improved tolerance"""
        if not allocations:
            return False
        
        try:
            total_allocation = sum(alloc['allocation'] for alloc in allocations)
            
            # Check sum is approximately 1.0 (allow 1% tolerance)
            if abs(total_allocation - 1.0) > 0.01:
                logger.debug(f"Validation failed: total={total_allocation:.4f}, expected ~1.0")
                return False
            
            # Check no negative allocations
            negative_allocs = [a for a in allocations if a['allocation'] < 0]
            if negative_allocs:
                logger.debug(f"Validation failed: {len(negative_allocs)} negative allocations")
                return False
            
            # Check max single stock weight if risk profile provided
            if risk_profile and risk_profile in self.RISK_PROFILE_CONSTRAINTS:
                risk_constraints = self.RISK_PROFILE_CONSTRAINTS[risk_profile]
                max_single_weight = risk_constraints.get('max_single_stock_weight', 1.0)
                
                # Allow small tolerance (0.5%) for floating point precision
                exceeded = [a for a in allocations if a['allocation'] > max_single_weight + 0.005]
                if exceeded:
                    logger.debug(f"Validation failed: {len(exceeded)} allocations exceed max weight {max_single_weight}")
                    return False
            
            return True
            
        except Exception as e:
            logger.error(f"❌ Error validating allocations: {e}")
            return False
    
    def _calculate_strategy_portfolio_metrics(self, allocations: List[Dict], strategy: str) -> Dict:
        """
        Real portfolio figures for a strategy portfolio with weights from 0 to 1.

        Raises MissingMarketDataError when prices are missing. The caller then
        leaves the portfolio out.
        """
        metrics = self.portfolio_analytics.calculate_real_portfolio_metrics({
            'allocations': [
                {'symbol': a['symbol'], 'allocation': a['allocation'] * 100.0, 'sector': a.get('sector', 'Unknown')}
                for a in allocations
            ]
        })
        sector_breakdown = defaultdict(float)
        for alloc in allocations:
            sector_breakdown[alloc.get('sector', 'Unknown')] += alloc['allocation']
        return {
            **metrics,
            'sector_breakdown': dict(sector_breakdown),
            'num_stocks': len(allocations),
            'strategy': strategy
        }
    
    def _get_available_stocks(self) -> List[Dict]:
        """Get available stocks with metrics from the data service - Redis only
        
        OPTIMIZED: Uses in-memory cache to avoid loading all stocks repeatedly.
        Cache is refreshed every hour or on-demand.
        """
        if not self.stock_selector:
            logger.error("❌ Stock selector not initialized")
            return []
        
        try:
            # Check if cache is valid
            if self._is_stock_pool_cache_valid():
                logger.info(f"✅ Using cached stock pool ({len(self._stock_pool_cache)} stocks)")
                return self._stock_pool_cache
            
            # Cache miss or expired - refresh
            logger.info("🔄 Refreshing stock pool cache...")
            self._stock_pool_cache = self._get_stocks_from_redis_only()
            self._cache_timestamp = datetime.now()
            logger.info(f"✅ Stock pool cache refreshed ({len(self._stock_pool_cache)} stocks)")
            
            return self._stock_pool_cache
        except Exception as e:
            logger.error(f"❌ Error getting available stocks: {e}")
            return []
    
    def _is_stock_pool_cache_valid(self) -> bool:
        """Check if the stock pool cache is still valid"""
        if self._stock_pool_cache is None or self._cache_timestamp is None:
            return False
        
        # Check TTL
        cache_age = (datetime.now() - self._cache_timestamp).total_seconds()
        return cache_age < self._cache_ttl_seconds
    
    def _get_stocks_from_redis_only(self) -> List[Dict]:
        """Get stocks using only Redis cached data - no external API calls"""
        try:
            if not self.data_service or not hasattr(self.data_service, 'redis_client'):
                logger.error("❌ Redis client not available")
                return []
            
            redis_client = self.data_service.redis_client
            all_tickers = self.data_service.all_tickers
            
            logger.info(f"🔍 Getting stocks from Redis cache only - {len(all_tickers)} tickers available")
            
            available_stocks = []
            cache_miss_count = 0
            cache_hit_count = 0
            
            # OPTIMIZED: Batch check and load using pipeline for faster processing
            logger.info("⚡ Using optimized batch loading...")
            
            # Batch check existence first (faster than loading)
            price_keys = [f"ticker_data:prices:{t}" for t in all_tickers]
            sector_keys = [f"ticker_data:sector:{t}" for t in all_tickers]
            
            # Use pipeline for batch existence checks
            pipe = redis_client.pipeline()
            for key in price_keys + sector_keys:
                pipe.exists(key)
            existence_results = pipe.execute()
            
            # Split results
            price_exists = existence_results[:len(price_keys)]
            sector_exists = existence_results[len(price_keys):]
            
            # Filter to only tickers with both prices and sector
            valid_tickers = [
                ticker for i, ticker in enumerate(all_tickers)
                if price_exists[i] and sector_exists[i]
            ]
            
            logger.info(f"⚡ Found {len(valid_tickers)}/{len(all_tickers)} tickers with prices+sector data")
            
            # OPTIMIZED: Batch load sector and metrics data using pipeline
            logger.info(f"⚡ Batch loading data for {len(valid_tickers)} valid tickers...")
            
            # Batch load sector and metrics data
            sector_data_keys = [f"ticker_data:sector:{t}" for t in valid_tickers]
            metrics_data_keys = [f"ticker_data:metrics:{t}" for t in valid_tickers]
            
            pipe = redis_client.pipeline()
            for key in sector_data_keys + metrics_data_keys:
                pipe.get(key)
            batch_results = pipe.execute()
            
            sector_data_raw = batch_results[:len(valid_tickers)]
            metrics_data_raw = batch_results[len(valid_tickers):]
            
            import json as json_lib
            import pickle
            
            for i, ticker in enumerate(valid_tickers):
                try:
                    # Parse sector data
                    cached_sector = None
                    if sector_data_raw[i]:
                        try:
                            cached_sector = json_lib.loads(sector_data_raw[i])
                        except:
                            try:
                                cached_sector = pickle.loads(sector_data_raw[i])
                            except:
                                pass
                    
                    if not cached_sector or not isinstance(cached_sector, dict):
                        cache_miss_count += 1
                        continue
                    
                    if is_fund(cached_sector):
                        continue
                    
                    # Parse metrics data
                    cached_metrics = None
                    if metrics_data_raw[i]:
                        try:
                            cached_metrics = json_lib.loads(metrics_data_raw[i])
                        except:
                            try:
                                cached_metrics = pickle.loads(metrics_data_raw[i])
                            except:
                                pass
                    
                    # Use cached metrics primarily (faster than loading prices)
                    annual_return = cached_average_return(cached_metrics)
                    volatility = (cached_metrics or {}).get('risk')
                    if annual_return is None or volatility is None:
                        cached_prices = self.data_service._load_from_cache(ticker, 'prices')
                        if cached_prices is None:
                            cache_miss_count += 1
                            continue
                        returns = returns_from_prices(cached_prices)
                        if len(returns) < MIN_MONTHS:
                            cache_miss_count += 1
                            continue
                        summary = summarize_returns(returns)
                        annual_return, volatility = summary['expected_return'], summary['risk']
                    
                    stock_data = {
                        'symbol': ticker,
                        'ticker': ticker,
                        'company_name': cached_sector.get('companyName', ticker),
                        'sector': cached_sector.get('sector', 'Unknown'),
                        'industry': cached_sector.get('industry', 'Unknown'),
                        'volatility': volatility,
                        'expected_return': annual_return,
                        'data_quality': 'cached',
                        'cached': True
                    }
                    
                    available_stocks.append(stock_data)
                    cache_hit_count += 1
                    
                except Exception as e:
                    cache_miss_count += 1
                    continue
            
            cache_miss_count += len(all_tickers) - len(valid_tickers)
            
            logger.info(f"✅ Found {len(available_stocks)} stocks with complete Redis data")
            logger.info(f"📊 Cache hits: {cache_hit_count}, Cache misses: {cache_miss_count}")
            
            if cache_miss_count > 0:
                logger.info(f"⚠️ {cache_miss_count} tickers skipped due to missing cache data")
            
            return available_stocks
            
        except Exception as e:
            logger.error(f"❌ Error getting stocks from Redis: {e}")
            return []
    
    # ============================================================================
    # PRE-GENERATION AND REDIS STORAGE METHODS
    # ============================================================================
    
    def pre_generate_all_strategy_portfolios(self) -> Dict:
        """Pre-generate ALL strategy portfolios and store in Redis
        
        This generates:
        - 3 strategies × 6 pure portfolios = 18 pure portfolios
        - 3 strategies × 5 risk profiles × 6 portfolios = 90 personalized portfolios
        - Total: 108 portfolios
        
        Returns:
            Summary of generation with timing and success rates
        """
        logger.info("🚀 Starting pre-generation of ALL strategy portfolios...")
        start_time = datetime.now()
        
        summary = {
            'start_time': start_time.isoformat(),
            'strategies': {},
            'total_portfolios_generated': 0,
            'total_portfolios_stored': 0,
            'errors': []
        }
        
        try:
            # Pre-load stock pool once for all portfolios (optimized batch loading)
            logger.info("📊 Pre-loading stock pool (optimized)...")
            stock_pool = self._get_available_stocks()  # This will cache it
            logger.info(f"✅ Stock pool loaded: {len(stock_pool)} stocks")
            
            # Generate for each strategy
            for strategy in self.STRATEGIES.keys():
                logger.info(f"\n{'='*60}")
                logger.info(f"Generating portfolios for '{strategy}' strategy")
                logger.info(f"{'='*60}")
                
                strategy_start = datetime.now()
                strategy_result = self._pre_generate_strategy(strategy)
                strategy_elapsed = (datetime.now() - strategy_start).total_seconds()
                
                strategy_result['elapsed_seconds'] = strategy_elapsed
                summary['strategies'][strategy] = strategy_result
                summary['total_portfolios_generated'] += strategy_result['portfolios_generated']
                summary['total_portfolios_stored'] += strategy_result['portfolios_stored']
                
                logger.info(f"✅ {strategy}: {strategy_result['portfolios_generated']} generated, "
                           f"{strategy_result['portfolios_stored']} stored in {strategy_elapsed:.1f}s")
            
            # Calculate final timing
            total_elapsed = (datetime.now() - start_time).total_seconds()
            summary['end_time'] = datetime.now().isoformat()
            summary['total_elapsed_seconds'] = total_elapsed
            summary['success'] = True
            
            logger.info(f"\n{'='*60}")
            logger.info(f"🎉 PRE-GENERATION COMPLETE!")
            logger.info(f"{'='*60}")
            logger.info(f"Total Portfolios Generated: {summary['total_portfolios_generated']}")
            logger.info(f"Total Portfolios Stored: {summary['total_portfolios_stored']}")
            logger.info(f"Total Time: {total_elapsed:.1f}s ({total_elapsed/60:.1f} minutes)")
            logger.info(f"Average per Portfolio: {total_elapsed/summary['total_portfolios_generated']:.2f}s")
            
            return summary
            
        except Exception as e:
            logger.error(f"❌ Pre-generation failed: {e}")
            summary['success'] = False
            summary['errors'].append(str(e))
            return summary
    
    def _pre_generate_strategy(self, strategy: str) -> Dict:
        """Pre-generate all portfolios for a single strategy"""
        result = {
            'strategy': strategy,
            'portfolios_generated': 0,
            'portfolios_stored': 0,
            'pure_count': 0,
            'personalized_count': 0,
            'errors': []
        }
        
        try:
            # Generate Pure portfolios
            logger.info(f"  Generating Pure {strategy} portfolios...")
            pure_portfolios = self._generate_pure_strategy_portfolios(strategy)
            result['pure_count'] = len(pure_portfolios)
            result['portfolios_generated'] += len(pure_portfolios)
            
            # Store Pure portfolios in Redis
            if pure_portfolios:
                stored = self._store_pure_portfolios_in_redis(strategy, pure_portfolios)
                result['portfolios_stored'] += stored
                logger.info(f"  ✅ Pure: {len(pure_portfolios)} generated, {stored} stored")
            
            # Generate Personalized portfolios for each risk profile
            logger.info(f"  Generating Personalized {strategy} portfolios...")
            for risk_profile in self.RISK_PROFILE_CONSTRAINTS.keys():
                try:
                    personalized = self._generate_personalized_strategy_portfolios(strategy, risk_profile)
                    result['personalized_count'] += len(personalized)
                    result['portfolios_generated'] += len(personalized)
                    
                    if personalized:
                        stored = self._store_personalized_portfolios_in_redis(
                            strategy, risk_profile, personalized
                        )
                        result['portfolios_stored'] += stored
                        logger.info(f"  ✅ {risk_profile}: {len(personalized)} generated, {stored} stored")
                        
                except Exception as e:
                    logger.error(f"  ❌ Error with {risk_profile}: {e}")
                    result['errors'].append(f"{risk_profile}: {str(e)}")
            
            return result
            
        except Exception as e:
            logger.error(f"❌ Error pre-generating {strategy}: {e}")
            result['errors'].append(str(e))
            return result
    
    def _store_pure_portfolios_in_redis(self, strategy: str, portfolios: List[Dict]) -> int:
        """Store Pure strategy portfolios in Redis"""
        if not self.redis_manager:
            logger.warning("⚠️  Redis manager not available, skipping storage")
            return 0
        
        stored_count = 0
        redis_key = cache_keys.strategy_pure(strategy)
        
        try:
            # Store as JSON with 1-week TTL
            import json
            portfolio_data = {
                'strategy': strategy,
                'type': 'pure',
                'portfolios': portfolios,
                'generated_at': datetime.now().isoformat(),
                'count': len(portfolios)
            }
            
            self.redis_manager.redis_client.setex(
                redis_key,
                604800,  # 7 days TTL - background regeneration handles refresh before expiry
                json.dumps(portfolio_data)
            )
            stored_count = len(portfolios)
            logger.debug(f"✅ Stored {stored_count} pure {strategy} portfolios in Redis: {redis_key}")
            
        except Exception as e:
            logger.error(f"❌ Error storing pure portfolios in Redis: {e}")
        
        return stored_count
    
    def _store_personalized_portfolios_in_redis(self, strategy: str, risk_profile: str, 
                                                portfolios: List[Dict]) -> int:
        """Store Personalized strategy portfolios in Redis"""
        if not self.redis_manager:
            logger.warning("⚠️  Redis manager not available, skipping storage")
            return 0
        
        stored_count = 0
        redis_key = cache_keys.strategy_personalized(strategy, risk_profile)
        
        try:
            # Store as JSON with 1-week TTL
            import json
            portfolio_data = {
                'strategy': strategy,
                'risk_profile': risk_profile,
                'type': 'personalized',
                'portfolios': portfolios,
                'generated_at': datetime.now().isoformat(),
                'count': len(portfolios)
            }
            
            self.redis_manager.redis_client.setex(
                redis_key,
                604800,  # 7 days TTL - background regeneration handles refresh before expiry
                json.dumps(portfolio_data)
            )
            stored_count = len(portfolios)
            logger.debug(f"✅ Stored {stored_count} personalized {strategy}/{risk_profile} "
                        f"portfolios in Redis: {redis_key}")
            
        except Exception as e:
            logger.error(f"❌ Error storing personalized portfolios in Redis: {e}")
        
        return stored_count
    
    def get_pure_portfolios_from_cache(self, strategy: str) -> Optional[List[Dict]]:
        """Retrieve Pure strategy portfolios from Redis cache
        
        Args:
            strategy: Strategy name (diversification, risk, return)
            
        Returns:
            List of portfolios if found, None if not in cache
        """
        if not self.redis_manager:
            return None
        
        redis_key = cache_keys.strategy_pure(strategy)
        
        try:
            import json
            cached_data = self.redis_manager.redis_client.get(redis_key)
            
            if cached_data:
                portfolio_data = json.loads(cached_data)
                logger.info(f"✅ Retrieved {portfolio_data['count']} pure {strategy} portfolios from cache")
                return portfolio_data['portfolios']
            else:
                logger.debug(f"⚠️  No cached pure portfolios found for {strategy}")
                return None
                
        except Exception as e:
            logger.error(f"❌ Error retrieving pure portfolios from cache: {e}")
            return None
    
    def get_personalized_portfolios_from_cache(self, strategy: str, risk_profile: str) -> Optional[List[Dict]]:
        """Retrieve Personalized strategy portfolios from Redis cache
        
        Args:
            strategy: Strategy name (diversification, risk, return)
            risk_profile: Risk profile name
            
        Returns:
            List of portfolios if found, None if not in cache
        """
        if not self.redis_manager:
            return None
        
        redis_key = cache_keys.strategy_personalized(strategy, risk_profile)
        
        try:
            import json
            cached_data = self.redis_manager.redis_client.get(redis_key)
            
            if cached_data:
                portfolio_data = json.loads(cached_data)
                logger.info(f"✅ Retrieved {portfolio_data['count']} personalized {strategy}/{risk_profile} "
                           f"portfolios from cache")
                return portfolio_data['portfolios']
            else:
                logger.debug(f"⚠️  No cached personalized portfolios found for {strategy}/{risk_profile}")
                return None
                
        except Exception as e:
            logger.error(f"❌ Error retrieving personalized portfolios from cache: {e}")
            return None
    
    def get_or_generate_personalized_portfolios(self, strategy: str, risk_profile: str) -> List[Dict]:
        """Get personalized portfolios from cache or generate if not cached
        
        This is the main method to use for retrieving portfolios.
        It implements a cache-first approach for optimal performance.
        
        Args:
            strategy: Strategy name (diversification, risk, return)
            risk_profile: Risk profile name
            
        Returns:
            List of portfolios (from cache or newly generated)
        """
        # Try cache first
        cached_portfolios = self.get_personalized_portfolios_from_cache(strategy, risk_profile)
        
        if cached_portfolios:
            logger.info(f"🚀 Fast path: Using cached portfolios for {strategy}/{risk_profile}")
            return cached_portfolios
        
        # Cache miss - generate
        logger.info(f"🔄 Cache miss: Generating portfolios for {strategy}/{risk_profile}")
        portfolios = self._generate_personalized_strategy_portfolios(strategy, risk_profile)
        
        # Store for future requests
        if portfolios:
            self._store_personalized_portfolios_in_redis(strategy, risk_profile, portfolios)
        
        return portfolios
    
    def clear_all_strategy_caches(self) -> Dict:
        """Clear all strategy portfolio caches from Redis"""
        if not self.redis_manager:
            return {'success': False, 'error': 'Redis manager not available'}
        
        try:
            # Find all strategy portfolio keys using SCAN (not KEYS) to reduce bandwidth
            from utils.redis_first_data_service import scan_keys
            keys = scan_keys(self.redis_manager.redis_client, cache_keys.STRATEGY_PORTFOLIOS)

            if keys:
                deleted = self.redis_manager.redis_client.delete(*keys)
                logger.info(f"🗑️  Cleared {deleted} strategy portfolio caches from Redis")
                return {'success': True, 'deleted_count': deleted}
            else:
                logger.info("ℹ️  No strategy portfolio caches to clear")
                return {'success': True, 'deleted_count': 0}
                
        except Exception as e:
            logger.error(f"❌ Error clearing strategy caches: {e}")
            return {'success': False, 'error': str(e)}
    
    def get_cache_status_detailed(self) -> Dict:
        """Get detailed cache status including TTL information
        
        Returns:
            Detailed cache status with TTL info for display during startup
        """
        if not self.redis_manager:
            return {'success': False, 'error': 'Redis manager not available'}
        
        try:
            # Get all strategy portfolio keys using SCAN (not KEYS) to reduce bandwidth
            from utils.redis_first_data_service import scan_keys
            keys = scan_keys(self.redis_manager.redis_client, cache_keys.STRATEGY_PORTFOLIOS)

            if not keys:
                return {
                    'success': True,
                    'total_cached': 0,
                    'pure_portfolios': 0,
                    'personalized_portfolios': 0,
                    'needs_generation': True,
                    'message': 'No cached portfolios found'
                }

            # Count by type (scan_keys returns strings, not bytes)
            pure_count = len([k for k in keys if 'pure' in k])
            personalized_count = len([k for k in keys if 'personalized' in k])
            
            # Get TTL information
            ttls = []
            for key in keys:
                ttl = self.redis_manager.redis_client.ttl(key)
                if ttl > 0:
                    ttls.append(ttl)
            
            if ttls:
                min_ttl_seconds = min(ttls)
                max_ttl_seconds = max(ttls)
                avg_ttl_seconds = sum(ttls) / len(ttls)
                
                min_ttl_hours = min_ttl_seconds / 3600
                max_ttl_hours = max_ttl_seconds / 3600
                avg_ttl_hours = avg_ttl_seconds / 3600
            else:
                min_ttl_hours = max_ttl_hours = avg_ttl_hours = 0
            
            # Determine if refresh is needed (when oldest TTL < 24 hours)
            needs_refresh = min_ttl_hours < 24
            
            return {
                'success': True,
                'total_cached': len(keys),
                'pure_portfolios': pure_count,
                'personalized_portfolios': personalized_count,
                'min_ttl_hours': round(min_ttl_hours, 1),
                'max_ttl_hours': round(max_ttl_hours, 1),
                'avg_ttl_hours': round(avg_ttl_hours, 1),
                'needs_refresh': needs_refresh,
                'needs_generation': False,
                'message': 'Portfolios cached and available'
            }
            
        except Exception as e:
            logger.error(f"❌ Error getting cache status: {e}")
            return {'success': False, 'error': str(e)}
    
    def display_cache_status(self):
        """Display strategy portfolio cache status in a formatted way"""
        status = self.get_cache_status_detailed()
        
        if not status.get('success'):
            logger.warning(f"⚠️  Cache status unavailable: {status.get('error')}")
            return
        
        logger.info("=" * 80)
        logger.info("STRATEGY PORTFOLIO CACHE STATUS")
        logger.info("=" * 80)
        
        if status['total_cached'] == 0:
            logger.info("📊 Status: NO CACHED PORTFOLIOS")
            logger.info("⚠️  First-time setup - generation required")
        else:
            logger.info(f"📊 Total Cached: {status['total_cached']} portfolio bundles")
            logger.info(f"   • Pure Strategies: {status['pure_portfolios']} bundles "
                       f"({status['pure_portfolios'] * self.PORTFOLIOS_PER_STRATEGY} portfolios)")
            logger.info(f"   • Personalized: {status['personalized_portfolios']} bundles "
                       f"({status['personalized_portfolios'] * 3} portfolios)")
            logger.info(f"⏱️  TTL Status:")
            logger.info(f"   • Minimum: {status['min_ttl_hours']:.1f} hours remaining")
            logger.info(f"   • Maximum: {status['max_ttl_hours']:.1f} hours remaining")
            logger.info(f"   • Average: {status['avg_ttl_hours']:.1f} hours remaining")
            
            if status['needs_refresh']:
                logger.info(f"🔄 Refresh Status: NEEDED (TTL < 24 hours)")
            else:
                logger.info(f"✅ Refresh Status: Not needed (TTL > 24 hours)")
        
        logger.info(f"💾 Storage: Redis (in-memory cache)")
        logger.info(f"📅 TTL Policy: 1 week (168 hours)")
        logger.info("=" * 80)
    
    # ============================================================================
    # END OF PRE-GENERATION AND REDIS STORAGE METHODS
    # ============================================================================
    
    def _generate_strategy_seed(self, strategy: str, portfolio_id: int, is_pure: bool, risk_profile: str = None) -> int:
        """Generate deterministic seed for strategy portfolio generation"""
        seed_string = f"{strategy}_{portfolio_id}_{'pure' if is_pure else 'personalized'}"
        if risk_profile:
            seed_string += f"_{risk_profile}"
        
        seed_hash = hash(seed_string)
        return abs(seed_hash) % 1000000
    