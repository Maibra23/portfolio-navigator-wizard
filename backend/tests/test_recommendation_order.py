"""The first recommendation is the one with the highest compound return, and no portfolio is shown twice."""
import json

import pytest

from utils import portfolio_cache_keys as cache_keys
from utils.redis_portfolio_manager import RedisPortfolioManager


class Store(dict):
    def __bool__(self):
        return True


def bucket(monkeypatch, portfolios):
    keys = Store({f"{cache_keys.portfolio_bucket('moderate')}:{i}": json.dumps(p) for i, p in enumerate(portfolios)})
    return RedisPortfolioManager(keys)


def portfolio(name, compound, *symbols, average=0.1):
    return {"name": name, "variation_id": name, "compoundReturn": compound, "expectedReturn": average, "risk": 0.2,
            "allocations": [{"symbol": s, "allocation": 100 / len(symbols)} for s in symbols]}


@pytest.mark.parametrize("minute", range(4))
def test_the_highest_compound_return_comes_first_at_any_time(monkeypatch, minute):
    monkeypatch.setattr("time.time", lambda: minute * 60)
    manager = bucket(monkeypatch, [portfolio("A", 0.05, "X", average=0.30), portfolio("B", 0.12, "Y"), portfolio("C", 0.08, "Z")])

    shown = manager.get_portfolio_recommendations("moderate", count=3)

    assert [p["name"] for p in shown] == ["B", "C", "A"]
    assert [bool(p.get("isTopPick")) for p in shown] == [True, False, False]


def test_the_same_portfolio_under_another_name_is_shown_once(monkeypatch):
    manager = bucket(monkeypatch, [portfolio("A", 0.05, "X", "Y"), portfolio("B", 0.05, "Y", "X"), portfolio("C", 0.08, "Z")])

    assert [p["name"] for p in manager.get_portfolio_recommendations("moderate", count=3)] == ["C", "A"]
