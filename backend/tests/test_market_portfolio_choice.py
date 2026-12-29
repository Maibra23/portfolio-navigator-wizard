"""The market portfolio depends on the user's own shares and on the risk profile."""
import gzip
import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

import routers.portfolio as portfolio
from utils.portfolio_mvo_optimizer import PortfolioMVOptimizer
from utils.risk_profile_config import get_max_risk_for_profile

API = "/api/v1/portfolio"
PROFILES = ["very-conservative", "conservative", "moderate", "aggressive", "very-aggressive"]


def share(ticker, expected_return, volatility):
    return {"ticker": ticker, "expected_return": expected_return, "volatility": volatility}


def months(rows):
    return pd.period_range("2010-01", periods=rows, freq="M")


def made_up_returns(seed, yearly, risk, rows=180, common=None, part=0.0):
    """Monthly returns with exactly this yearly return and risk, partly moving with `common`."""
    own = np.random.default_rng(seed).normal(size=rows)
    mix = own if common is None else part * (common - common.mean()) / common.std() + (1 - part) * own
    mix = (mix - mix.mean()) / mix.std(ddof=1)
    return (1 + yearly) ** (1 / 12) - 1 + mix * risk / np.sqrt(12)


# Which shares are considered

def test_the_best_shares_are_picked_by_sharpe_ratio_and_not_by_name():
    eligible = [share(f"A{i:03d}", 0.05, 0.20) for i in range(250)] + [share("ZZZ", 0.20, 0.20)]

    pool = portfolio._candidates_best_first(eligible, set())

    assert pool[0] == "ZZZ"
    assert len(pool) == 200


def test_shares_with_figures_too_extreme_to_be_real_are_not_considered():
    eligible = [
        share("OK", 0.10, 0.20),
        share("GAIN", portfolio.MAX_PLAUSIBLE_RETURN + 0.01, 0.20),
        share("WILD", 0.10, portfolio.MAX_PLAUSIBLE_VOLATILITY + 0.01),
    ]

    assert portfolio._candidates_best_first(eligible, set()) == ["OK"]


@pytest.mark.parametrize("profile", PROFILES)
def test_each_profile_picks_among_shares_that_suit_it(profile):
    ceiling = get_max_risk_for_profile(profile)
    highest = portfolio.SUITED_VOLATILITY_HIGH_BY_PROFILE.get(profile, portfolio.SUITED_VOLATILITY_HIGH)
    eligible = [
        share("CALM", 0.1, ceiling * portfolio.SUITED_VOLATILITY_LOW - 0.01),
        share("FITS", 0.1, ceiling),
        share("ALSO", 0.1, ceiling * highest - 0.01),
        share("WILD", 0.1, ceiling * highest + 0.01),
        share("OWN", 0.1, ceiling * 2),
    ]

    suited = portfolio._suited_to_profile(eligible, {"OWN"}, profile)

    assert [t["ticker"] for t in suited] == ["FITS", "ALSO", "OWN"]


def test_all_shares_are_used_when_too_few_suit_the_profile():
    eligible = [share("WILD1", 0.1, 0.9), share("WILD2", 0.1, 0.9), share("FITS", 0.1, 0.18)]

    assert portfolio._suited_to_profile(eligible, set(), "very-conservative") == eligible


def test_a_share_that_moves_differently_from_the_users_own_comes_first():
    a, b = made_up_returns(1, 0.15, 0.20), made_up_returns(2, 0.15, 0.20)
    returns = pd.DataFrame({
        "OWNA": a,
        "OWNB": b,
        "LIKEA": made_up_returns(3, 0.15, 0.20, common=a, part=0.9),
        "LIKEB": made_up_returns(4, 0.15, 0.20, common=b, part=0.9),
    }, index=months(180))
    eligible = [share(t, 0.15, 0.20) for t in returns]

    def first_new_share(own):
        return portfolio._order_by_fit(["LIKEA", "LIKEB"], eligible, returns, {own: 1.0})[0]

    assert first_new_share("OWNA") == "LIKEB"
    assert first_new_share("OWNB") == "LIKEA"


def test_the_order_stays_when_a_share_of_the_user_has_no_prices():
    returns = pd.DataFrame({"OWN": made_up_returns(1, 0.1, 0.2)}, index=months(180))

    assert portfolio._order_by_fit(["B", "A"], [], returns, {"OWN": 0.5, "GONE": 0.5}) == ["B", "A"]


# The basket

def history(**months_of_history):
    longest = max(months_of_history.values())
    return pd.DataFrame(
        {t: [np.nan] * (longest - n) + [0.01] * n for t, n in months_of_history.items()}, index=months(longest)
    )


def test_a_new_share_can_not_shorten_the_period_of_the_comparison():
    returns = history(OWN=200, LONG=150, SHORT=60)

    assert portfolio._market_basket(["OWN", "SHORT", "LONG"], {"OWN"}, returns, 3) == ["OWN", "LONG"]


def test_a_young_share_of_the_user_does_not_keep_every_new_share_out():
    returns = history(OWN=200, YOUNG=40, LONG=150, SHORTER=39)

    basket = portfolio._market_basket(["OWN", "YOUNG", "SHORTER", "LONG"], {"OWN", "YOUNG"}, returns, 4)

    assert basket == ["OWN", "YOUNG", "LONG"]


def test_there_is_room_for_new_shares_when_the_user_holds_many():
    own = [f"OWN{i}" for i in range(12)]
    new = [f"NEW{i}" for i in range(9)]
    returns = history(**{t: 150 for t in own + new})

    basket = portfolio._market_basket(own + new, set(own), returns, 10)

    assert basket == own + new[:portfolio.MIN_NEW_SHARES]


def test_months_without_a_price_are_a_gap_and_not_one_big_month(monkeypatch):
    stored = {"2020-01-31": 100.0, "2020-02-29": 110.0, "2020-05-31": 220.0, "2020-06-30": 231.0}
    packed = {"A": gzip.compress(json.dumps(stored).encode()), "B": json.dumps(stored).encode()}
    monkeypatch.setattr(portfolio._rds, "redis_client", SimpleNamespace(
        mget=lambda keys: [packed.get(k.rsplit(":", 1)[1]) for k in keys]))

    returns = portfolio._stored_monthly_returns(["A", "B", "MISSING"])

    assert list(returns.columns) == ["A", "B"]
    for ticker in returns:
        assert returns[ticker].dropna().tolist() == pytest.approx([0.10, 0.05])


# The weights

def optimizer(basket):
    """The real optimiser on shares that do not move together, given as {ticker: (return, risk)}."""
    mu = {t: r for t, (r, _) in basket.items()}
    sigma = {t: {u: (risk ** 2 if t == u else 0.0) for u in mu} for t, (_, risk) in basket.items()}
    return PortfolioMVOptimizer(lambda **_: {"mu": mu, "sigma": sigma})


BASKET = {"OWN": (0.05, 0.16), "NEW1": (0.25, 0.16), "NEW2": (0.25, 0.16), "NEW3": (0.25, 0.16)}


@pytest.mark.parametrize("profile", PROFILES[1:])
def test_part_of_the_market_portfolio_stays_in_the_users_own_shares(profile):
    free = optimizer(BASKET).optimize_portfolio(list(BASKET), risk_profile=profile)
    assert free["weights"]["OWN"] < 0.1

    result = portfolio._optimize_market_basket(optimizer(BASKET), list(BASKET), {"OWN"}, profile, "max_sharpe")

    assert result["weights"]["OWN"] == pytest.approx(portfolio.OWN_SHARES_MIN_PART, abs=1e-3)


@pytest.mark.parametrize("profile", ["very-conservative", "conservative"])
def test_the_own_shares_are_let_go_when_they_would_break_the_risk_limit(profile):
    basket = dict(BASKET, OWN=(0.05, 1.20))

    result = portfolio._optimize_market_basket(optimizer(basket), list(basket), {"OWN"}, profile, "max_sharpe")

    assert result["weights"]["OWN"] < 0.05
    assert result["risk"] <= get_max_risk_for_profile(profile) * portfolio.RISK_CEILING_MARGIN * 1.001


def test_very_conservative_gets_the_mix_with_the_lowest_risk():
    basket = {"CALM": (0.05, 0.10), "RISKY1": (0.40, 0.20), "RISKY2": (0.40, 0.20)}

    result = portfolio._optimize_market_basket(
        optimizer(basket), list(basket), set(), "very-conservative", "max_sharpe")

    lowest = optimizer(basket).optimize_portfolio(list(basket), optimization_type="min_variance")
    assert dict(result["weights"]) == pytest.approx(dict(lowest["weights"]), abs=1e-4)


@pytest.mark.parametrize("settings", [
    {"optimization_type": "max_sharpe"},
    {"optimization_type": "min_variance"},
    # Solved a second time, at the risk limit
    {"optimization_type": "max_sharpe", "max_risk": 0.115, "risk_profile": "moderate"},
    # A limit no mix can reach, so it ends at the lowest risk
    {"optimization_type": "max_sharpe", "max_risk": 0.01, "risk_profile": "moderate"},
])
def test_the_smallest_part_is_kept_by_every_way_of_solving(settings):
    basket = {"OWN": (0.05, 0.30), "NEW1": (0.25, 0.16), "NEW2": (0.12, 0.10)}

    result = optimizer(basket).optimize_portfolio(
        list(basket), constraints={"min_group_weight": {"tickers": ["OWN"], "weight": 0.3}}, **settings)

    assert result["weights"]["OWN"] >= 0.3 - 1e-3


# What the user is told

@pytest.mark.parametrize("weights, expected", [
    ({"OWN": 0.4, "NEW": 0.6}, "About 40% of this portfolio is in shares you already hold."),
    ({"OWN": 1.0}, "All of this portfolio is in shares you already hold. No other share was given a part."),
    ({"NEW": 1.0}, "None of this portfolio is in shares you already hold."),
])
def test_the_caution_says_how_much_is_in_the_users_own_shares(weights, expected):
    text = portfolio._market_portfolio_caution(weights, {"OWN"}, "moderate")

    assert text.startswith(expected)
    assert "not a forecast" in text
    assert "lowest risk" not in text
    assert "lowest risk" in portfolio._market_portfolio_caution(weights, {"OWN"}, "very-conservative")


# The whole route

@pytest.fixture
def market(market_data, monkeypatch):
    """Four shares a user may hold and sixty others, at every level of risk."""
    eligible = []

    def add(ticker, yearly, risk):
        market_data.add(ticker, made_up_returns(len(eligible), yearly, risk), start="2009-12-31")
        eligible.append(share(ticker, yearly, risk))

    for ticker in ("OWNA", "OWNB", "OWNC", "OWND"):
        add(ticker, 0.10, 0.20)
    for i in range(60):
        add(f"M{i:02d}", 0.08 + 0.004 * (i % 20), 0.12 + 0.01 * i)
    monkeypatch.setattr(portfolio, "_get_eligible_tickers_internal", lambda **_: {"eligible_tickers": eligible})


def market_answer(api, own, profile):
    answer = api.post(f"{API}/optimization/triple", json={
        "user_tickers": own, "user_weights": {t: 1 / len(own) for t in own}, "risk_profile": profile,
        "attempt_market_exploration": True, "include_efficient_frontier": False,
        "include_random_portfolios": False})
    assert answer.status_code == 200, answer.text
    return answer.json()


def weights_of(answer):
    return answer["market_optimized_portfolio"]["optimized_portfolio"]["weights"]


def alike(a, b):
    return sum(min(a.get(t, 0), b.get(t, 0)) for t in set(a) | set(b))


def test_two_users_with_different_shares_get_different_market_portfolios(market, portfolio_api):
    first = weights_of(market_answer(portfolio_api, ["OWNA", "OWNB"], "moderate"))
    second = weights_of(market_answer(portfolio_api, ["OWNC", "OWND"], "moderate"))

    assert alike(first, second) < 0.75
    assert first["OWNA"] + first["OWNB"] >= portfolio.OWN_SHARES_MIN_PART - 0.01


def test_every_risk_profile_gets_its_own_market_portfolio(market, portfolio_api):
    answers = [weights_of(market_answer(portfolio_api, ["OWNA", "OWNB"], p)) for p in PROFILES]

    pairs = [(a, b) for i, a in enumerate(answers) for b in answers[i + 1:]]
    assert max(alike(a, b) for a, b in pairs) < 0.9


@pytest.mark.parametrize("profile", PROFILES)
def test_the_market_portfolio_stays_under_the_limit_and_carries_the_caution(profile, market, portfolio_api):
    answer = market_answer(portfolio_api, ["OWNA", "OWNB"], profile)

    metrics = answer["market_optimized_portfolio"]["optimized_portfolio"]["metrics"]
    assert metrics["risk"] <= get_max_risk_for_profile(profile)
    assert "in shares you already hold" in json.dumps(answer)


def test_the_same_question_gets_the_same_answer(market, portfolio_api):
    first, second = (weights_of(market_answer(portfolio_api, ["OWNA", "OWNB"], "moderate")) for _ in range(2))

    assert first == second
