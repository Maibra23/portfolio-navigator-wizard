"""No figure in the calculation code may come from a random draw."""
import ast
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]

# Draws that are allowed, and why
ALLOWED = {
    # Simulated outcomes, shown as a simulation with its assumptions
    ("utils/port_analytics.py", "run_monte_carlo_simulation"),
    ("utils/monte_carlo_projection.py", "_draw"),
    ("utils/monte_carlo_projection.py", "mirrored_normals"),
    # Random weights, but the return and risk shown for them are calculated from real prices
    ("utils/portfolio_mvo_optimizer.py", "generate_random_portfolios"),
    # Targets that steer the search for portfolios. The figures shown are calculated afterwards.
    ("utils/enhanced_portfolio_config.py", "get_adaptive_return_target"),
    ("utils/enhanced_portfolio_config.py", "get_stock_count"),
    ("utils/enhanced_portfolio_generator.py", "get_return_target"),
    ("utils/enhanced_portfolio_generator.py", "get_stock_count"),
    ("utils/portfolio_stock_selector.py", "get_variable_stock_count"),
}
# Waiting times between requests and cache lifetimes are not figures
NOT_CALCULATIONS = {"enhanced_data_fetcher.py", "redis_config.py", "redis_first_data_service.py",
                    "redis_portfolio_manager.py"}
DRAWS = {"uniform", "normal", "gauss", "randint", "random", "dirichlet", "standard_normal", "default_rng", "rand",
         "randn", "lognormal"}


def random_draws(path):
    found = set()
    for function in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for node in ast.walk(function):
            if not isinstance(node, ast.Call):
                continue
            name = ast.unparse(node.func)
            # The app's own helper counts as a draw too, so every function that uses it must be listed
            if name.endswith("mirrored_normals") or (
                    isinstance(node.func, ast.Attribute) and node.func.attr in DRAWS and "random" in name):
                found.add((path.relative_to(BACKEND).as_posix(), function.name))
    return found


def test_calculation_code_draws_no_figures_at_random():
    files = [f for folder in ("utils", "routers") for f in (BACKEND / folder).rglob("*.py")
             if f.name not in NOT_CALCULATIONS]
    assert files
    assert set().union(*(random_draws(f) for f in files)) <= ALLOWED


@pytest.mark.parametrize("path", ["/api/v1/portfolio/optimize/analysis"])
def test_address_with_random_answers_is_gone(portfolio_api, path):
    answer = portfolio_api.post(path, params={"risk_profile": "moderate"}, json=[])
    assert answer.status_code in (404, 405)
