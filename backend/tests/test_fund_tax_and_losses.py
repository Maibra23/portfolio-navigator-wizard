"""Step 5: tax on funds held outside ISK and KF, and losses in a share account (AF).

Skatteverket: the standard income is 0.4 percent of the value on 1 January, taxed
at 30 percent. There is no lower limit. Every fund holding pays 0.12 percent.
"""
import pytest

from utils.swedish_tax_calculator import SwedishTaxCalculator

API = "/api/v1/portfolio/tax/calculate"


def af_tax(gains=0.0, dividends=0.0, funds=0.0):
    return SwedishTaxCalculator().calculate_tax("AF", 2026, realized_gains=gains, dividends=dividends,
                                                fund_holdings=funds)


@pytest.mark.parametrize("value, tax", [(100_000, 120.0), (50_000, 60.0), (1_000, 1.2), (0, 0.0)])
def test_fund_tax_has_no_lower_limit(value, tax):
    assert af_tax(funds=value)["fund_schablon_tax"] == pytest.approx(tax)


def test_the_steps_of_the_fund_tax_are_shown():
    result = af_tax(funds=100_000)

    assert result["fund_standard_income"] == pytest.approx(400.0)
    assert result["fund_standard_income_rate"] == pytest.approx(0.4)
    assert "fund_threshold" not in result


def test_a_loss_gives_no_tax_on_gains_and_is_shown_as_a_loss():
    result = af_tax(gains=-11_360, dividends=1_000, funds=100_000)

    assert result["realized_gains"] == -11_360
    assert result["capital_gains_tax"] == 0
    assert result["total_tax"] == pytest.approx(300 + 120)


@pytest.mark.parametrize("field", ["dividends", "funds"])
def test_other_amounts_can_not_be_negative(field):
    with pytest.raises(ValueError):
        af_tax(**{field: -1})


def test_a_number_that_is_not_a_number_is_an_error():
    with pytest.raises(ValueError):
        af_tax(gains=float("nan"))


def af_answer(api, **over):
    body = {"accountType": "AF", "taxYear": 2026, "realizedGains": -11_360, "expectedReturn": -0.1136}
    answer = api.post(API, json={**body, **over})
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_tax_does_not_make_a_loss_smaller(portfolio_api):
    answer = af_answer(portfolio_api)

    assert answer["annualTax"] == 0
    assert answer["afterTaxReturn"] == pytest.approx(-0.1136)


def test_a_gain_is_reduced_by_30_percent(portfolio_api):
    assert af_answer(portfolio_api, realizedGains=10_000, expectedReturn=0.10)["afterTaxReturn"] == pytest.approx(0.07)


def test_the_fund_tax_is_part_of_the_return_after_tax(portfolio_api):
    answer = af_answer(portfolio_api, realizedGains=10_000, expectedReturn=0.10,
                       fundHoldings=100_000, portfolioValue=100_000)

    assert answer["annualTax"] == pytest.approx(3_120)
    assert answer["afterTaxReturn"] == pytest.approx(0.0688)


def test_the_answer_says_that_fund_tax_was_left_out(portfolio_api):
    assert "0.4 percent" in af_answer(portfolio_api)["details"]["fund_tax_note"]
    assert af_answer(portfolio_api, fundHoldings=100_000)["details"]["fund_tax_note"] is None


def test_the_share_of_the_capital_paid_in_tax_is_real_or_missing(portfolio_api):
    body = {"accountType": "AF", "taxYear": 2026, "realizedGains": 10_000}

    assert portfolio_api.post(f"{API}", json=body).json()["effectiveTaxRate"] is None
    with_value = portfolio_api.post(f"{API}", json={**body, "portfolioValue": 100_000}).json()
    assert with_value["effectiveTaxRate"] == pytest.approx(3.0)
