"""
Names of the Redis keys that hold generated portfolios.

FORMULA_VERSION is part of every name. Raise it when the way the figures are
calculated changes, so portfolios stored with the old formula are never shown.
The old keys are left alone and expire by themselves.

Version 2: real returns, also when negative, with compound yearly return added.
"""

FORMULA_VERSION = "v2"


def portfolio_bucket(risk_profile: str) -> str:
    return f"portfolio_bucket:{FORMULA_VERSION}:{risk_profile}"


PORTFOLIO_BUCKETS = f"portfolio_bucket:{FORMULA_VERSION}:*"


def top_pick(risk_profile: str) -> str:
    return f"portfolio:top_pick:{FORMULA_VERSION}:{risk_profile}"


def strategy_pure(strategy: str) -> str:
    return f"strategy_portfolios:{FORMULA_VERSION}:pure:{strategy}"


def strategy_personalized(strategy: str, risk_profile: str) -> str:
    return f"strategy_portfolios:{FORMULA_VERSION}:personalized:{strategy}:{risk_profile}"


STRATEGY_PORTFOLIOS = f"strategy_portfolios:{FORMULA_VERSION}:*"
