"""Redis startup-state classification for automatic cache recovery.

This module isolates the decision of *what kind of startup we are in* so it can
be unit-tested independently of the FastAPI lifespan.

Background
----------
The per-ticker cache is stored under ``ticker_data:prices:*`` / ``ticker_data:sector:*``
keys (with a TTL). Portfolio recommendations live under ``portfolio_bucket:*``.

A production incident occurred where the ticker cache was lost (Redis restart /
wipe) but the ``portfolio_bucket:*`` keys survived. The old startup check only
treated Redis as "cold" when *both* price keys and portfolio keys were absent,
so this state was misclassified as a healthy "warm start" and the ticker cache
was never re-warmed. Every Mini-Lesson request then returned
"Ticker <X> data not available in cache" (HTTP 404), surfacing in the UI as
"Unable to load financial data."

The fix: treat *an empty ticker cache* as requiring an automatic re-warm,
regardless of whether other key families survived.
"""

import os
from enum import Enum


def automatic_price_fetch_enabled() -> bool:
    """Whether the app may download prices that nobody asked for.

    On unless AUTOMATIC_PRICE_FETCH=false, which suits a local machine. Refreshes that
    someone starts themselves, such as the admin endpoints, do not depend on it.
    """
    return os.environ.get("AUTOMATIC_PRICE_FETCH", "true").strip().lower() not in ("false", "0", "no", "off")


class RedisStartupState(str, Enum):
    """Classification of Redis contents observed at application startup."""

    #: No keys at all — brand-new / fully flushed Redis.
    EMPTY = "empty"

    #: Some keys exist (e.g. portfolio buckets, config) but the per-ticker
    #: price cache is gone. This is the incident case and MUST trigger a warm.
    TICKER_CACHE_MISSING = "ticker_cache_missing"

    #: Ticker price cache is present — healthy warm start.
    WARM = "warm"


def classify_redis_state(
    db_size: int,
    price_key_count: int,
    portfolio_key_count: int,
) -> RedisStartupState:
    """Classify Redis startup state from observed key counts.

    Args:
        db_size: Total number of keys in the Redis logical database (``DBSIZE``).
        price_key_count: Number of ``ticker_data:prices:*`` keys.
        portfolio_key_count: Number of ``portfolio_bucket:*`` keys.

    Returns:
        The :class:`RedisStartupState` describing the cache.

    Note:
        ``portfolio_key_count`` is accepted for symmetry and future policy
        (e.g. deciding whether portfolios also need regeneration); the ticker
        warm decision intentionally depends only on the price-key count so that
        surviving portfolio buckets can never mask a lost ticker cache.
    """
    if db_size <= 0:
        return RedisStartupState.EMPTY
    if price_key_count <= 0:
        return RedisStartupState.TICKER_CACHE_MISSING
    return RedisStartupState.WARM


def needs_ticker_warm(state: RedisStartupState) -> bool:
    """Return True when the per-ticker cache must be (re)warmed at startup."""
    return state in (RedisStartupState.EMPTY, RedisStartupState.TICKER_CACHE_MISSING)


#: Minimum number of usable sector lists for the Mini-Lesson to form a pair.
#: The UI needs at least two distinct sector lists to build an asset pair.
MIN_MINI_LESSON_LISTS = 2


def should_cache_mini_lesson(list_count: int) -> bool:
    """Return True only when a Mini-Lesson asset result is worth caching.

    Caching an empty/degraded result (computed while the ticker cache was cold)
    would pin that emptiness for the full 48h TTL, so the Mini-Lesson stays
    broken long after ticker data is restored. Only cache a result that has
    enough usable sector lists to actually drive the feature.
    """
    return list_count >= MIN_MINI_LESSON_LISTS
