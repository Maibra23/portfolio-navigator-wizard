"""Step 6: one dated source of tax rates, checked at Skatteverket."""
import datetime as dt
import json
import os

import pytest

from utils.swedish_tax_calculator import SwedishTaxCalculator

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BACKEND_FILE = os.path.join(ROOT, "backend", "config", "swedish_tax_rates.json")
FRONTEND_FILE = os.path.join(ROOT, "frontend", "src", "data", "swedishTaxRates.json")
API = "/api/v1/portfolio"


# The source itself

def test_every_year_has_a_source_at_skatteverket_and_a_check_date():
    rates = json.load(open(BACKEND_FILE))

    dt.date.fromisoformat(rates["checked_on"])
    assert set(rates["isk_kf"]) == {"2025", "2026", "2027"}
    for year in rates["isk_kf"].values():
        assert year["source"].startswith("https://www.skatteverket.se/")
        # Government borrowing rate on 30 November the year before, plus one point, at least 1.25 percent
        assert year["standard_rate"] == pytest.approx(max(year["government_borrowing_rate"] + 0.01, 0.0125))


def test_the_app_and_the_server_use_the_same_rates():
    assert json.load(open(FRONTEND_FILE)) == json.load(open(BACKEND_FILE))


# Examples that agree with Skatteverket

@pytest.mark.parametrize("year, capital, tax", [
    (2025, 350_000, 1_776.00),  # 200 000 x 2.96 % x 30 %
    (2026, 350_000, 532.50),    # Skatteverket's own example: 50 000 x 3.55 % x 30 %
    (2027, 350_000, 582.00),    # 50 000 x 3.88 % x 30 %
    (2027, 300_000, 0.0),
])
@pytest.mark.parametrize("account", ["ISK", "KF"])
def test_isk_and_kf_tax(account, year, capital, tax):
    result = SwedishTaxCalculator().calculate_tax(account, year, capital_underlag=capital)

    assert result["annual_tax"] == pytest.approx(tax)
    assert result["source"].startswith("https://www.skatteverket.se/")


@pytest.mark.parametrize("account, amounts", [
    ("ISK", {"capital_underlag": 350_000}), ("KF", {"capital_underlag": 350_000}), ("AF", {"realized_gains": 1_000})])
@pytest.mark.parametrize("year", [2024, 2028])
def test_a_year_without_confirmed_rates_gives_a_clear_message(account, amounts, year):
    with pytest.raises(ValueError, match=rf"{year}.*2025, 2026, 2027"):
        SwedishTaxCalculator().calculate_tax(account, year, **amounts)


def test_the_address_passes_on_the_message(portfolio_api):
    answer = portfolio_api.post(f"{API}/tax/calculate",
                                json={"accountType": "ISK", "taxYear": 2028, "portfolioValue": 350_000})

    assert answer.status_code == 400
    assert "Skatteverket" in answer.json()["detail"] and "2028" in answer.json()["detail"]


# The projection uses the rates of each year

def project(api, **over):
    body = {"weights": {"VOLV-B.ST": 1.0}, "capital": 1_000_000, "accountType": "ISK", "taxYear": 2026,
            "courtageClass": "start", "expectedReturn": 0.0, "risk": 0.0001}
    return api.post(f"{API}/projection/five-year", json={**body, **over})


def expected_without_growth():
    values = [1_000_000.0]
    # 2025, 2026, 2027 and then the latest confirmed rates
    for free, rate in [(150_000, 0.00888), (300_000, 0.01065), (300_000, 0.01164), (300_000, 0.01164), (300_000, 0.01164)]:
        values.append(values[-1] - (values[-1] - free) * rate)
    return values


def test_the_three_path_projection_uses_the_rate_of_each_year():
    from utils.five_year_projection import run_five_year_projection

    answer = run_five_year_projection(1_000_000, {}, 0.0, 0.0, "ISK", 2025, "start", mode="deterministic")

    assert answer["base"] == pytest.approx(expected_without_growth(), abs=0.1)


def test_the_simulation_uses_the_rate_of_each_year():
    from utils.monte_carlo_projection import monte_carlo_projector

    path = monte_carlo_projector._apply_annual_drag(
        path=[1_000_000.0] * 61, account_type="ISK", tax_year=2025, courtage_class="start", weights={},
        rebalancing_frequency="quarterly", annual_expected_return=0.0)

    assert path[::12] == pytest.approx(expected_without_growth(), abs=0.1)


def test_the_projection_says_which_years_are_an_assumption(portfolio_api):
    answer = project(portfolio_api).json()

    assert answer["tax_assumption"] == (
        "Skatteverket has confirmed the tax rates to and including 2027. "
        "For 2028 to 2030 the projection assumes the same rates as in 2027."
    )


def test_the_projection_can_start_in_2027(portfolio_api):
    assert project(portfolio_api, taxYear=2027).status_code == 200


def test_the_projection_refuses_to_start_in_an_unknown_year(portfolio_api):
    answer = project(portfolio_api, taxYear=2028)

    assert answer.status_code == 400
    assert "2028" in answer.json()["detail"]


def test_the_report_uses_the_dated_rates_and_names_the_assumption():
    from utils.report_model import build_report_model

    model = build_report_model({
        "portfolio": [{"ticker": "VOLV-B.ST", "allocation": 1.0}], "portfolioValue": 350_000, "accountType": "ISK",
        "taxYear": 2027, "courtageClass": "start", "metrics": {"expectedReturn": 0.05, "risk": 0.1}})

    assert model["tax"]["schablonranta"] == pytest.approx(0.0388)
    assert model["tax"]["year1_tax"] == pytest.approx((350_000 * 1.05 - 300_000) * 0.01164, abs=0.02)
    text = dict(model["methodology"])["Swedish tax"]
    assert "2028 to 2031" in text and "2026-12-25" in text


@pytest.mark.parametrize("kind", ["pdf", "csv"])
def test_a_report_for_an_unknown_year_gives_a_clear_message(portfolio_api, kind):
    answer = portfolio_api.post(f"{API}/export/{kind}", json={
        "portfolio": [{"ticker": "VOLV-B.ST", "allocation": 1.0}], "portfolioName": "Test", "portfolioValue": 350_000,
        "accountType": "ISK", "taxYear": 2028})

    assert answer.status_code == 400
    assert "2028" in answer.json()["detail"]
