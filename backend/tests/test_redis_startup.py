"""Tests for Redis startup-state classification.

Regression coverage for the production incident where the per-ticker cache
(``ticker_data:prices:*``) was empty but surviving ``portfolio_bucket:*`` keys
made the startup logic treat it as a healthy "warm start", so ticker data was
never re-warmed and the Mini-Lesson endpoints returned "Unable to load
financial data".
"""

import pytest

from utils.redis_startup import (
    MIN_MINI_LESSON_LISTS,
    RedisStartupState,
    classify_redis_state,
    needs_ticker_warm,
    should_cache_mini_lesson,
)


class TestClassifyRedisState:
    def test_totally_empty_is_empty(self):
        assert classify_redis_state(db_size=0, price_key_count=0, portfolio_key_count=0) == RedisStartupState.EMPTY

    def test_healthy_cache_is_warm(self):
        assert classify_redis_state(db_size=5000, price_key_count=1600, portfolio_key_count=120) == RedisStartupState.WARM

    def test_ticker_cache_missing_but_buckets_survive(self):
        """The incident case: no price keys, but portfolio buckets exist."""
        assert (
            classify_redis_state(db_size=151, price_key_count=0, portfolio_key_count=120)
            == RedisStartupState.TICKER_CACHE_MISSING
        )

    def test_ticker_cache_missing_with_only_config_keys(self):
        """No price keys, no buckets, but db not empty (config/ticker-list keys)."""
        assert (
            classify_redis_state(db_size=25, price_key_count=0, portfolio_key_count=0)
            == RedisStartupState.TICKER_CACHE_MISSING
        )


class TestNeedsTickerWarm:
    @pytest.mark.parametrize(
        "state,expected",
        [
            (RedisStartupState.EMPTY, True),
            (RedisStartupState.TICKER_CACHE_MISSING, True),
            (RedisStartupState.WARM, False),
        ],
    )
    def test_warm_required_for_empty_and_missing(self, state, expected):
        assert needs_ticker_warm(state) is expected


class TestShouldCacheMiniLesson:
    def test_empty_result_is_not_cached(self):
        """Regression: an empty result computed during a cold cache must NOT be pinned for 48h."""
        assert should_cache_mini_lesson(0) is False

    def test_single_list_is_not_cached(self):
        """A single list cannot form a pair, so it is degraded and not worth caching."""
        assert should_cache_mini_lesson(1) is False

    def test_enough_lists_are_cached(self):
        assert should_cache_mini_lesson(MIN_MINI_LESSON_LISTS) is True
        assert should_cache_mini_lesson(11) is True
