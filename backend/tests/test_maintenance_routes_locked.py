"""Only someone with the admin key may delete stored data or start a price download."""
import re
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from routers import portfolio, portfolio_shared, strategy_buckets

MAINTENANCE = re.compile(r"clear|refresh|warm|verify-tickers|pre-generate|regenerate")
HARMLESS = {"/portfolio/regenerate/estimate"}  # only tells how long it usually takes, starts nothing
FRONTEND = Path(__file__).resolve().parents[2] / "frontend"

app = FastAPI()
app.include_router(portfolio.router, prefix="/portfolio")
app.include_router(strategy_buckets.router, prefix="/strategy-buckets")
ROUTES = [r for r in app.routes if isinstance(r, APIRoute) and MAINTENANCE.search(r.path) and r.path not in HARMLESS]


def test_the_known_maintenance_routes_are_covered():
    paths = {r.path for r in ROUTES}
    assert {"/strategy-buckets/clear", "/portfolio/portfolios/verify-tickers", "/portfolio/clear-cache"} <= paths


@pytest.mark.parametrize("route", ROUTES, ids=lambda r: f"{sorted(r.methods)[0]} {r.path}")
def test_maintenance_needs_the_admin_key(route):
    assert portfolio_shared.require_admin_key in [d.call for d in route.dependant.dependencies]


@pytest.mark.parametrize("path", ["/strategy-buckets/clear", "/portfolio/portfolios/verify-tickers"])
@pytest.mark.parametrize("configured, sent, status", [("", None, 503), ("right", None, 401), ("right", "wrong", 401)])
def test_a_visitor_is_turned_away(monkeypatch, path, configured, sent, status):
    monkeypatch.setattr(portfolio_shared, "_ADMIN_API_KEY", configured)
    headers = {"X-Admin-Key": sent} if sent else {}
    assert TestClient(app).post(path, headers=headers).status_code == status


def test_the_page_never_carries_the_admin_key():
    """Everything in a VITE_ variable is built into the JavaScript every visitor downloads."""
    sources = [p for p in (FRONTEND / "src").rglob("*.ts*")] + [FRONTEND / ".env.example"]
    assert len(sources) > 50
    for path in sources:
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"VITE_\w*(ADMIN|SECRET|PASSWORD)|X-Admin-Key", text), path
