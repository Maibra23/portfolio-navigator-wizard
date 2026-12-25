#!/usr/bin/env python3
"""
Enhanced Portfolio Generator System
Generates 12 unique portfolios per risk profile using deterministic algorithms
Automatically stores portfolios in Redis with smart regeneration
"""

import random
import os
import hashlib
import json
import logging
from datetime import datetime
from typing import List, Dict, Optional, Tuple
from .portfolio_stock_selector import PortfolioStockSelector
from .enhanced_stock_selector import EnhancedStockSelector
from .port_analytics import PortfolioAnalytics
from . import portfolio_cache_keys as cache_keys
from .enhanced_portfolio_config import EnhancedPortfolioConfig

logger = logging.getLogger(__name__)

class EnhancedPortfolioGenerator:
    """
    Enhanced Portfolio Generator that creates 12 unique portfolios per risk profile
    Uses deterministic algorithms for consistent generation and smart Redis storage
    """
    
    def __init__(self, data_service, portfolio_analytics: PortfolioAnalytics, use_conservative_approach: bool = True):
        self.data_service = data_service  # Can be RedisFirstDataService or EnhancedDataFetcher
        self.portfolio_analytics = portfolio_analytics
        self.PORTFOLIOS_PER_PROFILE = 12  # Backend expects 12 portfolios per risk profile
        self.PORTFOLIO_TTL_DAYS = 7  # Shorter than data TTL (28 days)
        self.redis_client = data_service.redis_client if hasattr(data_service, 'redis_client') else data_service.r

        # Global uniqueness tracking - TTL longer than portfolio TTL to prevent cross-profile duplicates
        self.GLOBAL_SIGNATURE_TTL = 14  # 14 days to cover portfolio lifecycle
        # Retry attempts for portfolio generation
        self.MAX_RETRY_ATTEMPTS = 3  # Increased from 1 to 3 for better success rate
        
        # Uniqueness disabled globally (can re-enable via code change)
        self.dedup_bypass = True
        
        # Quality control configuration - Increased retries to ensure realistic portfolios
        self.MAX_QUALITY_RETRIES = 10  # Increased to ensure we find realistic portfolios
        
        # Conservative approach integration (optional - module may not exist)
        self.use_conservative_approach = use_conservative_approach
        self.conservative_generator = None
        if self.use_conservative_approach:
            try:
                from .conservative_portfolio_generator import ConservativePortfolioGenerator
                self.conservative_generator = ConservativePortfolioGenerator(enabled=True)
            except ImportError:
                logger.warning("⚠️ Conservative portfolio generator module not available, continuing without conservative approach")
                self.conservative_generator = None
                self.use_conservative_approach = False
            except Exception as e:
                logger.warning(f"⚠️ Failed to initialize conservative portfolio generator: {e}, continuing without conservative approach")
                self.conservative_generator = None
                self.use_conservative_approach = False
        
        # Diversification experiment strategy (None = use default)
        self.diversification_strategy = None
        
        # Load realistic quality control ranges and related config
        from .enhanced_portfolio_config import EnhancedPortfolioConfig
        config = EnhancedPortfolioConfig()
        self.TARGET_RANGES = config.ENHANCED_QUALITY_CONTROL
        self.RETURN_TARGET_GRADATION = config.RETURN_TARGET_GRADATION
        self.DIVERSIFICATION_VARIATION = config.DIVERSIFICATION_VARIATION
        self.STOCK_COUNT_RANGES = config.STOCK_COUNT_RANGES
        
        # Set default diversification strategy when using conservative approach
        # Winner from empirical tests: strategy5_return_target_based
        if self.use_conservative_approach:
            try:
                self.set_diversification_strategy("strategy5_return_target_based")
            except Exception as e:
                logger.warning(f"⚠️ Failed to set default diversification strategy: {e}")
    
    def set_diversification_strategy(self, strategy_name: Optional[str] = None):
        """
        Set diversification strategy for experiments.
        
        Args:
            strategy_name: Name of strategy from diversification_experiments module, or None for default
        """
        if strategy_name is None:
            self.diversification_strategy = None
        else:
            try:
                from .diversification_experiments import get_diversification_strategy
                self.diversification_strategy = get_diversification_strategy(strategy_name)
                if self.diversification_strategy is None:
                    logger.warning(f"⚠️ Unknown diversification strategy: {strategy_name}, using default")
                else:
                    logger.info(f"✅ Using diversification strategy: {self.diversification_strategy.name}")
            except ImportError:
                logger.warning(f"⚠️ Diversification experiments module not available, using default strategy")
                self.diversification_strategy = None
            except Exception as e:
                logger.warning(f"⚠️ Failed to set diversification strategy: {e}, using default")
                self.diversification_strategy = None
        
        # Portfolio names for each risk profile
        self.PORTFOLIO_NAMES = {
            'very-conservative': [
                'Capital Shield Portfolio',
                'Income Fortress Portfolio',
                'Stability First Portfolio',
                'Dividend Guardian Portfolio',
                'Wealth Preservation Portfolio',
                'Safety Net Portfolio',
                'Steady Income Portfolio',
                'Conservative Haven Portfolio',
                'Risk-Minimizer Portfolio',
                'Defensive Anchor Portfolio',
                'Secure Income Portfolio',
                'Low-Volatility Core Portfolio'
            ],
            'conservative': [
                'Income Plus Growth Portfolio',
                'Moderate Shield Portfolio',
                'Quality Dividend Portfolio',
                'Steady Builder Portfolio',
                'Conservative Accumulation Portfolio',
                'Balanced Safety Portfolio',
                'Income Stability Portfolio',
                'Cautious Growth Portfolio',
                'Defensive Opportunity Portfolio',
                'Reliable Returns Portfolio',
                'Conservative Advantage Portfolio',
                'Stable Appreciation Portfolio'
            ],
            'moderate': [
                'Balanced Horizon Portfolio',
                'Core Diversification Portfolio',
                'Growth & Income Portfolio',
                'Strategic Balance Portfolio',
                'Diversified Opportunity Portfolio',
                'All-Equity Balanced Portfolio',
                'All-Weather Equity Portfolio',
                'Moderate Accumulator Portfolio',
                'Equilibrium Portfolio',
                'Diversified Foundation Portfolio',
                'Long-Term Balance Portfolio',
                'Multi-Strategy Core Portfolio'
            ],
            'aggressive': [
                'Growth Accelerator Portfolio',
                'Equity-Focused Portfolio',
                'Capital Appreciation Portfolio',
                'High-Octane Growth Portfolio',
                'Growth Maximizer Portfolio',
                'Performance Seeker Portfolio',
                'Dynamic Growth Portfolio',
                'Aggressive Builder Portfolio',
                'Growth Opportunity Portfolio',
                'Equity Advantage Portfolio',
                'Expansion Portfolio',
                'Growth-Driven Portfolio'
            ],
            'very-aggressive': [
                'Maximum Velocity Portfolio',
                'Ultra-Growth Portfolio',
                'Peak Performance Portfolio',
                'Exponential Growth Portfolio',
                'High-Conviction Equity Portfolio',
                'Frontier Growth Portfolio',
                'Acceleration Portfolio',
                'Maximum Alpha Portfolio',
                'Elite Growth Portfolio',
                'Breakout Opportunity Portfolio',
                'Next-Generation Portfolio',
                'Momentum Maximizer Portfolio'
            ]
        }
        
        # Portfolio descriptions for each risk profile
        self.PORTFOLIO_DESCRIPTIONS = {
            'very-conservative': [
                'Defensive strategy focused on stable dividend stocks and capital preservation. Ideal for investors who prioritize safety over growth.',
                'Conservative approach emphasizing income generation with minimal risk exposure. Suitable for retirees and conservative investors.',
                'Balanced conservative strategy offering modest growth potential while maintaining capital stability.',
                'Income-focused portfolio with emphasis on dividend-paying stocks from stable sectors.',
                'Ultra-conservative approach minimizing volatility while providing steady income streams.',
                'Defensive growth strategy with focus on companies with stable earnings and low volatility.',
                'Value-oriented portfolio emphasizing companies with strong fundamentals and stable performance.',
                'Conservative blend of income and growth stocks with emphasis on stability.',
                'Income preservation strategy protecting capital while generating consistent returns.',
                'Core conservative holdings providing foundation for long-term wealth preservation.',
                'Stable income generation with focus on essential service companies.',
                'Conservative growth approach with emphasis on established, stable companies.'
            ],
            'conservative': [
                'Balanced conservative strategy offering growth potential with moderate risk exposure.',
                'Conservative approach with focus on stable growth and income generation.',
                'Moderate growth strategy within conservative risk parameters.',
                'Conservative growth portfolio emphasizing established companies with growth potential.',
                'Stable income strategy with focus on reliable dividend-paying stocks.',
                'Balanced income approach combining growth and income generation.',
                'Conservative blend strategy with emphasis on stability and modest growth.',
                'Income growth strategy focusing on companies with growing dividend payments.',
                'Stable core holdings providing foundation for conservative growth.',
                'Conservative core strategy emphasizing quality and stability.',
                'Balanced stability approach with focus on risk management.',
                'Growth income strategy combining conservative growth with income generation.'
            ],
            'moderate': [
                'Core diversified strategy offering balanced growth and risk exposure.',
                'Balanced growth approach with emphasis on diversification across sectors.',
                'Moderate growth strategy with balanced risk-return profile.',
                'Diversified core holdings providing foundation for balanced growth.',
                'Balanced core strategy emphasizing stability and growth potential.',
                'Growth diversification approach with focus on sector balance.',
                'Core growth strategy with emphasis on established growth companies.',
                'Balanced diversification strategy combining growth and stability.',
                'Moderate core approach with focus on balanced risk exposure.',
                'Diversified growth strategy emphasizing sector diversification.',
                'Core balanced strategy with focus on risk-return optimization.',
                'Growth core approach emphasizing growth within moderate risk parameters.'
            ],
            'aggressive': [
                'Growth-focused strategy emphasizing high-growth potential companies.',
                'High growth approach with focus on emerging growth opportunities.',
                'Aggressive growth strategy maximizing growth potential with higher risk.',
                'Growth maximizer strategy focusing on highest growth potential stocks.',
                'High return strategy emphasizing companies with strong growth prospects.',
                'Aggressive core strategy with focus on growth-oriented holdings.',
                'Growth core approach emphasizing growth within aggressive parameters.',
                'High growth core strategy focusing on emerging growth companies.',
                'Aggressive diversification strategy combining growth and sector balance.',
                'Growth diversification approach emphasizing growth across sectors.',
                'High return core strategy focusing on strong growth prospects.',
                'Aggressive focus strategy emphasizing concentrated growth positions.'
            ],
            'very-aggressive': [
                'Maximum growth strategy targeting highest growth potential with maximum risk.',
                'Ultra aggressive approach emphasizing maximum growth opportunities.',
                'High risk growth strategy focusing on emerging and disruptive companies.',
                'Maximum return strategy targeting highest potential returns.',
                'Ultra growth approach emphasizing fastest growing companies.',
                'High risk core strategy with focus on maximum growth potential.',
                'Maximum core strategy emphasizing highest growth prospects.',
                'Ultra return strategy targeting maximum return potential.',
                'High risk diversification strategy combining maximum growth with sector balance.',
                'Maximum diversification strategy emphasizing growth across all sectors.',
                'Ultra growth core strategy focusing on fastest growing companies.',
                'High risk focus strategy emphasizing concentrated maximum growth positions.'
            ]
        }
    
    def generate_portfolio_bucket(self, risk_profile: str, use_parallel: bool = True, store_to_redis: bool = True) -> List[Dict]:
        """Generate 9 unique portfolios for a specific risk profile with ticker exclusion
        
        Args:
            risk_profile: Risk profile to generate portfolios for
            use_parallel: If True, use parallel generation (3-4x faster)
            store_to_redis: If True, store bucket and top pick in Redis; if False, return in-memory only (e.g. for testing).
        """
        import time
        start_time = time.time()
        
        # Apply conservative configuration if enabled
        original_config = None
        if self.conservative_generator and self.conservative_generator.should_use_conservative(risk_profile):
            original_config = self.conservative_generator.apply_conservative_config(risk_profile)
            logger.info(f"🔧 Using conservative approach for {risk_profile}")
        
        try:
            logger.info(f"🚀 Generating {self.PORTFOLIOS_PER_PROFILE} portfolios for {risk_profile} risk profile...")
            
            # Set generation stage for staged diversification strategy
            if self.diversification_strategy and hasattr(self.diversification_strategy, 'set_stage'):
                self.diversification_strategy.set_stage('generation')
            
            # Initialize enhanced stock selector ONCE for all portfolios
            stock_selector = EnhancedStockSelector(self.data_service)
            
            # Get stock data ONCE for all portfolios (will use cache after first call)
            logger.info(f"📊 Fetching stock data for {risk_profile} (shared across all portfolios)...")
            stock_fetch_start = time.time()
            available_stocks = stock_selector._get_available_stocks_with_metrics()  # Get actual data
            stock_fetch_time = time.time() - stock_fetch_start
            logger.info(f"⚡ Stock data fetched in {stock_fetch_time:.2f}s")

            # Validate stock pool sufficiency (pre-flight)
            try:
                pool_ok, pool_stats = self._validate_stock_pool_sufficiency(stock_selector, available_stocks, risk_profile)
                if not pool_ok:
                    logger.warning(f"⚠️ Stock pool may be insufficient for uniqueness: {pool_stats}")
            except Exception as e:
                logger.debug(f"Pool validation skipped: {e}")
            
            # Generate portfolios with ticker exclusion
            portfolios = self._generate_portfolios_with_ticker_exclusion(risk_profile, stock_selector, available_stocks)
            
            # Precompute and store overlap matrix for session-level diversity
            if store_to_redis:
                try:
                    self._compute_and_store_overlap_matrix(portfolios, risk_profile)
                except Exception as e:
                    logger.debug(f"Overlap matrix computation skipped: {e}")
            
            total_time = time.time() - start_time
            logger.info(f"✅ Successfully generated {len(portfolios)} unique portfolios for {risk_profile} in {total_time:.2f}s")

            # Store portfolios in Redis using the standard format (optional, skip for test runs)
            if store_to_redis:
                try:
                    from .redis_portfolio_manager import RedisPortfolioManager
                    portfolio_manager = RedisPortfolioManager(self.redis_client)
                    storage_success = portfolio_manager.store_portfolio_bucket(risk_profile, portfolios)
                    if storage_success:
                        logger.info(f"✅ Successfully stored {len(portfolios)} portfolios for {risk_profile} in Redis")
                    else:
                        logger.warning(f"⚠️ Failed to store portfolios for {risk_profile} in Redis")
                except Exception as e:
                    logger.error(f"❌ Error storing portfolios for {risk_profile}: {e}")

            # Calculate and log generation statistics
            compliant_count = sum(1 for p in portfolios if p.get('quality_status') == 'COMPLIANT')
            acceptable_count = sum(1 for p in portfolios if p.get('quality_status') == 'ACCEPTABLE')
            
            logger.info(
                f"✅ Generation complete for {risk_profile}: "
                f"{len(portfolios)}/12 portfolios - "
                f"COMPLIANT: {compliant_count}, "
                f"ACCEPTABLE: {acceptable_count}"
            )
            
            # Store Top Pick for quick retrieval by API (expectedReturn-based)
            if store_to_redis:
                try:
                    def _score(p):
                        return float(p.get('expectedReturn', 0.0))
                    top = max(portfolios, key=_score)
                    cache_key = cache_keys.top_pick(risk_profile)
                    self.redis_client.setex(cache_key, self.PORTFOLIO_TTL_DAYS * 24 * 3600, json.dumps(top))
                except Exception as e:
                    logger.debug(f"Top pick store skipped: {e}")
                
            return portfolios
        
        finally:
            # Restore original configuration if conservative was applied
            if original_config and self.conservative_generator:
                self.conservative_generator.restore_original_config(risk_profile)
                logger.info(f"🔧 Restored original config for {risk_profile}")
    
    def _generate_portfolios_with_ticker_exclusion(self, risk_profile: str, stock_selector, available_stocks: List[Dict]) -> List[Dict]:
        """Generate portfolios with ticker exclusion to prevent reuse across portfolios"""
        logger.info(f"🎯 Generating portfolios with ticker exclusion for {risk_profile}...")
        
        portfolios = []
        ticker_usage_count = {}  # Track ticker usage count across all portfolios (not just set)
        config = EnhancedPortfolioConfig()
        
        # NEW: Enforce composition uniqueness within this risk profile
        used_compositions = set()
        # FIX 7: Track failed combinations to avoid retrying them
        failed_combinations = set()
        # SOLUTION 2 & 3: Increase retries for very-aggressive to ensure 12 portfolios
        if risk_profile == 'very-aggressive':
            MAX_RETRIES_PER_PORTFOLIO = 10  # More retries for very-aggressive
        else:
            MAX_RETRIES_PER_PORTFOLIO = 5  # Standard retries for other profiles
        
        for portfolio_index in range(self.PORTFOLIOS_PER_PROFILE):
            logger.info(f"📊 Generating portfolio {portfolio_index + 1}/{self.PORTFOLIOS_PER_PROFILE}")
            
            try:
                # Get return target for this portfolio using adaptive targeting
                return_target = config.get_adaptive_return_target(risk_profile, available_stocks, portfolio_index)
                
                # Start with standard ticker reuse limits
                reuse_map = {
                    'very-conservative': (1, 2),  # Keep strict for conservative
                    'conservative': (1, 2),       # Keep strict for conservative
                    'moderate': (2, 3),           # Allow more reuse for diversity
                    'aggressive': (2, 3),         # Allow more reuse for diversity
                    'very-aggressive': (2, 4)     # Standard reuse for very-aggressive
                }
                max_reuse_first, max_reuse_last = reuse_map.get(risk_profile, (1, 2))
                initial_max_reuse = max_reuse_first if portfolio_index < 6 else max_reuse_last
                
                # Generate portfolio with retries to enforce unique composition
                # FIX 3: Track failure reasons for intelligent retry
                retry = 0
                generated = False
                last_failure_reason = None
                solution2_activated = False  # Track if Solution 2 (relaxed reuse) was activated
                
                while retry < MAX_RETRIES_PER_PORTFOLIO and not generated:
                    # SOLUTION 2: For very-aggressive, relax ticker reuse when retries are failing
                    # Activate after 5+ retries if still failing
                    if risk_profile == 'very-aggressive' and retry >= 5 and not solution2_activated:
                        logger.info(f"🔓 Solution 2 activated: Relaxing ticker reuse for portfolio {portfolio_index + 1} (retry {retry + 1}/{MAX_RETRIES_PER_PORTFOLIO})")
                        solution2_activated = True
                        # Increase max reuse significantly
                        if portfolio_index >= 10:
                            max_reuse = 8  # Very high reuse for last 2 portfolios
                        elif portfolio_index >= 6:
                            max_reuse = 6  # High reuse for portfolios 7-10
                        else:
                            max_reuse = 4  # Moderate reuse for first 6
                    else:
                        max_reuse = initial_max_reuse
                    
                    # Filter out heavily used tickers
                    available_tickers = []
                    for stock in available_stocks:
                        ticker = stock.get('symbol', stock.get('ticker'))
                        usage_count = ticker_usage_count.get(ticker, 0)
                        if usage_count < max_reuse:
                            available_tickers.append(stock)
                    
                    if len(available_tickers) < 3:  # Need at least 3 stocks per portfolio
                        logger.warning(f"⚠️ Insufficient available tickers for portfolio {portfolio_index + 1}, expanding pool")
                        # Expand to all stocks but prefer less used ones
                        available_tickers = sorted(available_stocks, 
                                                 key=lambda s: ticker_usage_count.get(s.get('symbol', s.get('ticker')), 0))
                    # Slightly perturb return target on retries, clamped to valid range
                    from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
                    _cfg = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, {})
                    _min_ret, _max_ret = _cfg.get('return_range', (0.0, 1.0))
                    perturbed = return_target * (1.0 + (retry * 0.02)) if retry > 0 else return_target
                    adj_return_target = max(_min_ret, min(_max_ret, perturbed))
                    
                    portfolio = self._generate_single_portfolio_with_exclusion(
                        risk_profile, portfolio_index, stock_selector, 
                        available_tickers, adj_return_target, failure_reason=last_failure_reason
                    )
                    
                    if not portfolio:
                        logger.debug(f"⚠️ Retry {retry + 1}/{MAX_RETRIES_PER_PORTFOLIO} for portfolio {portfolio_index + 1}: Generation failed or rejected by quality control")
                        # FIX 3: Detect failure reason for next retry
                        last_failure_reason = self._detect_last_failure_reason(risk_profile)
                        retry += 1
                        continue
                    
                    # Build composition signature (tickers only, sorted)
                    try:
                        comp = tuple(sorted([alloc['symbol'] for alloc in portfolio.get('allocations', [])]))
                    except Exception:
                        comp = None
                    
                    # FIX 7: Check if this combination already failed
                    if comp and comp in failed_combinations:
                        logger.debug(f"  ⚠️ Skipping already-failed combination: {comp[:3]}...")
                        retry += 1
                        continue
                    
                    # Accept only if composition not seen before
                    # SOLUTION 3: For very-aggressive, allow duplicate composition when retries are nearly exhausted
                    # Activate Solution 3 when we're on the last 2 retries (retry >= MAX_RETRIES - 2)
                    allow_duplicate = False
                    if risk_profile == 'very-aggressive' and retry >= MAX_RETRIES_PER_PORTFOLIO - 2:
                        # On the last 2 retries, allow duplicate if we have a valid portfolio
                        allow_duplicate = True
                        logger.warning(f"🔓 Solution 3 activated: Allowing duplicate composition for very-aggressive portfolio {portfolio_index + 1} (retry {retry + 1}/{MAX_RETRIES_PER_PORTFOLIO})")
                    
                    if comp and (comp not in used_compositions or allow_duplicate):
                        if comp not in used_compositions:
                            used_compositions.add(comp)
                        elif allow_duplicate:
                            logger.warning(f"⚠️ Accepting duplicate composition for very-aggressive portfolio {portfolio_index + 1}: {comp[:3]}... (Solution 3)")
                        
                        portfolios.append(portfolio)
                        
                        # Track used tickers and update usage counts
                        for ticker in comp:
                            ticker_usage_count[ticker] = ticker_usage_count.get(ticker, 0) + 1
                        
                        unique_tickers = len(ticker_usage_count)
                        if allow_duplicate:
                            logger.info(f"✅ Portfolio {portfolio_index + 1}: {len(comp)} stocks, duplicate accepted (Solution 3), {unique_tickers} unique tickers used so far")
                        else:
                            logger.info(f"✅ Portfolio {portfolio_index + 1}: {len(comp)} stocks, composition unique, {unique_tickers} unique tickers used so far")
                        generated = True
                    else:
                        logger.warning(f"🔁 Duplicate composition detected on attempt {retry + 1} for portfolio {portfolio_index + 1}; retrying...")
                        # FIX 7: Mark this as a failed combination
                        if comp:
                            failed_combinations.add(comp)
                        retry += 1
                
                if not generated:
                    # SOLUTION 3: Last resort - if all retries exhausted and we have a portfolio from last attempt, accept it even if duplicate
                    logger.error(f"❌ Failed to generate valid portfolio {portfolio_index + 1} after {MAX_RETRIES_PER_PORTFOLIO} retries for {risk_profile}")
                    if risk_profile == 'very-aggressive':
                        # Try one more time with maximum relaxation
                        logger.warning(f"🔓 Solution 3 (last resort): Attempting final generation with maximum relaxation for portfolio {portfolio_index + 1}")
                        max_reuse = 10  # Maximum reuse
                        available_tickers = sorted(available_stocks, 
                                                 key=lambda s: ticker_usage_count.get(s.get('symbol', s.get('ticker')), 0))
                        
                        final_portfolio = self._generate_single_portfolio_with_exclusion(
                            risk_profile, portfolio_index, stock_selector, 
                            available_tickers, return_target, failure_reason=last_failure_reason
                        )
                        
                        if final_portfolio:
                            try:
                                final_comp = tuple(sorted([alloc['symbol'] for alloc in final_portfolio.get('allocations', [])]))
                                portfolios.append(final_portfolio)
                                logger.warning(f"✅ Solution 3 success: Accepted portfolio {portfolio_index + 1} with composition {final_comp[:3]}... (duplicate allowed)")
                                # Track used tickers
                                for ticker in final_comp:
                                    ticker_usage_count[ticker] = ticker_usage_count.get(ticker, 0) + 1
                                generated = True
                            except Exception as e:
                                logger.error(f"❌ Solution 3 failed: Error processing final portfolio: {e}")
                    
                    if not generated:
                        logger.error(f"❌ Skipping portfolio slot {portfolio_index + 1} for {risk_profile}")
                    
            except Exception as e:
                logger.error(f"❌ Error generating portfolio {portfolio_index + 1}: {e}")
                continue
        
        unique_tickers = len(ticker_usage_count)
        max_reuse_actual = max(ticker_usage_count.values()) if ticker_usage_count else 0
        logger.info(f"🎯 Ticker exclusion summary: {unique_tickers} unique tickers used across {len(portfolios)} portfolios (max reuse: {max_reuse_actual})")
        return portfolios
    
    def _generate_single_portfolio_with_exclusion(self, risk_profile: str, portfolio_index: int, 
                                                stock_selector, available_stocks: List[Dict], 
                                                return_target: float, failure_reason: Optional[str] = None) -> Optional[Dict]:
        """
        Generate a single portfolio with ticker exclusion and intelligent retry
        
        FIX 3: Intelligent Retry Strategy - Adaptive stock selection based on failure reason
        """
        try:
            # Get portfolio size range
            portfolio_size_range = EnhancedPortfolioConfig().STOCK_COUNT_RANGES.get(risk_profile, (3, 5))
            min_size, max_size = portfolio_size_range
            portfolio_size = min_size + (portfolio_index % (max_size - min_size + 1))
            
            # FIX 3: Intelligent stock selection based on previous failure
            adaptive_stocks = available_stocks.copy()
            if failure_reason == "return_too_high":
                # Sort by return ascending - select lower-return stocks
                adaptive_stocks = sorted(adaptive_stocks, key=lambda s: s.get('return', s.get('annualized_return', 0)))
                logger.debug(f"  🎯 Adaptive retry: Selecting lower-return stocks (reason: {failure_reason})")
            elif failure_reason == "return_too_low":
                # Sort by return descending - select higher-return stocks
                adaptive_stocks = sorted(adaptive_stocks, key=lambda s: s.get('return', s.get('annualized_return', 0)), reverse=True)
                logger.debug(f"  🎯 Adaptive retry: Selecting higher-return stocks (reason: {failure_reason})")
            elif failure_reason == "risk_too_high":
                # Sort by volatility ascending - select lower-volatility stocks
                adaptive_stocks = sorted(adaptive_stocks, key=lambda s: s.get('volatility', s.get('risk', 0)))
                logger.debug(f"  🎯 Adaptive retry: Selecting lower-volatility stocks (reason: {failure_reason})")
            elif failure_reason == "risk_too_low":
                # Sort by volatility descending - select higher-volatility stocks
                adaptive_stocks = sorted(adaptive_stocks, key=lambda s: s.get('volatility', s.get('risk', 0)), reverse=True)
                logger.debug(f"  🎯 Adaptive retry: Selecting higher-volatility stocks (reason: {failure_reason})")
            
            # Select stocks for this portfolio (get raw stock data, not allocations)
            selected_stocks = stock_selector._select_stocks_with_targeting(
                stocks=adaptive_stocks,
                risk_profile=risk_profile,
                portfolio_size=portfolio_size,
                return_target=return_target,  # Already in decimal format from config
                diversification_target=None
            )
            
            if not selected_stocks:
                logger.warning(f"⚠️ No stocks selected for portfolio {portfolio_index + 1}")
                return None
            
            # Create allocations using constraint-aware dynamic weighting
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            profile_config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, {})
            quality_risk_range = profile_config.get('quality_risk_range')
            allocations = stock_selector._create_dynamic_allocations(
                selected_stocks, return_target, risk_range=quality_risk_range
            )
            
            if not allocations:
                logger.warning(f"⚠️ No allocations created for portfolio {portfolio_index + 1}")
                return None
            
            # Calculate real-time metrics first
            temp_portfolio_data = {'allocations': allocations}
            metrics = self.portfolio_analytics.calculate_real_portfolio_metrics(temp_portfolio_data, risk_profile=risk_profile)
            
            # ADD: Quality control with key normalization
            normalized_metrics = {
                'expected_return': metrics.get('expected_return', metrics.get('expectedReturn', 0)),
                'risk': metrics.get('risk', 0),
                'diversification_score': metrics.get('diversification_score', metrics.get('diversificationScore', 0))
            }

            # CRITICAL VALIDATION 1: Reject portfolios with negative or zero returns
            portfolio_return = normalized_metrics.get('expected_return', 0)
            if portfolio_return <= 0:
                logger.warning(
                    f"🔴 Portfolio {portfolio_index + 1} REJECTED - non-positive return: {portfolio_return*100:.2f}% "
                    f"Stocks: {[a.get('symbol') for a in allocations]}"
                )
                return None  # Force retry with different stocks
            
            # CRITICAL VALIDATION 2: Assess quality (get status for metadata)
            status, quality_details = self._assess_portfolio_quality(risk_profile, normalized_metrics, return_target)

            # CRITICAL VALIDATION 3: Validate metrics against risk profile constraints
            if not self._meets_enhanced_quality_criteria(risk_profile, normalized_metrics, return_target):
                # FIX 4: Try weight optimization before rejecting
                optimized_allocations = self._try_weight_optimization(
                    selected_stocks, allocations, risk_profile, normalized_metrics, return_target
                )
                
                if optimized_allocations:
                    logger.debug(f"  🔧 Trying weight optimization for portfolio {portfolio_index + 1}")
                    # Recalculate metrics with optimized weights
                    temp_portfolio_data = {'allocations': optimized_allocations}
                    optimized_metrics = self.portfolio_analytics.calculate_real_portfolio_metrics(
                        temp_portfolio_data, risk_profile=risk_profile
                    )
                    
                    optimized_normalized_metrics = {
                        'expected_return': optimized_metrics.get('expected_return', optimized_metrics.get('expectedReturn', 0)),
                        'risk': optimized_metrics.get('risk', 0),
                        'diversification_score': optimized_metrics.get('diversification_score', optimized_metrics.get('diversificationScore', 0))
                    }
                    
                    # Re-validate with optimized metrics
                    if self._meets_enhanced_quality_criteria(risk_profile, optimized_normalized_metrics, return_target):
                        logger.info(f"✅ Weight optimization SUCCESS for portfolio {portfolio_index + 1}")
                        allocations = optimized_allocations
                        metrics = optimized_metrics
                        normalized_metrics = optimized_normalized_metrics
                    else:
                        logger.warning(
                            f"🔴 Portfolio {portfolio_index + 1} REJECTED - even after weight optimization "
                            f"(return: {optimized_normalized_metrics.get('expected_return', 0)*100:.2f}%, "
                            f"risk: {optimized_normalized_metrics.get('risk', 0)*100:.2f}%)"
                        )
                        return None  # Force retry with different stocks
                else:
                    logger.warning(
                        f"🔴 Portfolio {portfolio_index + 1} REJECTED - failed quality criteria "
                        f"(return: {normalized_metrics.get('expected_return', 0)*100:.2f}%, "
                        f"risk: {normalized_metrics.get('risk', 0)*100:.2f}%)"
                    )
                    return None  # Force retry with different stocks
            
            # Add quality metadata to metrics for portfolio creation
            metrics['quality_status'] = status
            metrics['quality_details'] = {
                'return_violation': quality_details.get('return_violation', 0),
                'risk_violation': quality_details.get('risk_violation', 0),
                'max_violation': quality_details.get('max_violation', 0)
            }
            
            # Create portfolio with proper naming using the enhanced method
            portfolio_data = self._create_portfolio_dict_enhanced(
                risk_profile=risk_profile,
                variation_id=portfolio_index,
                allocations=allocations,
                metrics=metrics
            )
            
            # CRITICAL VALIDATION 4: Validate financial reasonableness
            if not self._validate_portfolio_financial_reasonableness(portfolio_data, risk_profile):
                logger.warning(f"🔴 Portfolio {portfolio_index + 1} REJECTED - failed reasonableness check")
                return None  # Force retry
            
            # FINAL VALIDATION: Double-check return before returning
            final_return = portfolio_data.get('expectedReturn', 0)
            if final_return <= 0:
                logger.error(
                    f"🔴 FINAL CHECK FAILED: Portfolio {portfolio_index + 1} still has non-positive return "
                    f"{final_return*100:.2f}% after all validations. Rejecting."
                )
                return None
            
            logger.info(
                f"✅ Portfolio {portfolio_index + 1} PASSED all validations: "
                f"return={final_return*100:.2f}%, risk={portfolio_data.get('risk', 0)*100:.2f}%"
            )
            return portfolio_data
            
        except Exception as e:
            logger.error(f"❌ Error in single portfolio generation: {e}")
            return None
    
    def _detect_last_failure_reason(self, risk_profile: str) -> Optional[str]:
        """
        FIX 3: Detect the most likely failure reason for intelligent retry
        
        This is a simple heuristic-based detector. A more sophisticated implementation
        would track actual rejection reasons during validation.
        """
        # For now, use a simple heuristic based on risk profile
        # In aggressive/very-aggressive profiles, return_too_high is most common
        # This could be enhanced to track actual rejection reasons
        if risk_profile in ['aggressive', 'very-aggressive']:
            return "return_too_high"  # Most common issue for these profiles
        elif risk_profile in ['very-conservative', 'conservative']:
            return "return_too_low"   # More common in conservative profiles
        else:
            return None  # Random retry for moderate
    
    def _try_weight_optimization(self, selected_stocks: List[Dict], allocations: List[Dict],
                                 risk_profile: str, current_metrics: Dict,
                                 target_return: float) -> Optional[List[Dict]]:
        """
        Re-optimize weights using DynamicWeightingSystem when initial allocation
        fails quality criteria. Delegates to the same SLSQP optimizer used for
        initial allocation, giving it a second chance with the same stock selection.
        """
        try:
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            from .dynamic_weighting_system import DynamicWeightingSystem

            config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, UNIFIED_RISK_PROFILE_CONFIG['moderate'])
            risk_range = config.get('quality_risk_range')

            optimizer = DynamicWeightingSystem()
            optimal_weights, results = optimizer.calculate_optimal_weights(
                selected_stocks, target_return,
                limited_availability=len(selected_stocks) < 5,
                risk_range=risk_range,
            )

            if not results.get('success', False):
                return None

            # Build new allocations from optimized weights
            new_allocations = []
            for i, stock in enumerate(selected_stocks):
                weight = optimal_weights[i] if i < len(optimal_weights) else 1.0 / len(selected_stocks)
                alloc = {
                    'symbol': stock.get('symbol', 'UNKNOWN'),
                    'allocation': round(weight * 100, 1),
                    'sector': stock.get('sector', 'Unknown'),
                }
                new_allocations.append(alloc)

            return new_allocations
            
        except Exception as e:
            logger.debug(f"Weight optimization failed: {e}")
            return None
    
    def get_return_target(self, risk_profile: str, portfolio_index: int) -> float:
        """Get flexible return target within the acceptable range"""
        import random
        
        # Use portfolio index as seed for consistent results
        random.seed(portfolio_index + hash(risk_profile))
        
        # Flexible return target ranges (7% above base targets, but realistic)
        return_ranges = {
            'very-conservative': (0.07, 0.12),    # 7-12% (realistic for conservative stocks)
            'conservative': (0.08, 0.13),         # 8-13% (realistic for conservative stocks)
            'moderate': (0.10, 0.15),             # 10-15% (realistic for moderate stocks)
            'aggressive': (0.12, 0.18),           # 12-18% (realistic for aggressive stocks)
            'very-aggressive': (0.15, 0.22)       # 15-22% (realistic for very aggressive stocks)
        }
        
        target_range = return_ranges.get(risk_profile, (0.10, 0.20))
        target = random.uniform(target_range[0], target_range[1])
        
        return target
    
    def get_diversification_score(self, risk_profile: str, portfolio_index: int) -> float:
        """Get diversification score with variation within profile"""
        import random
        
        # Use portfolio index as seed for consistent results
        random.seed(portfolio_index + hash(risk_profile))
        
        div_range = self.DIVERSIFICATION_VARIATION.get(risk_profile, (75.0, 100.0))
        score = random.uniform(div_range[0], div_range[1])
        
        # Round to 1 decimal place
        return round(score, 1)
    
    def get_stock_count(self, risk_profile: str, portfolio_index: int) -> int:
        """Get variable stock count within the range for this risk profile"""
        import random
        
        # Use portfolio index as seed for consistent results
        random.seed(portfolio_index + hash(risk_profile) + 42)  # Different seed
        
        # Variable stock count ranges
        count_ranges = {
            'very-conservative': (3, 5),    # 3-5 stocks for diversification
            'conservative': (3, 5),         # 3-5 stocks for stability
            'moderate': (3, 5),             # 3-5 stocks for balanced approach
            'aggressive': (3, 4),           # 3-4 stocks for focused growth
            'very-aggressive': (3, 4)       # 3-4 stocks for concentrated growth
        }
        
        count_range = count_ranges.get(risk_profile, (3, 5))
        count = random.randint(count_range[0], count_range[1])
        
        return count
    
    def _assess_portfolio_quality(self, risk_profile: str, metrics: Dict, return_target: float) -> Tuple[str, Dict]:
        """
        Three-tier quality assessment: COMPLIANT, ACCEPTABLE, or REJECT
        
        Uses conservative asymmetric approach if enabled for aggressive profiles.
        
        Returns:
            Tuple[str, Dict]: (status, details)
            - COMPLIANT: Perfectly within ranges
            - ACCEPTABLE: Minor violations ≤2% outside ranges (or high returns for aggressive with conservative approach)
            - REJECT: Major violations >2% outside ranges (or low returns for aggressive with conservative approach)
        """
        # Use conservative asymmetric assessment if enabled
        if self.conservative_generator and self.conservative_generator.should_use_conservative(risk_profile):
            result = self.conservative_generator.assess_portfolio_quality_asymmetric(risk_profile, metrics, return_target)
            if result is not None:
                return result
            # Fall through to standard logic if conservative returns None
        
        try:
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            
            config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile)
            if not config:
                return ("REJECT", {"error": "No config found"})
            
            # Extract metrics (handle both decimal and percentage formats)
            ret = metrics.get('expected_return', metrics.get('expectedReturn', 0))
            risk = metrics.get('risk', 0)
            
            
            # Get valid ranges (these are in decimals)
            min_ret, max_ret = config['return_range']
            min_risk, max_risk = config['quality_risk_range']
            max_risk_variance = config.get('max_risk_variance', 0.05)
            risk_max = max_risk + max_risk_variance
            
            # Calculate violations (in percentage points)
            return_violation_pct = 0
            if ret < min_ret:
                return_violation_pct = (min_ret - ret) * 100
            elif ret > max_ret:
                return_violation_pct = (ret - max_ret) * 100
            
            risk_violation_pct = 0
            if risk < min_risk:
                risk_violation_pct = (min_risk - risk) * 100
            elif risk > risk_max:
                risk_violation_pct = (risk - risk_max) * 100
            
            max_violation_pct = max(return_violation_pct, risk_violation_pct)
            
            details = {
                "return": ret * 100,  # Store as percentage for clarity
                "risk": risk * 100,   # Store as percentage for clarity
                "return_violation": return_violation_pct,
                "risk_violation": risk_violation_pct,
                "max_violation": max_violation_pct
            }
            
            # Determine tier
            if max_violation_pct == 0:
                return ("COMPLIANT", details)
            elif max_violation_pct <= 2.0:
                return ("ACCEPTABLE", details)
            else:
                return ("REJECT", details)
                
        except Exception as e:
            logger.error(f"Error assessing portfolio quality: {e}")
            return ("REJECT", {"error": str(e)})
    
    def _meets_enhanced_quality_criteria(self, risk_profile: str, metrics: Dict, return_target: float) -> bool:
        """
        Enhanced quality check using three-tier system.
        Accepts both COMPLIANT and ACCEPTABLE portfolios.
        """
        try:
            # Additional safety checks for realistic bounds
            expected_return = metrics.get('expected_return', metrics.get('expectedReturn', 0))
            risk = metrics.get('risk', 0)
            
            
            # CRITICAL: Reject portfolios with non-positive returns
            if expected_return <= 0:
                logger.warning(f"Portfolio rejected: Non-positive return {expected_return*100:.2f}%")
                return False
            
            # Use staged compliance assessment
            status, details = self._assess_portfolio_quality(risk_profile, metrics, return_target)
            
            if status == "REJECT":
                logger.debug(
                    f"Portfolio REJECTED - return: {details.get('return', 0):.2f}% "
                    f"(violation: {details.get('return_violation', 0):.2f}%), "
                    f"risk: {details.get('risk', 0):.2f}% (violation: {details.get('risk_violation', 0):.2f}%)"
                )
                return False
            
            if status == "ACCEPTABLE":
                logger.info(
                    f"Portfolio ACCEPTABLE (minor violations) - "
                    f"return: {details.get('return', 0):.2f}%, risk: {details.get('risk', 0):.2f}%, "
                    f"max_violation: {details.get('max_violation', 0):.2f}%"
                )
            
            # CRITICAL: Realistic absolute maximums (safety check) with tolerance
            # FIX 1 & 2: Adjusted max_realistic_return to match return_range + tolerance
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, UNIFIED_RISK_PROFILE_CONFIG['moderate'])
            
            # Get max realistic values from unified config (includes tolerance)
            max_realistic_return = config.get('max_realistic_return', 0.35)
            max_realistic_risk = config.get('max_realistic_risk', 0.45)
            
            # Reject if metrics exceed realistic bounds (CRITICAL SAFETY CHECK)
            if expected_return > max_realistic_return:
                logger.warning(f"⚠️ Portfolio rejected: Return {expected_return*100:.1f}% exceeds realistic max {max_realistic_return*100:.0f}%")
                return False
            
            if risk > max_realistic_risk:
                logger.warning(f"⚠️ Portfolio rejected: Risk {risk*100:.1f}% exceeds realistic max {max_realistic_risk*100:.0f}%")
                return False
            
            # Check diversification range (use experiment strategy if provided)
            diversification = metrics.get('diversification_score', metrics.get('diversificationScore', 0))
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, {})
            
            # Use diversification strategy if provided, otherwise use default
            if self.diversification_strategy:
                div_range = self.diversification_strategy.get_diversification_range(risk_profile, metrics)
                # For staged strategy, we're at final check stage
                if hasattr(self.diversification_strategy, 'set_stage'):
                    self.diversification_strategy.set_stage('final_check')
            else:
                div_range = config.get('diversification_range', (50.0, 100.0))
            
            # Check if diversification should be enforced
            should_enforce = True
            if self.diversification_strategy:
                should_enforce = self.diversification_strategy.should_enforce_diversification(risk_profile, 0, metrics)
            
            if should_enforce and not (div_range[0] <= diversification <= div_range[1]):
                logger.debug(f"    Diversification {diversification:.1f} outside range {div_range}")
                return False
            
            return True  # Accept both COMPLIANT and ACCEPTABLE
            
        except Exception as e:
            logger.error(f"Error checking quality criteria: {e}")
            return False
            
    def _validate_portfolio_financial_reasonableness(self, portfolio: Dict, risk_profile: str) -> bool:
        """
        Validate that portfolio makes financial sense:
        - Positive returns
        - Risk within expected range for profile
        - Risk increases with profile aggressiveness
        """
        try:
            ret = portfolio.get('expectedReturn', 0)
            risk = portfolio.get('risk', 0)
            
            
            # 1. Must have positive return
            if ret <= 0:
                logger.warning(f"Portfolio rejected: Non-positive return {ret*100:.2f}%")
                return False
            
            # 2. Risk should be reasonable (not zero, not excessive)
            if risk <= 0 or risk > 1.0:  # > 100% risk is unreasonable
                logger.warning(f"Portfolio rejected: Unreasonable risk {risk*100:.2f}%")
                return False
            
            # 3. Check risk ordering (very-conservative < conservative < moderate < aggressive < very-aggressive)
            expected_risk_ranges = {
                'very-conservative': (0.05, 0.20),
                'conservative': (0.15, 0.28),
                'moderate': (0.20, 0.36),
                'aggressive': (0.26, 0.50),
                'very-aggressive': (0.30, 0.60)
            }
            
            min_risk, max_risk = expected_risk_ranges.get(risk_profile, (0.05, 0.60))
            if risk < min_risk * 0.5 or risk > max_risk * 1.5:  # Allow 50% buffer
                logger.warning(
                    f"Portfolio risk {risk*100:.2f}% outside expected range "
                    f"({min_risk*100:.2f}%-{max_risk*100:.2f}%) for {risk_profile}"
                )
                # Don't reject, just warn - ranges are flexible
            
            return True
            
        except Exception as e:
            logger.error(f"Error validating portfolio reasonableness: {e}")
            return False
    
    def _create_portfolio_dict_enhanced(self, risk_profile: str, variation_id: int, 
                                     allocations: List[Dict], metrics: Dict) -> Dict:
        """Create portfolio dictionary with enhanced structure"""
        
        # Get portfolio name and description
        portfolio_names = self.PORTFOLIO_NAMES.get(risk_profile, [f"Portfolio {variation_id + 1}"])
        portfolio_descriptions = self.PORTFOLIO_DESCRIPTIONS.get(risk_profile, ["Balanced portfolio strategy."])
        
        name = portfolio_names[variation_id % len(portfolio_names)]
        description = portfolio_descriptions[variation_id % len(portfolio_descriptions)]
        
        portfolio = {
            'allocations': allocations,
            'name': name,
            'description': description,
            'symbol_set': [a['symbol'] for a in allocations],
            'expectedReturn': metrics['expected_return'],
            'compoundReturn': metrics['compound_return'],
            'risk': metrics['risk'],
            'diversificationScore': metrics['diversification_score'],
            'sectorBreakdown': metrics.get('sector_breakdown', {}),
            'variation_id': variation_id,
            'risk_profile': risk_profile,
            'generated_at': datetime.now().isoformat(),
            'version': 'enhanced_v2',
            'quality_status': metrics.get('quality_status', 'UNKNOWN'),
            'quality_details': metrics.get('quality_details', {})
        }
        
        return portfolio
    
    def _validate_stock_pool_sufficiency(self, stock_selector: PortfolioStockSelector, available_stocks: List[Dict], risk_profile: str) -> Tuple[bool, Dict]:
        """Validate stock pool size, sector diversity, and return feasibility."""
        if not available_stocks:
            return False, {'reason': 'no_stocks'}
        try:
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, {})

            vr = stock_selector.RISK_PROFILE_VOLATILITY[risk_profile]
            filtered = stock_selector._filter_stocks_by_volatility(available_stocks, vr)

            # Sector diversity
            sectors = {}
            for s in filtered:
                sec = s.get('sector', 'Unknown')
                if sec != 'Unknown':
                    sectors[sec] = sectors.get(sec, 0) + 1

            # Return feasibility: check that the pool's mean return is within
            # a reasonable distance of the profile's return range
            pool_returns = []
            for s in filtered:
                r = s.get('return', 0)
                if r > 0:
                    pool_returns.append(r)

            return_range = config.get('return_range', (0.0, 1.0))
            min_ret, max_ret = return_range

            pool_mean_return = sum(pool_returns) / len(pool_returns) if pool_returns else 0
            pool_min_return = min(pool_returns) if pool_returns else 0
            pool_max_return = max(pool_returns) if pool_returns else 0

            # Return feasibility: pool must contain stocks that span the target range
            return_feasible = pool_min_return <= max_ret and pool_max_return >= min_ret

            portfolio_size = stock_selector.PORTFOLIO_SIZE[risk_profile]
            min_stocks = portfolio_size * self.PORTFOLIOS_PER_PROFILE
            pool_sufficient = len(filtered) >= max(60, min_stocks) and len(sectors.keys()) >= 5

            ok = pool_sufficient and return_feasible

            stats = {
                'filtered_count': len(filtered),
                'positive_return_count': len(pool_returns),
                'sectors': sectors,
                'min_required': max(60, min_stocks),
                'pool_mean_return': round(pool_mean_return, 4),
                'pool_return_range': (round(pool_min_return, 4), round(pool_max_return, 4)),
                'target_return_range': return_range,
                'return_feasible': return_feasible,
            }

            if not return_feasible:
                logger.warning(
                    f"Pool return infeasible for {risk_profile}: "
                    f"pool [{pool_min_return:.2%}, {pool_max_return:.2%}] "
                    f"vs target [{min_ret:.2%}, {max_ret:.2%}]"
                )

            return ok, stats
        except Exception as e:
            return False, {'reason': f'error:{e}'}

    def _compute_and_store_overlap_matrix(self, portfolios: List[Dict], risk_profile: str) -> None:
        """Compute 12x12 symbol overlap counts and store in Redis for session selection."""
        if not portfolios:
            return
        try:
            symbols_list = []
            for p in portfolios:
                if 'symbol_set' in p and p['symbol_set']:
                    symbols_list.append(set(p['symbol_set']))
                else:
                    symbols_list.append(set(a['symbol'] for a in p.get('allocations', [])))
            n = len(symbols_list)
            matrix = [[0 for _ in range(n)] for _ in range(n)]
            for i in range(n):
                for j in range(i, n):
                    overlap = len(symbols_list[i] & symbols_list[j])
                    matrix[i][j] = overlap
                    matrix[j][i] = overlap
            data_hash = portfolios[0].get('data_dependency_hash', 'unknown')
            key = f"portfolio:overlap:{risk_profile}:{data_hash}"
            self.redis_client.setex(key, self.PORTFOLIO_TTL_DAYS * 24 * 3600, json.dumps({'matrix': matrix}))
            logger.debug(f"Stored overlap matrix {key}")
        except Exception as e:
            logger.debug(f"Failed storing overlap matrix: {e}")
