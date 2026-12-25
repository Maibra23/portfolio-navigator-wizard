"""Tests for raw portfolio-bucket reads.

Regression coverage for ``/portfolio-validation/{risk_profile}`` returning HTTP 500
for every risk profile with::

    'RedisPortfolioManager' object has no attribute 'get_portfolio_bucket'

The endpoint reports how many portfolios in a bucket are duplicates, so it needs the
bucket exactly as persisted. ``get_portfolio_recommendations`` cannot serve that role:
it deduplicates, sorts and rotates, which would report every bucket as duplicate-free
and turn a loud 500 into a silently always-passing validation.
"""

import json

from utils.redis_portfolio_manager import RedisPortfolioManager


class _FakePipeline:
    """Minimal stand-in for a redis pipeline: queues GETs, replays stored values."""

    def __init__(self, store):
        self._store = store
        self._keys = []

    def get(self, key):
        self._keys.append(key)

    def execute(self):
        return [self._store.get(key) for key in self._keys]


class _FakeRedis:
    def __init__(self, store):
        self._store = store

    def pipeline(self, transaction=False):
        return _FakePipeline(self._store)


def _portfolio(symbol: str, allocation: float, variation_id: int) -> dict:
    return {
        'variation_id': variation_id,
        'expectedReturn': 0.12,
        'allocations': [{'symbol': symbol, 'allocation': allocation}],
    }


def _bucket_store(risk_profile: str, portfolios: list) -> dict:
    return {
        f"portfolio_bucket:v2:{risk_profile}:{i}": json.dumps(p).encode()
        for i, p in enumerate(portfolios)
    }


class TestGetPortfolioBucket:
    def test_method_exists(self):
        """Regression: the missing method is what raised AttributeError -> HTTP 500."""
        assert hasattr(RedisPortfolioManager, 'get_portfolio_bucket')

    def test_returns_all_stored_portfolios_in_slot_order(self):
        portfolios = [_portfolio('AAPL', 50.0, 0), _portfolio('MSFT', 50.0, 1)]
        manager = RedisPortfolioManager(_FakeRedis(_bucket_store('moderate', portfolios)))

        result = manager.get_portfolio_bucket('moderate')

        assert [p['variation_id'] for p in result] == [0, 1]

    def test_preserves_duplicates(self):
        """The validation endpoint counts duplicates, so they must survive the read."""
        duplicate = _portfolio('AAPL', 50.0, 0)
        portfolios = [duplicate, dict(duplicate), _portfolio('MSFT', 50.0, 2)]
        manager = RedisPortfolioManager(_FakeRedis(_bucket_store('moderate', portfolios)))

        result = manager.get_portfolio_bucket('moderate')

        assert len(result) == 3, "deduplicating here would hide the duplicates being audited"

    def test_partial_bucket_returns_only_present_slots(self):
        """Moderate's real state: 10/12 slots stored."""
        store = _bucket_store('moderate', [_portfolio('AAPL', 100.0, i) for i in range(10)])
        manager = RedisPortfolioManager(_FakeRedis(store))

        assert len(manager.get_portfolio_bucket('moderate')) == 10

    def test_empty_bucket_returns_empty_list(self):
        manager = RedisPortfolioManager(_FakeRedis({}))

        assert manager.get_portfolio_bucket('moderate') == []

    def test_undecodable_slot_is_skipped_not_fatal(self):
        store = _bucket_store('moderate', [_portfolio('AAPL', 100.0, 0)])
        store['portfolio_bucket:v2:moderate:1'] = b'{not valid json'
        manager = RedisPortfolioManager(_FakeRedis(store))

        result = manager.get_portfolio_bucket('moderate')

        assert [p['variation_id'] for p in result] == [0]

    def test_no_redis_client_returns_empty_list(self):
        manager = RedisPortfolioManager(None)

        assert manager.get_portfolio_bucket('moderate') == []
