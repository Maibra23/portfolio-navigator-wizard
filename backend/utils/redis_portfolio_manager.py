#!/usr/bin/env python3
"""
Redis Portfolio Manager
Handles storage and retrieval of enhanced portfolios in Redis
Manages TTL and portfolio metadata
"""

import json
import logging
import random
import time
from datetime import datetime
from typing import List, Dict, Optional
from functools import wraps
from . import portfolio_cache_keys as cache_keys
import redis

logger = logging.getLogger(__name__)


def redis_retry(max_retries: int = 3, base_delay: float = 0.1, max_delay: float = 2.0):
    """
    Decorator for Redis operations with exponential backoff retry.
    Handles transient connection errors (max clients reached, timeout, etc.)
    """
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            last_exception = None
            for attempt in range(max_retries + 1):
                try:
                    return func(*args, **kwargs)
                except redis.exceptions.ConnectionError as e:
                    last_exception = e
                    error_msg = str(e).lower()
                    if "max number of clients" in error_msg or "connection" in error_msg:
                        if attempt < max_retries:
                            delay = min(base_delay * (2 ** attempt), max_delay)
                            delay = delay * (0.5 + random.random())
                            logger.warning(
                                f"Redis connection error (attempt {attempt + 1}/{max_retries + 1}): {e}. "
                                f"Retrying in {delay:.2f}s..."
                            )
                            time.sleep(delay)
                            continue
                    raise
                except redis.exceptions.TimeoutError as e:
                    last_exception = e
                    if attempt < max_retries:
                        delay = min(base_delay * (2 ** attempt), max_delay)
                        delay = delay * (0.5 + random.random())
                        logger.warning(
                            f"Redis timeout (attempt {attempt + 1}/{max_retries + 1}): {e}. "
                            f"Retrying in {delay:.2f}s..."
                        )
                        time.sleep(delay)
                        continue
                    raise
            raise last_exception
        return wrapper
    return decorator

def compound_or_lowest(portfolio: Dict) -> float:
    """The compound return for sorting. A portfolio without one comes last."""
    value = portfolio.get('compoundReturn')
    return float('-inf') if value is None else value


class RedisPortfolioManager:
    """
    Manages portfolio storage and retrieval in Redis
    Handles TTL management and portfolio metadata
    """
    
    def __init__(self, redis_client):
        self.redis_client = redis_client
        self.PORTFOLIO_TTL_DAYS = 7  # Background regeneration handles refresh before expiry
        self.PORTFOLIO_TTL_SECONDS = self.PORTFOLIO_TTL_DAYS * 24 * 3600
        self.PORTFOLIOS_PER_PROFILE = 12  # Backend expects 12 portfolios per risk profile
        
        if not self.redis_client:
            logger.warning("⚠️ Redis client not available, portfolio caching disabled")
    
    def _validate_portfolio_compliance(self, portfolio: Dict, risk_profile: str) -> bool:
        """
        Final compliance check using three-tier system.
        Accepts portfolios with violations ≤2% (COMPLIANT or ACCEPTABLE).
        """
        try:
            from .risk_profile_config import UNIFIED_RISK_PROFILE_CONFIG
            
            config = UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile)
            if not config:
                logger.warning(f"No config found for {risk_profile}")
                return False
            
            # Get metrics (handle both decimal and percentage formats)
            ret = portfolio.get('expectedReturn', 0)
            risk = portfolio.get('risk', 0)
            
            
            # CRITICAL: Reject portfolios with non-positive returns
            if ret <= 0:
                logger.error(
                    f"🔴 Storage REJECTED portfolio: Non-positive return {ret*100:.2f}% "
                    f"for {risk_profile}. Stocks: {[a.get('symbol') for a in portfolio.get('allocations', [])[:3]]}"
                )
                return False
            
            # Use conservative config for aggressive profiles (align with generator)
            from .conservative_portfolio_generator import CONSERVATIVE_CONFIG
            if risk_profile in CONSERVATIVE_CONFIG:
                conservative = CONSERVATIVE_CONFIG[risk_profile]
                return_range = conservative['return_range']
                quality_risk_range = conservative['quality_risk_range']
                max_ret_effective = conservative.get('max_realistic_return', return_range[1])
            else:
                return_range = config['return_range']
                quality_risk_range = config['quality_risk_range']
                max_ret_effective = return_range[1]
            
            # Get valid ranges (these are in decimals)
            min_ret, max_ret = return_range
            min_risk, max_risk = quality_risk_range
            max_risk_variance = config.get('max_risk_variance', 0.05)
            risk_max = max_risk + max_risk_variance
            
            # Calculate violations (in percentage points)
            # For aggressive profiles: accept returns up to max_ret_effective (relaxed upper bound)
            return_violation_pct = 0
            if ret < min_ret:
                return_violation_pct = (min_ret - ret) * 100
            elif ret > max_ret_effective:
                return_violation_pct = (ret - max_ret_effective) * 100  # Hard cap
            elif ret > max_ret:
                return_violation_pct = 0  # Within relaxed upper bound
            
            risk_violation_pct = 0
            if risk < min_risk:
                risk_violation_pct = (min_risk - risk) * 100
            elif risk > risk_max:
                risk_violation_pct = (risk - risk_max) * 100
            
            max_violation_pct = max(return_violation_pct, risk_violation_pct)
            
            # Accept if violation ≤ 2% (COMPLIANT or ACCEPTABLE)
            if max_violation_pct <= 2.0:
                return True
            
            # Reject if violation > 2%
            logger.warning(
                f"Storage rejected portfolio: max_violation={max_violation_pct:.2f}%, "
                f"return={ret*100:.2f}%, risk={risk*100:.2f}%"
            )
            return False
            
        except Exception as e:
            logger.error(f"Error validating portfolio: {e}")
            return False

    @staticmethod
    def _composition(portfolio: Dict) -> tuple:
        """Shares and weights that identify a portfolio.

        The same shares with the same weights are the same portfolio, whatever
        it is called. This is the key the recommendation path already groups on,
        so write and read agree.
        """
        allocations = portfolio.get('allocations') or portfolio.get('portfolio') or []
        return tuple(sorted(
            (a.get('symbol') or a.get('ticker') or '', round(float(a.get('allocation', 0.0)), 1))
            for a in allocations
        ))

    # ---- Decision 2: compared portfolios are measured over the same months ----

    def _monthly_prices(self, symbol: str) -> Dict[str, float]:
        """Stored monthly closing prices for one share, keyed YYYY-MM."""
        if not self.redis_client:
            return {}
        cached = getattr(self, '_price_memo', None)
        if cached is None:
            cached = {}
            self._price_memo = cached
        if symbol in cached:
            return cached[symbol]
        out = {}
        try:
            raw = self.redis_client.get(f"ticker_data:prices:{symbol}")
            if raw:
                try:
                    import gzip
                    payload = json.loads(gzip.decompress(raw).decode())
                except Exception:
                    payload = json.loads(raw.decode())
                out = {str(k)[:7]: float(v) for k, v in payload.items()}
        except Exception as err:
            logger.debug(f"No stored prices for {symbol}: {err}")
        cached[symbol] = out
        return out

    def _portfolio_months(self, portfolio: Dict) -> Dict[str, Dict[str, float]]:
        """Prices per holding, for the months the holdings share."""
        allocations = portfolio.get('allocations') or portfolio.get('portfolio') or []
        series = {}
        for a in allocations:
            sym = a.get('symbol') or a.get('ticker')
            if not sym:
                return {}
            prices = self._monthly_prices(sym)
            if not prices:
                return {}
            series[sym] = prices
        return series

    def _compound_over(self, portfolio: Dict, months: List[str]) -> Optional[float]:
        """Compound yearly return over exactly these months, or None.

        Same definition the rest of the app uses:
        product(1 + monthly return) ** (12 / number of months) - 1
        """
        allocations = portfolio.get('allocations') or portfolio.get('portfolio') or []
        series = self._portfolio_months(portfolio)
        if not series or len(months) < 13:
            return None
        weights = {}
        total = sum(float(a.get('allocation', 0.0)) for a in allocations)
        if total <= 0:
            return None
        for a in allocations:
            sym = a.get('symbol') or a.get('ticker')
            weights[sym] = float(a.get('allocation', 0.0)) / total

        growth = 1.0
        counted = 0
        for prev, now in zip(months, months[1:]):
            step = 0.0
            for sym, w in weights.items():
                p0 = series[sym].get(prev)
                p1 = series[sym].get(now)
                if not p0 or p1 is None:
                    return None
                step += w * (p1 / p0 - 1.0)
            growth *= (1.0 + step)
            counted += 1
        if counted < 12:
            return None
        return growth ** (12.0 / counted) - 1.0

    def _rank_on_shared_months(self, portfolios: List[Dict]) -> Optional[Dict]:
        """Rank the shown portfolios over the months all of them share.

        Returns details of the window, or None when they share too few months
        to be compared. Each portfolio gets comparisonCompoundReturn so the page
        can show which figure the ranking used.
        """
        if len(portfolios) < 2:
            return None
        shared = None
        for p in portfolios:
            series = self._portfolio_months(p)
            if not series:
                return None
            months = None
            for prices in series.values():
                keys = set(prices.keys())
                months = keys if months is None else (months & keys)
            if not months:
                return None
            shared = months if shared is None else (shared & months)
        if not shared:
            return None

        months = sorted(shared)
        # Only a run of consecutive months can be compounded
        run, best = [months[0]], [months[0]]
        for prev, now in zip(months, months[1:]):
            py, pm = int(prev[:4]), int(prev[5:7])
            ny, nm = int(now[:4]), int(now[5:7])
            if ny * 12 + nm == py * 12 + pm + 1:
                run.append(now)
            else:
                if len(run) > len(best):
                    best = run
                run = [now]
        if len(run) > len(best):
            best = run
        if len(best) < 13:
            return None

        values = {}
        for p in portfolios:
            value = self._compound_over(p, best)
            if value is None:
                return None
            values[id(p)] = value
        for p in portfolios:
            p['comparisonCompoundReturn'] = values[id(p)]
            p['comparisonMonths'] = len(best) - 1
            p['comparisonFrom'] = best[0]
            p['comparisonTo'] = best[-1]
        portfolios.sort(key=lambda p: values[id(p)], reverse=True)
        return {'months': len(best) - 1, 'from': best[0], 'to': best[-1]}

    def _filter_valid_portfolios(self, portfolios: List[Dict], risk_profile: str) -> List[Dict]:
        """Keep only compliant portfolios, and only one copy of each."""
        validated = []
        rejected = 0
        duplicates = 0
        seen = set()

        for portfolio in portfolios:
            if not self._validate_portfolio_compliance(portfolio, risk_profile):
                rejected += 1
                continue
            composition = self._composition(portfolio)
            if composition and composition in seen:
                # Storing it would waste a slot: the recommendation path groups
                # identical compositions, so a copy can never be shown anyway.
                duplicates += 1
                logger.info(
                    f"Duplicate portfolio not stored for {risk_profile}: "
                    f"{[sym for sym, _ in composition][:4]}"
                )
                continue
            seen.add(composition)
            validated.append(portfolio)

        if rejected > 0:
            logger.warning(f"Rejected {rejected} non-compliant portfolios before storage for {risk_profile}")
        if duplicates > 0:
            logger.warning(
                f"Dropped {duplicates} duplicate portfolios before storage for {risk_profile}; "
                f"{len(validated)} distinct portfolios remain"
            )
        
        return validated

    @redis_retry(max_retries=3, base_delay=0.1, max_delay=2.0)
    def store_portfolio_bucket(self, risk_profile: str, portfolios: List[Dict]) -> bool:
        """Store 12 portfolios for a risk profile in Redis"""
        if not self.redis_client:
            logger.warning("⚠️ Redis not available, cannot store portfolios")
            return False
        
        try:
            # CRITICAL: First pass - reject any portfolio with non-positive returns
            # These should have been filtered during generation, but double-check here
            clean_portfolios = []
            rejected_count = 0
            for p in portfolios:
                ret = p.get('expectedReturn', 0)
                
                if ret > 0:
                    clean_portfolios.append(p)
                else:
                    rejected_count += 1
                    logger.error(
                        f"🔴 PRE-STORAGE REJECTION: Portfolio with return {ret*100:.2f}% "
                        f"for {risk_profile}. Stocks: {[a.get('symbol') for a in p.get('allocations', [])[:3]]}"
                    )
            
            if rejected_count > 0:
                logger.error(
                    f"🔴 {rejected_count} portfolios rejected for non-positive returns in {risk_profile}"
                )
            
            # Second pass - validate against profile constraints
            validated_portfolios = self._filter_valid_portfolios(clean_portfolios, risk_profile)
            
            if len(validated_portfolios) < 8:  # Require at least 8 valid portfolios
                logger.error(
                    f"Insufficient valid portfolios for {risk_profile}: "
                    f"{len(validated_portfolios)}/12 passed validation (rejected {rejected_count} for negative returns)"
                )
                return False
            
            if len(validated_portfolios) < len(portfolios):
                logger.warning(
                    f"Using {len(validated_portfolios)}/{len(portfolios)} portfolios "
                    f"after validation for {risk_profile}"
                )
            
            # Use validated portfolios instead of original
            portfolios = validated_portfolios

            bucket_key = cache_keys.portfolio_bucket(risk_profile)
            
            # Store each portfolio with FINAL validation
            stored_count = 0
            for i, portfolio in enumerate(portfolios):
                # FINAL CHECK: Absolutely no negative returns allowed
                final_ret = portfolio.get('expectedReturn', 0)
                
                if final_ret <= 0:
                    logger.error(
                        f"🔴 FINAL STORAGE BLOCK: Portfolio {i+1} has non-positive return "
                        f"{final_ret*100:.2f}%. NOT storing this portfolio."
                    )
                    continue  # Skip this portfolio
                
                portfolio_key = f"{bucket_key}:{stored_count}"
                portfolio_json = json.dumps(portfolio, default=str)
                
                self.redis_client.setex(
                    portfolio_key,
                    self.PORTFOLIO_TTL_SECONDS,
                    portfolio_json
                )
                
                stored_count += 1
                logger.debug(f"✅ Stored portfolio {stored_count} for {risk_profile}")
            
            # Check if we stored enough portfolios
            if stored_count < 8:
                logger.error(
                    f"🔴 Only stored {stored_count} portfolios for {risk_profile} (need at least 8)"
                )
                return False
            
            # Store metadata
            metadata = {
                'risk_profile': risk_profile,
                'portfolio_count': stored_count,
                'generated_at': datetime.now().isoformat(),
                'data_dependency_hash': portfolios[0].get('data_dependency_hash', 'unknown') if portfolios else 'unknown',
                'ttl_days': self.PORTFOLIO_TTL_DAYS,
                'last_updated': datetime.now().isoformat()
            }
            
            self.redis_client.setex(
                f"{bucket_key}:metadata",
                self.PORTFOLIO_TTL_SECONDS,
                json.dumps(metadata, default=str)
            )
            
            logger.info(f"✅ Successfully stored {stored_count} portfolios for {risk_profile} in Redis")
            
            # Auto-update PORTFOLIOS_IN_REDIS.md
            try:
                self._update_portfolios_markdown()
            except Exception as e:
                logger.debug(f"Auto-update markdown failed: {e}")
            
            return True
            
        except Exception as e:
            logger.error(f"❌ Failed to store portfolios for {risk_profile}: {e}")
            return False
    
    @redis_retry(max_retries=3, base_delay=0.1, max_delay=2.0)
    def get_portfolio_bucket(self, risk_profile: str) -> List[Dict]:
        """Get every stored portfolio for a risk profile, exactly as persisted.

        Unlike :meth:`get_portfolio_recommendations`, this performs no
        deduplication, sorting or rotation. Callers auditing bucket contents (e.g.
        the portfolio-validation endpoint, which reports the duplicate count) need
        the raw slots — deduplicating here would silently hide the very duplicates
        such callers exist to detect.

        Args:
            risk_profile: Risk profile whose bucket should be read.

        Returns:
            The portfolios present in the bucket, in slot order. Missing or
            undecodable slots are skipped, so the list may be shorter than
            ``PORTFOLIOS_PER_PROFILE``.
        """
        if not self.redis_client:
            logger.warning("⚠️ Redis not available, cannot retrieve portfolio bucket")
            return []

        try:
            # Batch all slot reads into a single round-trip (see get_portfolio_count)
            bucket_key = cache_keys.portfolio_bucket(risk_profile)
            pipeline = self.redis_client.pipeline(transaction=False)

            for i in range(self.PORTFOLIOS_PER_PROFILE):
                pipeline.get(f"{bucket_key}:{i}")

            portfolios = []
            for i, portfolio_data in enumerate(pipeline.execute()):
                if not portfolio_data:
                    continue
                try:
                    portfolios.append(json.loads(portfolio_data))
                except json.JSONDecodeError as e:
                    logger.warning(f"⚠️ Failed to decode portfolio {i} for {risk_profile}: {e}")

            return portfolios

        except Exception as e:
            logger.error(f"Error reading portfolio bucket for {risk_profile}: {e}")
            return []

    @redis_retry(max_retries=3, base_delay=0.1, max_delay=2.0)
    def get_portfolio_recommendations(self, risk_profile: str, count: int = 3) -> List[Dict]:
        """Get portfolio recommendations from Redis with Top Pick as highest return"""
        if not self.redis_client:
            logger.warning("⚠️ Redis not available, cannot retrieve portfolios")
            return []
        
        try:
            # Use correct key format for recommendation portfolios
            bucket_key = cache_keys.portfolio_bucket(risk_profile)
            available_portfolios = []
            
            # Load portfolios from Redis
            for i in range(self.PORTFOLIOS_PER_PROFILE):
                portfolio_key = f"{bucket_key}:{i}"
                portfolio_data = self.redis_client.get(portfolio_key)
                
                if portfolio_data:
                    try:
                        portfolio = json.loads(portfolio_data)
                        available_portfolios.append(portfolio)
                    except json.JSONDecodeError as e:
                        logger.warning(f"⚠️ Failed to decode portfolio {i} for {risk_profile}: {e}")
                        continue
                else:
                    logger.debug(f"Portfolio {i} not found in Redis for {risk_profile}")
            
            # The same shares and weights under another name are the same portfolio
            unique_portfolios = {}
            for p in available_portfolios:
                allocations = p.get('allocations') or p.get('portfolio') or []
                composition = tuple(sorted(
                    (a.get('symbol') or a.get('ticker') or '', round(float(a.get('allocation', 0.0)), 1)) for a in allocations
                ))
                unique_portfolios.setdefault(composition, p)
            available_portfolios = list(unique_portfolios.values())
            if len(available_portfolios) < count:
                logger.warning(f"⚠️ Only {len(available_portfolios)} portfolios available for {risk_profile}, need {count}")
            if not available_portfolios:
                return []

            # Decision 3: a suggestion above the risk limit is shown only when
            # it is needed. When at least `count` portfolios are within the
            # limit, only those are offered. When fewer are within, all of them
            # are shown and the empty places are filled with the lowest-risk of
            # the rest, so the user is never pushed further above the limit
            # than necessary.
            try:
                from .risk_profile_config import get_max_risk_for_profile
                max_risk = get_max_risk_for_profile(risk_profile)
            except Exception:
                max_risk = None

            if max_risk is None:
                pool, fillers = available_portfolios, []
            else:
                pool = [p for p in available_portfolios
                        if float(p.get('risk') or 0.0) <= max_risk]
                fillers = sorted(
                    (p for p in available_portfolios
                     if float(p.get('risk') or 0.0) > max_risk),
                    key=lambda p: float(p.get('risk') or 0.0)
                )

            if len(pool) >= count:
                # Decision 4: which of the eligible ones are shown still
                # changes every minute.
                rotation = int(time.time() // 60) % len(pool)
                selected_portfolios = (pool[rotation:] + pool[:rotation])[:count]
            else:
                if fillers:
                    logger.info(
                        f"{risk_profile}: only {len(pool)} portfolios are within the "
                        f"{max_risk*100:.0f}% limit, filling {count - len(pool)} place(s) "
                        f"with the lowest-risk portfolios above it"
                    )
                selected_portfolios = (pool + fillers)[:count]

            for portfolio in selected_portfolios:
                portfolio['aboveRiskLimit'] = (
                    max_risk is not None and float(portfolio.get('risk') or 0.0) > max_risk
                )
                portfolio['riskLimit'] = max_risk

            # The highest compound return comes first, and only that one is the
            # top pick. Decision 2: the three shown portfolios are ranked over
            # the months they all share, so a portfolio with a short history is
            # not compared against one with twenty years. When they share too
            # few months the stored figures are used and the page is told that
            # the periods differ.
            window = self._rank_on_shared_months(selected_portfolios)
            if window is None:
                selected_portfolios.sort(key=compound_or_lowest, reverse=True)
                for portfolio in selected_portfolios:
                    portfolio['comparablePeriod'] = False
                logger.warning(
                    f"{risk_profile}: the shown portfolios share too few months, "
                    f"so they are compared over their own periods"
                )
            else:
                for portfolio in selected_portfolios:
                    portfolio['comparablePeriod'] = True
                logger.info(
                    f"{risk_profile}: ranked over {window['months']} shared months "
                    f"({window['from']} to {window['to']})"
                )
            for position, portfolio in enumerate(selected_portfolios):
                portfolio['isTopPick'] = position == 0
                portfolio['name'] = portfolio.get('name', 'Portfolio').removeprefix('Top Pick - ')

            logger.info(f"✅ Retrieved {len(selected_portfolios)} portfolio recommendations for {risk_profile}")
            return selected_portfolios
                
        except Exception as e:
            logger.error(f"❌ Error retrieving portfolios for {risk_profile}: {e}")
            return []
    
    def _select_random_portfolios(self, portfolios: List[Dict], count: int) -> List[Dict]:
        """Select random portfolios deterministically based on current time"""
        if len(portfolios) <= count:
            return portfolios
        
        # Use current hour as seed for daily variation
        current_hour = datetime.now().hour
        random.seed(current_hour)
        
        return random.sample(portfolios, count)
    
    def get_portfolio_metadata(self, risk_profile: str) -> Optional[Dict]:
        """Get metadata for a specific risk profile"""
        if not self.redis_client:
            return None
        
        try:
            metadata_key = f"{cache_keys.portfolio_bucket(risk_profile)}:metadata"
            metadata_data = self.redis_client.get(metadata_key)
            
            if metadata_data:
                return json.loads(metadata_data)
            return None
            
        except Exception as e:
            logger.error(f"Error getting metadata for {risk_profile}: {e}")
            return None
    
    @redis_retry(max_retries=3, base_delay=0.1, max_delay=2.0)
    def is_portfolio_bucket_available(self, risk_profile: str) -> bool:
        """Check if portfolio bucket is available in Redis"""
        if not self.redis_client:
            return False

        try:
            # Check if at least one portfolio exists
            bucket_key = f"{cache_keys.portfolio_bucket(risk_profile)}:0"
            return self.redis_client.exists(bucket_key) > 0

        except Exception as e:
            logger.error(f"Error checking portfolio availability for {risk_profile}: {e}")
            return False
    
    @redis_retry(max_retries=3, base_delay=0.1, max_delay=2.0)
    def get_portfolio_count(self, risk_profile: str) -> int:
        """Get the number of portfolios available for a risk profile.

        Optimized to use a single pipeline call instead of 12 individual calls,
        reducing connection usage and improving performance.
        """
        if not self.redis_client:
            return 0

        try:
            # Use pipeline to batch all EXISTS checks into a single round-trip
            bucket_key = cache_keys.portfolio_bucket(risk_profile)
            pipeline = self.redis_client.pipeline(transaction=False)

            for i in range(self.PORTFOLIOS_PER_PROFILE):
                portfolio_key = f"{bucket_key}:{i}"
                pipeline.exists(portfolio_key)

            results = pipeline.execute()
            return sum(1 for exists in results if exists)

        except Exception as e:
            logger.error(f"Error counting portfolios for {risk_profile}: {e}")
            return 0
    
    @redis_retry(max_retries=3, base_delay=0.1, max_delay=2.0)
    def get_valid_portfolio_count(self, risk_profile: str) -> int:
        """Get the number of VALID portfolios (with stocks) available for a risk profile.

        Optimized to use a single pipeline call instead of 12 individual GET calls.
        """
        if not self.redis_client:
            return 0

        try:
            # Use pipeline to batch all GET calls into a single round-trip
            bucket_key = cache_keys.portfolio_bucket(risk_profile)
            pipeline = self.redis_client.pipeline(transaction=False)

            for i in range(self.PORTFOLIOS_PER_PROFILE):
                portfolio_key = f"{bucket_key}:{i}"
                pipeline.get(portfolio_key)

            results = pipeline.execute()

            count = 0
            for portfolio_data in results:
                if portfolio_data:
                    try:
                        portfolio = json.loads(portfolio_data)
                        allocations = portfolio.get('allocations', [])
                        # Count stocks (assetType='stock' or no assetType specified)
                        stock_count = len([a for a in allocations if a.get('assetType') == 'stock' or not a.get('assetType')])
                        if stock_count > 0:
                            count += 1
                    except (json.JSONDecodeError, KeyError, TypeError):
                        continue

            return count

        except Exception as e:
            logger.error(f"Error counting valid portfolios for {risk_profile}: {e}")
            return 0
    
    def clear_portfolio_bucket(self, risk_profile: str) -> bool:
        """Clear all portfolios for a specific risk profile"""
        if not self.redis_client:
            return False
        
        try:
            bucket_key = cache_keys.portfolio_bucket(risk_profile)
            
            # Delete all portfolios
            for i in range(self.PORTFOLIOS_PER_PROFILE):
                portfolio_key = f"{bucket_key}:{i}"
                self.redis_client.delete(portfolio_key)
            
            # Delete metadata
            metadata_key = f"{bucket_key}:metadata"
            self.redis_client.delete(metadata_key)
            
            logger.info(f"✅ Cleared portfolio bucket for {risk_profile}")
            return True
            
        except Exception as e:
            logger.error(f"❌ Failed to clear portfolio bucket for {risk_profile}: {e}")
            return False
    
    def get_all_portfolio_buckets_status(self) -> Dict[str, Dict]:
        """Get status of all portfolio buckets"""
        risk_profiles = ['very-conservative', 'conservative', 'moderate', 'aggressive', 'very-aggressive']
        status = {}
        
        for risk_profile in risk_profiles:
            try:
                metadata = self.get_portfolio_metadata(risk_profile)
                portfolio_count = self.get_portfolio_count(risk_profile)
                
                status[risk_profile] = {
                    'available': portfolio_count > 0,
                    'portfolio_count': portfolio_count,
                    'expected_count': self.PORTFOLIOS_PER_PROFILE,
                    'metadata': metadata,
                    'last_updated': metadata.get('last_updated') if metadata else None
                }
                
            except Exception as e:
                logger.error(f"Error getting status for {risk_profile}: {e}")
                status[risk_profile] = {
                    'available': False,
                    'portfolio_count': 0,
                    'expected_count': self.PORTFOLIOS_PER_PROFILE,
                    'metadata': None,
                    'last_updated': None,
                    'error': str(e)
                }
        
        return status
    
    def get_portfolio_ttl_info(self, risk_profile: str) -> Optional[Dict]:
        """Get TTL information for portfolio bucket"""
        if not self.redis_client:
            return None
        
        try:
            bucket_key = f"{cache_keys.portfolio_bucket(risk_profile)}:0"
            ttl_seconds = self.redis_client.ttl(bucket_key)
            
            if ttl_seconds > 0:
                ttl_days = ttl_seconds // 86400
                ttl_hours = (ttl_seconds % 86400) // 3600
                
                return {
                    'ttl_seconds': ttl_seconds,
                    'ttl_days': ttl_days,
                    'ttl_hours': ttl_hours,
                    'expires_in': f"{ttl_days}d {ttl_hours}h",
                    'expires_at': datetime.now().timestamp() + ttl_seconds
                }
            elif ttl_seconds == -1:
                return {'status': 'no_expiry', 'ttl_seconds': -1}
            else:
                return {'status': 'expired', 'ttl_seconds': 0}
                
        except Exception as e:
            logger.error(f"Error getting TTL info for {risk_profile}: {e}")
            return None
    
    def _update_portfolios_markdown(self):
        """Auto-update PORTFOLIOS_IN_REDIS.md with current portfolio data"""
        try:
            from datetime import datetime
            
            lines = [
                "# Portfolios in Redis",
                f"Generated: {datetime.now().isoformat()}",
                ""
            ]
            
            risk_profiles = ['very-conservative', 'conservative', 'moderate', 'aggressive', 'very-aggressive']
            
            # Return caps for highlighting
            caps = {
                'very-conservative': 0.12,
                'conservative': 0.15,
                'moderate': 0.25,
                'aggressive': 0.35,
                'very-aggressive': 0.45
            }
            
            total_portfolios = 0
            
            for rp in risk_profiles:
                try:
                    portfolios = self.get_portfolio_recommendations(rp, count=12)
                    lines.append(f"## {rp} ({len(portfolios)} portfolios)")
                    lines.append("")
                    
                    if not portfolios:
                        lines.append("*No portfolios found in Redis*")
                        lines.append("")
                        continue
                    
                    cap = caps.get(rp)
                    for idx, p in enumerate(portfolios):
                        total_portfolios += 1
                        name = p.get('name', f'Portfolio {idx+1}')
                        exp = p.get('expectedReturn')
                        risk = p.get('risk')
                        div = p.get('diversificationScore')
                        
                        # Check if above cap
                        is_above_cap = False
                        if cap is not None and isinstance(exp, (int, float)) and exp > cap:
                            is_above_cap = True
                        
                        # Format expected return
                        if isinstance(exp, (int, float)):
                            exp_disp = f"{exp:.2f}"
                        else:
                            exp_disp = f"{exp}"
                        
                        # Add header with cap warning if needed
                        if is_above_cap:
                            lines.append(f"### {idx+1}. {name} ⚠️ Above cap ({cap*100:.0f}%)")
                        else:
                            lines.append(f"### {idx+1}. {name}")
                        
                        lines.append(f"- expectedReturn: {exp_disp}")
                        lines.append(f"- risk: {risk}")
                        lines.append(f"- diversificationScore: {div}")
                        lines.append(f"- variation_id: {p.get('variation_id')}")
                        lines.append(f"- data_dependency_hash: {p.get('data_dependency_hash')}")
                        lines.append(f"- generated_at: {p.get('generated_at')}")
                        lines.append(f"- risk_profile: {rp}")
                        lines.append("")
                        lines.append("Allocations:")
                        lines.append("")
                        lines.append("| Symbol | Allocation | Sector | Name |")
                        lines.append("|---|---:|---|---|")
                        
                        allocs = p.get('allocations', [])
                        for alloc in allocs:
                            symbol = alloc.get('symbol', '')
                            allocation = alloc.get('allocation', 0)
                            sector = alloc.get('sector', '')
                            name_col = alloc.get('name', '')
                            lines.append(f"| {symbol} | {allocation:.1f}% | {sector} | {name_col} |")
                        
                        lines.append("")
                        
                except Exception as e:
                    lines.append(f"## {rp} (Error)")
                    lines.append("")
                    lines.append(f"*Error loading portfolios: {e}*")
                    lines.append("")
            
            lines.append("")
            lines.append(f"Total portfolios exported: {total_portfolios}")
            lines.append("")
            
            # Write to file (relative to project root)
            import os
            project_root = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
            markdown_path = os.path.join(project_root, "docs", "PORTFOLIOS_IN_REDIS.md")
            
            with open(markdown_path, 'w') as f:
                f.write('\n'.join(lines))
            
            logger.debug("✅ Auto-updated PORTFOLIOS_IN_REDIS.md")
            
        except Exception as e:
            logger.debug(f"Failed to auto-update markdown: {e}")
