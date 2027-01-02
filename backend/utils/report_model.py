"""
Report model: the single source of every number, label and sentence used by the PDF report and the
CSV package. Both renderers read this model, so the two exports (and the app, which passes its own
projection) always agree.

Conventions (match the app): money "50 000 SEK" (space thousands separator, whole kronor),
percentages with a decimal point ("26.7%"), dates ISO 8601 (YYYY-MM-DD, the Swedish standard),
times Europe/Stockholm.
"""

import math
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

try:
    from zoneinfo import ZoneInfo
    _TZ = ZoneInfo("Europe/Stockholm")
except Exception:  # pragma: no cover - tzdata missing
    _TZ = None

from .five_year_projection import YEARS, run_five_year_projection
from .return_metrics import HISTORY_WARNING, unusual_figures
from .swedish_tax_calculator import SwedishTaxCalculator
from .swedish_tax_rates import CHECKED_ON, assumption_text, rate_year, rates_for_year
from .transaction_cost_calculator import AvanzaCourtageCalculator

RISK_FREE_RATE = 0.038  # same rate the optimizer uses for Sharpe ratios
MISSING = "missing"  # shown in place of a figure that is not known
NBSP = " "

PORTFOLIO_LABELS = {
    "current": "Current",
    "weights": "Weights-optimized",
    "market": "Market-optimized",
}
PORTFOLIO_EXPLAIN = {
    "current": "the portfolio you brought to the last step",
    "weights": "the same holdings re-weighted by the optimizer",
    "market": "holdings selected by the optimizer from the wider market",
}
RISK_PROFILE_LABELS = {
    "very-conservative": "Very Conservative",
    "conservative": "Conservative",
    "moderate": "Moderate",
    "aggressive": "Aggressive",
    "very-aggressive": "Very Aggressive",
}
RISK_PROFILE_TEXT = {
    "very-conservative": "Capital preservation first; accepts only small fluctuations.",
    "conservative": "Stability first, with some room for growth.",
    "moderate": "Balances growth and stability; accepts ups and downs over the long term.",
    "aggressive": "Growth first; accepts large fluctuations.",
    "very-aggressive": "Maximum growth; accepts very large fluctuations and deep drawdowns.",
}
STRESS_LABELS = {
    "covid19": ("2020 COVID-19 crash", "covid19"),
    "2008_crisis": ("2008 financial crisis", "2008_crisis"),
}
COURTAGE_RULE_TEXT = {
    "start": "Start: no courtage while your trading stays within 50\u00a0000 SEK or 500 trades",
    "mini": "Mini: 1 SEK per order up to 400 SEK, then 0.25% of the order value",
    "small": "Small: 39 SEK per order up to 26\u00a0000 SEK, then 0.15% of the order value",
    "medium": "Medium: 69 SEK per order up to 100\u00a0000 SEK, then 0.069% of the order value",
    "fastPris": "Fast Pris: 99 SEK per order",
}
# Ticker suffix -> trading currency (no suffix = US listing)
SUFFIX_CURRENCY = {
    "ST": "SEK", "CO": "DKK", "HE": "EUR", "OL": "NOK", "DE": "EUR", "F": "EUR", "PA": "EUR",
    "AS": "EUR", "BR": "EUR", "MC": "EUR", "MI": "EUR", "LS": "EUR", "VI": "EUR", "IR": "EUR",
    "L": "GBP", "SW": "CHF", "TO": "CAD", "AX": "AUD", "HK": "HKD", "T": "JPY",
}


# ── formatting ────────────────────────────────────────────────────────────────

def _num(v: Any) -> Optional[float]:
    try:
        f = float(v)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def group(n: float, decimals: int = 0) -> str:
    """12345.6 -> '12 346' (space thousands separator; non-breaking so it never wraps)."""
    s = f"{abs(n):,.{decimals}f}".replace(",", NBSP)
    return ("−" if n < 0 and round(abs(n), decimals) != 0 else "") + s


def fmt_sek(v: Any, decimals: int = 0) -> str:
    n = _num(v)
    return MISSING if n is None else f"{group(n, decimals)}{NBSP}SEK"


def fmt_pct(fraction: Any, decimals: int = 1, signed: bool = False) -> str:
    """Fraction in, percent out: 0.2666 -> '26.7%'. Minus sign is a true minus."""
    n = _num(fraction)
    if n is None:
        return MISSING
    p = n * 100
    sign = ""
    if p < 0 and round(abs(p), decimals) != 0:
        sign = "−"
    elif signed and p > 0:
        sign = "+"
    return f"{sign}{abs(p):.{decimals}f}%"


def fmt_num(v: Any, decimals: int = 2) -> str:
    n = _num(v)
    if n is None:
        return MISSING
    return ("−" if n < 0 else "") + f"{abs(n):.{decimals}f}"


def now_local() -> datetime:
    return datetime.now(_TZ) if _TZ else datetime.now().astimezone()


# ── helpers ───────────────────────────────────────────────────────────────────

def currency_for(ticker: str) -> str:
    t = (ticker or "").upper()
    if "." in t:
        return SUFFIX_CURRENCY.get(t.rsplit(".", 1)[1], "foreign")
    return "USD"


def _frac(v: Any) -> float:
    """Accept 0-1 or 0-100 allocations."""
    n = _num(v) or 0.0
    return n / 100.0 if n > 1.0 else n


def _first(*vals):
    for v in vals:
        if v is not None:
            return v
    return None


def _opt_portfolio(opt: Dict[str, Any], key: str) -> Dict[str, Any]:
    if not opt:
        return {}
    if key == "current":
        return opt.get("current_portfolio") or {}
    node = opt.get(f"{key}_optimized_portfolio") or {}
    return node.get("optimized_portfolio") or {}


def resilience_label(score: Optional[float]) -> str:
    if score is None:
        return MISSING
    if score >= 80:
        return "Strong"
    if score >= 60:
        return "Good"
    if score >= 40:
        return "Fair"
    return "Vulnerable"


def sharpe_label(s: Optional[float]) -> str:
    if s is None:
        return MISSING
    if s >= 1.5:
        return "Very high"
    if s >= 1.0:
        return "High"
    if s >= 0.5:
        return "Moderate"
    return "Low"


def volatility_label(v: Optional[float]) -> str:
    if v is None:
        return MISSING
    if v < 0.10:
        return "Low"
    if v < 0.18:
        return "Moderate"
    if v < 0.25:
        return "High"
    return "Very high"


# ── text shared by both exports ───────────────────────────────────────────────

DISCLAIMER = (
    "This report is produced by Portfolio Navigator Wizard for educational purposes only. It is not "
    "investment advice, tax advice or a recommendation to buy or sell any security. Figures are "
    "estimates based on historical data and the assumptions described in the Methodology section. "
    "Historical returns are not a reliable indicator of future results; the value of investments can "
    "go down as well as up, and you may get back less than you invested. Foreign-currency holdings "
    "are also exposed to exchange-rate changes. Tax rules can change. Consider consulting a licensed "
    "financial adviser before making investment decisions."
)

GLOSSARY: List[Tuple[str, str]] = [
    ("Compound yearly return", "The yearly growth that takes the first value to the last one: what the money really did. The main return figure in this report."),
    ("Average yearly return", "The average month repeated twelve times. It is always higher than the compound return when prices swing, and can be positive although money was lost. Used in the optimization, the Sharpe ratio and the simulations."),
    ("Volatility (risk)", "Annualized standard deviation of monthly returns: how much the value typically swings in a year."),
    ("Sharpe ratio", "Return above the risk-free rate per unit of volatility: (average yearly return − 3.8%) / volatility."),
    ("Percentile", "The value below which that share of simulated outcomes falls. The 25th percentile means 1 in 4 simulated outcomes ended lower."),
    ("Median (50th percentile)", "Half of the simulated outcomes ended above it and half below. Not a guaranteed or 'most likely' value."),
    ("Max drawdown", "The largest fall from a peak to a later low within a period."),
    ("Efficient frontier", "The set of portfolios with the highest average yearly return for each level of volatility, given the inputs."),
    ("ISK / KF", "Investeringssparkonto and kapitalförsäkring: no tax on gains; instead a yearly standard tax (schablonskatt) on the capital above the tax-free level."),
    ("AF", "Aktie- och fondkonto: 30% tax on realized gains and on dividends; unrealized gains are not taxed."),
    ("Schablonränta", "The standard yield used to compute ISK/KF tax: government borrowing rate + 1 percentage point ({schablonranta} for {tax_year})."),
    ("Courtage", "The broker's commission per order, set by your courtage class."),
    ("Currency-exchange fee", "Fee charged when SEK is exchanged to buy or sell a security in another currency (0.25% per trade at Avanza)."),
    ("Resilience score", "0–100 summary of how the portfolio held up in the historical stress tests (drawdown and recovery)."),
    ("Diversification score", "0–100 measure of how evenly risk is spread across holdings, from their correlations."),
]


# ── model ─────────────────────────────────────────────────────────────────────

def build_report_model(data: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize request data into the report model. Raises ValueError when a setting is unknown or a part fails."""
    gen = now_local()
    capital = _num(data.get("portfolioValue"))
    if capital is None or capital <= 0:
        raise ValueError("The amount invested must be above zero")
    account = (data.get("accountType") or "ISK").upper()
    tax_year = int(data.get("taxYear") or gen.year)
    courtage_class = (data.get("courtageClass") or (data.get("costData") or {}).get("courtageClass") or "start")
    courtage_class = "fastPris" if str(courtage_class).lower() == "fastpris" else str(courtage_class).lower()
    opt = data.get("optimizationResults") or {}
    selected = (data.get("selectedPortfolio") or "current").lower()
    if selected not in PORTFOLIO_LABELS:
        selected = "current"

    # Holdings of the portfolio the report is about (router passes them enriched)
    holdings_in = data.get("portfolio") or []
    holdings = []
    for p in holdings_in:
        w = _frac(_first(p.get("allocation"), p.get("weight")))
        if w <= 0:
            continue
        ticker = (p.get("ticker") or p.get("symbol") or "").strip()
        holdings.append({
            "ticker": ticker,
            "name": (p.get("name") or p.get("company_name") or "").strip() or ticker,
            "sector": (p.get("sector") or "").strip() or "Unknown",
            "currency": currency_for(ticker),
            "weight": w,
            "value": capital * w,
            "last_price_date": p.get("last_updated"),
            "data_points": p.get("data_points"),
        })
    holdings.sort(key=lambda h: -h["weight"])
    wsum = sum(h["weight"] for h in holdings) or 1.0
    for h in holdings:
        h["weight"] = h["weight"] / wsum
        h["value"] = capital * h["weight"]

    # Metrics of the selected portfolio (prefer optimizer numbers so Sharpe uses the same risk-free rate)
    sel = _opt_portfolio(opt, selected)
    sel_m = sel.get("metrics") or {}
    m = data.get("metrics") or {}
    if sel_m.get("expected_return") is None:
        sel_m = {"expected_return": m.get("expectedReturn"), "compound_return": m.get("compoundReturn"),
                 "risk": m.get("risk"), "sharpe_ratio": m.get("sharpeRatio")}
    average_return = _num(sel_m.get("expected_return"))
    compound_return = _num(sel_m.get("compound_return"))
    vol = _num(sel_m.get("risk"))
    sharpe = _num(sel_m.get("sharpe_ratio"))
    if sharpe is None and average_return is not None and vol:
        sharpe = (average_return - RISK_FREE_RATE) / vol
    div_score = _num(m.get("diversificationScore"))

    # Concentration and currency exposure
    sectors: Dict[str, float] = {}
    for h in holdings:
        sectors[h["sector"]] = sectors.get(h["sector"], 0.0) + h["weight"]
    sector_list = sorted(sectors.items(), key=lambda kv: -kv[1])
    unknown_sector = sectors.get("Unknown", 0.0)
    top_sector = next((s for s in sector_list if s[0] != "Unknown"), (MISSING, 0.0))
    top_holding = holdings[0] if holdings else None
    foreign_share = sum(h["weight"] for h in holdings if h["currency"] != "SEK")
    currencies: Dict[str, float] = {}
    for h in holdings:
        currencies[h["currency"]] = currencies.get(h["currency"], 0.0) + h["weight"]

    concentration_notes = []
    if top_sector[1] > 0.40:
        concentration_notes.append(f"{fmt_pct(top_sector[1], 0)} in one sector ({top_sector[0]}) is a sector concentration.")
    if unknown_sector > 0:
        concentration_notes.append(f"The sector is missing for {fmt_pct(unknown_sector, 0)} of the portfolio.")
    if top_holding and top_holding["weight"] > 0.25:
        concentration_notes.append(f"{top_holding['ticker']} is {fmt_pct(top_holding['weight'], 0)} of the portfolio, a large single-stock position.")
    if len(holdings) and len(holdings) < 5:
        concentration_notes.append(f"{len(holdings)} holdings: company-specific events can move the whole portfolio.")
    if div_score is None:
        div_rating = MISSING
    elif concentration_notes:
        div_rating = "Concentrated"
    elif div_score >= 80:
        div_rating = "Well spread"
    elif div_score >= 60:
        div_rating = "Moderately spread"
    else:
        div_rating = "Concentrated"

    # Data window / as-of date from the price cache
    last_dates = sorted([h["last_price_date"] for h in holdings if h.get("last_price_date")])
    data_asof = last_dates[-1] if last_dates else None
    months = [int(h["data_points"]) for h in holdings if _num(h.get("data_points"))]
    data_window_years = round(min(months) / 12, 1) if months else None
    data_window_max = round(max(months) / 12, 1) if months else None

    tax = _build_tax(capital, account, tax_year, compound_return)
    costs = _build_costs(capital, holdings, courtage_class)
    projection = _build_projection(data, capital, holdings, average_return, vol, account, tax_year, courtage_class)
    stress = _build_stress(data.get("stressTestResults"))
    monte_carlo = _build_monte_carlo(opt)
    quality = _build_quality(opt)
    optimization = _build_optimization(opt, selected)

    risk_key = (data.get("riskProfile") or "").lower().replace("_", "-")
    risk_profile = {
        "key": risk_key or None,
        "label": RISK_PROFILE_LABELS.get(risk_key, risk_key.title() if risk_key else MISSING),
        "text": RISK_PROFILE_TEXT.get(risk_key, ""),
    }

    key_risks = []
    unusual = unusual_figures({"expected_return": average_return, "compound_return": compound_return, "sharpe_ratio": sharpe})
    if unusual:
        key_risks.append(f"{'. '.join(unusual)}. {HISTORY_WARNING}")
    if average_return is not None and average_return > 0.12:
        key_risks.append(
            f"The average yearly return of {fmt_pct(average_return)} comes from past prices. "
            "Broad equity markets have returned roughly 6–8% per year over the long run; "
            "treat projections built on a higher figure as optimistic."
        )
    key_risks.extend(concentration_notes)
    key_risks.append("The returns are measured in US dollars. A result in kronor also depends on how the krona moves against the dollar.")
    if foreign_share > 0:
        key_risks.append(
            f"{fmt_pct(foreign_share, 0)} of the portfolio is in foreign currencies "
            f"({', '.join(sorted(c for c in currencies if c != 'SEK'))}); exchange-rate moves change the SEK value "
            "and each trade carries a currency-exchange fee."
        )
    if projection:
        key_risks.append(
            f"In the 5-year simulation, {fmt_num(projection['prob_loss'], 1)}% of outcomes ended below the amount invested."
        )

    model = {
        "meta": {
            "portfolio_name": (data.get("portfolioName") or "Investment Portfolio").strip() or "Investment Portfolio",
            "generated": gen,
            "date": gen.strftime("%Y-%m-%d"),
            "timestamp": gen.strftime("%Y-%m-%d %H:%M %Z").strip(),
            "data_asof": data_asof,
            "data_window_years": data_window_years,
            "data_window_max": data_window_max,
        },
        "selection": {"key": selected, "label": PORTFOLIO_LABELS[selected], "explain": PORTFOLIO_EXPLAIN[selected]},
        "risk_profile": risk_profile,
        "capital": capital,
        "account": account,
        "tax_year": tax_year,
        "courtage_class": courtage_class,
        "holdings": holdings,
        "sectors": sector_list,
        "currencies": sorted(currencies.items(), key=lambda kv: -kv[1]),
        "foreign_share": foreign_share,
        "metrics": {
            "compound_return": compound_return, "average_return": average_return, "volatility": vol, "sharpe": sharpe, "risk_free_rate": RISK_FREE_RATE,
            "diversification_score": div_score, "diversification_rating": div_rating,
            "sharpe_label": sharpe_label(sharpe), "volatility_label": volatility_label(vol),
        },
        "concentration_notes": concentration_notes,
        "key_risks": key_risks,
        "tax": tax,
        "costs": costs,
        "projection": projection,
        "projection_missing": None if projection else (
            "The projection is missing, because the average yearly return or the risk of this portfolio is not known."),
        "stress": stress,
        "monte_carlo": monte_carlo,
        "quality": quality,
        "optimization": optimization,
        "disclaimer": DISCLAIMER,
        "glossary": [
            (term, text.replace("{schablonranta}", fmt_pct(tax["schablonranta"], 2)).replace("{tax_year}", str(tax_year)))
            for term, text in GLOSSARY
        ],
    }
    model["methodology"] = _methodology(model)
    model["__report_model__"] = True  # renderers accept a built model or raw request data
    return model


def _build_tax(capital: float, account: str, tax_year: int, compound_return: Optional[float]) -> Dict[str, Any]:
    calc = SwedishTaxCalculator()
    rates = rates_for_year(tax_year)
    free_level = rates["tax_free_level"]
    schablon = rates["standard_rate"]

    # Five years at the compound return without deposits or withdrawals: ISK and KF pay the standard tax
    # every year, AF pays 30% of the gain when sold after five years (dividends are not modelled).
    rows = []
    for kind in ("ISK", "KF", "AF") if compound_return is not None else ():
        value = capital
        total = 0.0
        year1 = 0.0
        for y in range(1, YEARS + 1):
            value *= (1 + compound_return)
            if kind != "AF":
                t = calc.calculate_tax(account_type=kind, tax_year=rate_year(tax_year + y - 1), capital_underlag=value)["annual_tax"]
                value -= t
                total += t
                if y == 1:
                    year1 = t
        if kind == "AF":
            total = max(0.0, value - capital) * calc.AF_CAPITAL_GAINS_TAX_RATE
            value -= total
        rows.append({
            "account": kind,
            "year1_tax": year1,
            "tax_5y": total,
            "after_tax_5y": value,
            "when": "Every year, on capital above the tax-free level" if kind != "AF" else "When sold (30% of the gain), plus 30% on dividends",
        })
    lowest = min((r["tax_5y"] for r in rows), default=None)
    return {
        "account": account,
        "tax_year": tax_year,
        "free_level": free_level,
        "schablonranta": schablon,
        "effective_rate": schablon * calc.ISK_TAX_RATE,
        "source": rates["source"],
        "checked_on": CHECKED_ON,
        "assumption": assumption_text(tax_year),
        "taxable_capital": max(0.0, capital - free_level) if account in ("ISK", "KF") else None,
        "below_free_level": account in ("ISK", "KF") and capital <= free_level,
        "comparison": rows,
        "lowest_5y": ", ".join(r["account"] for r in rows if r["tax_5y"] - lowest < 0.5) if rows else None,
    }


def _build_costs(capital: float, holdings: List[Dict[str, Any]], courtage_class: str) -> Dict[str, Any]:
    calc = AvanzaCourtageCalculator()
    positions = [{"ticker": h["ticker"], "value": h["value"]} for h in holdings]
    if not positions:
        raise ValueError("The portfolio has no holdings")
    setup = calc.estimate_setup_cost(positions, courtage_class)
    rebal = calc.estimate_rebalancing_cost(positions, courtage_class, "quarterly")
    first_year = setup["total_setup_cost"] + rebal["annual_cost"]
    return {
        "courtage_class": courtage_class,
        "class_label": {"start": "Start", "mini": "Mini", "small": "Small", "medium": "Medium", "fastPris": "Fast Pris"}.get(courtage_class, courtage_class.title()),
        "class_rule": COURTAGE_RULE_TEXT.get(courtage_class, ""),
        "setup_courtage": setup["total_courtage"],
        "setup_fx_fee": setup["total_fx_fee"],
        "setup_total": setup["total_setup_cost"],
        "breakdown": setup["breakdown"],
        "annual_courtage": rebal["annual_courtage"],
        "annual_fx_fee": rebal["annual_fx_fee"],
        "annual_total": rebal["annual_cost"],
        "rebalances_per_year": rebal["rebalances_per_year"],
        "turnover": calc.REBALANCE_TURNOVER,
        "fx_fee_rate": calc.FX_FEE_RATE,
        "first_year_total": first_year,
        "first_year_pct": first_year / capital,
    }


BANDS = ("p5", "p10", "p25", "p50", "p75", "p90", "p95")


def _is_complete(proj: Any) -> bool:
    """True when a projection from the app holds every figure the report shows."""
    if not isinstance(proj, dict):
        return False
    bands = proj.get("confidence_bands") or {}
    series = [bands.get(k) or [] for k in BANDS] + [proj.get("monthly_points") or []]
    params = proj.get("parameters") or {}
    single = [proj.get("probability_loss"), proj.get("probability_loss_20pct"), proj.get("setup_cost"),
              params.get("expected_return"), params.get("risk"), params.get("num_simulations")]
    return (all(len(s) == YEARS * 12 + 1 for s in series)
            and all(_num(v) is not None for s in series + [single] for v in s))


def _build_projection(data, capital, holdings, average_return, vol, account, tax_year, courtage_class) -> Optional[Dict[str, Any]]:
    """Use the projection the app displayed when it is complete; otherwise run the same (seeded) projection."""
    if average_return is None or vol is None or not holdings:
        return None
    settings = data.get("projectionSettings") or {}
    proj = data.get("projection")
    source = "app"
    if not _is_complete(proj):
        source = "computed"
        proj = run_five_year_projection(
            initial_capital=capital, weights={h["ticker"]: h["weight"] for h in holdings},
            expected_return=average_return, risk=vol, account_type=account, tax_year=tax_year,
            courtage_class=courtage_class, shock_scenario=settings.get("shockScenario") or None,
        )
    bands = proj["confidence_bands"]
    params = proj["parameters"]
    return {
        "source": source,
        "years": list(range(YEARS + 1)),
        "pct": {k: bands[k][::12] for k in ("p5", "p25", "p50", "p75", "p95")},
        "monthly": {k: bands[k] for k in BANDS},
        "monthly_points": proj["monthly_points"],
        "prob_loss": proj["probability_loss"],
        "prob_loss_20": proj["probability_loss_20pct"],
        "num_simulations": params["num_simulations"],
        "shock": proj.get("shock_scenario"),
        "shock_label": settings.get("shockLabel"),
        "setup_cost": proj["setup_cost"],
        "af_basis": account == "AF",
        "average_return": params["expected_return"],
        "volatility": params["risk"],
    }


def _build_stress(stress: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not stress:
        return None
    scen_in = stress.get("scenarios") or stress.get("scenario_results") or {}
    scenarios = []
    for key in ("covid19", "2008_crisis"):
        obj = scen_in.get(key)
        if not isinstance(obj, dict):
            continue
        mtr = obj.get("metrics") or {}
        period = obj.get("period") or {}
        perf = obj.get("monthly_performance") or []
        missing = obj.get("error")
        if not missing and obj.get("missing_tickers"):
            missing = (f"{', '.join(obj['missing_tickers'])} had no prices. "
                       f"The figures cover {obj['covered_weight'] * 100:.1f} % of the portfolio.")
        scenarios.append({
            "key": key,
            "label": STRESS_LABELS[key][0],
            "start": period.get("start"),
            "end": period.get("end"),
            "total_return": _num(mtr.get("total_return")),
            "max_drawdown": _num(mtr.get("max_drawdown")),
            "recovery_months": mtr.get("recovery_months"),
            "pattern": mtr.get("recovery_pattern"),
            "missing": missing,
            "series": [(p.get("month"), _num(p.get("value"))) for p in perf if p.get("month") and _num(p.get("value")) is not None],
        })
    score = _num(stress.get("resilience_score"))
    return {
        "scenarios": scenarios,
        "resilience_score": score,
        "resilience_label": resilience_label(score),
    }


def _pct_value(v: Any) -> Optional[float]:
    """Monte Carlo percentiles are always fractions: 2.76 is 276 percent."""
    return _num(v)


def _build_monte_carlo(opt: Dict[str, Any]) -> List[Dict[str, Any]]:
    mc = ((opt or {}).get("comparison") or {}).get("monte_carlo") or {}
    out = []
    for key in ("current", "weights", "market"):
        r = mc.get(key)
        if not isinstance(r, dict):
            continue
        pc = r.get("percentiles") or {}
        loss = r.get("probability_loss_thresholds") or {}
        params = r.get("parameters") or {}
        out.append({
            "key": key, "label": PORTFOLIO_LABELS[key],
            "p5": _pct_value(pc.get("p5")), "p25": _pct_value(pc.get("p25")), "p50": _pct_value(pc.get("p50")),
            "p75": _pct_value(pc.get("p75")), "p95": _pct_value(pc.get("p95")),
            "prob_positive": _num(r.get("probability_positive")),
            "prob_loss_10": _num(loss.get("loss_10pct")), "prob_loss_20": _num(loss.get("loss_20pct")),
            "simulations": params.get("num_simulations"), "horizon_years": params.get("time_horizon_years"),
        })
    return out


def _build_quality(opt: Dict[str, Any]) -> List[Dict[str, Any]]:
    qs = ((opt or {}).get("comparison") or {}).get("quality_scores") or {}
    out = []
    for key in ("current", "weights", "market"):
        q = qs.get(key)
        if not isinstance(q, dict):
            continue
        score = _num(_first(q.get("composite_score"), q.get("compositeScore")))
        factors = []
        for fk, fv in (q.get("factors") or q.get("factor_scores") or {}).items():
            val = _num(fv.get("score") if isinstance(fv, dict) else fv)
            if val is not None:
                factors.append((fk.replace("_", " ").capitalize(), val))
        out.append({"key": key, "label": PORTFOLIO_LABELS[key], "score": score, "rating": q.get("rating"), "factors": factors})
    return out


def _build_optimization(opt: Dict[str, Any], selected: str) -> Optional[Dict[str, Any]]:
    if not opt:
        return None
    rows = []
    for key in ("current", "weights", "market"):
        p = _opt_portfolio(opt, key)
        mm = p.get("metrics") or {}
        if not mm:
            continue
        w = p.get("weights") or {}
        rows.append({
            "key": key, "label": PORTFOLIO_LABELS[key],
            "average_return": _num(mm.get("expected_return")), "compound_return": _num(mm.get("compound_return")), "volatility": _num(mm.get("risk")),
            "sharpe": _num(mm.get("sharpe_ratio")),
            "years": mm["data_points"] / 12 if mm.get("data_points") else None,
            "tickers": list(p.get("tickers") or w.keys()),
            "weights": {k: _frac(v) for k, v in w.items()},
            "selected": key == selected,
        })
    node = (opt.get("market_optimized_portfolio") or {}) or (opt.get("weights_optimized_portfolio") or {})
    frontier = node.get("efficient_frontier") or (opt.get("weights_optimized_portfolio") or {}).get("efficient_frontier") or []
    random_pf = node.get("random_portfolios") or (opt.get("weights_optimized_portfolio") or {}).get("random_portfolios") or []
    rec = ((opt.get("optimization_metadata") or {}).get("recommendation"))
    periods = {row["years"] for row in rows if row["years"]}
    return {
        "rows": rows,
        "recommendation": rec,
        "period_note": ("The portfolios are measured over different periods, because some shares have a shorter history. "
                        "A short period can leave out a whole crisis, so the differences are not a real improvement. "
                        if len(periods) > 1 else ""),
        "frontier": [(p.get("risk"), p.get("return")) for p in frontier if p.get("risk") is not None and p.get("return") is not None],
        "random": [(p.get("risk"), p.get("return")) for p in random_pf if p.get("risk") is not None and p.get("return") is not None],
    }


def _methodology(m: Dict[str, Any]) -> List[Tuple[str, str]]:
    meta = m["meta"]
    proj = m.get("projection") or {}
    costs = m["costs"]
    tax = m["tax"]
    lo, hi = meta.get("data_window_years"), meta.get("data_window_max")
    if lo and hi and abs(hi - lo) >= 0.5:
        window = f"{lo:g}\u2013{hi:g} years of history per holding"
    elif lo:
        window = f"about {lo:g} years of history per holding"
    else:
        window = "the available history"
    asof = f" (latest price {meta['data_asof']})" if meta.get("data_asof") else ""
    items = [
        ("Data", f"Monthly closing prices from Yahoo Finance, adjusted for share splits, {window}{asof}. "
                 "Dividends are not included, so shares that pay dividends gave more than the returns show. "
                 "All prices are converted to US dollars with historical exchange rates, so returns and volatility are "
                 "measured in US dollars. Changes in the krona against the dollar are not included, although your "
                 "own result in kronor depends on them."),
        ("Return and volatility", "Calculated from the monthly returns of the whole portfolio in the months its "
                 "holdings share. The compound yearly return is the yearly growth from the first value to the last one. The "
                 "average yearly return is the average month repeated twelve times. Volatility is the yearly "
                 "standard deviation. All describe the past and are not forecasts."),
        ("Sharpe ratio", f"(Average yearly return − {fmt_pct(RISK_FREE_RATE)}) / volatility. The risk-free rate is a fixed "
                 "assumption close to recent Swedish short-term rates."),
        ("Optimization", "Mean-variance optimization (Markowitz). Weights-optimized keeps your holdings and changes the "
                 "weights; market-optimized may choose other holdings from the eligible universe."),
    ]
    if proj:
        shock = f" A '{proj['shock_label'] or proj['shock']}' shock scenario is applied. Its size is an assumption, not a measured event." if proj["shock"] else ""
        items.append(("Five-year projection", f"{group(proj['num_simulations'])} simulated monthly paths (geometric "
                 f"Brownian motion) with an average yearly return r of {fmt_pct(proj['average_return'])} and a volatility of "
                 f"{fmt_pct(proj['volatility'])}. The yearly growth rate is ln(1 + r), so before tax and costs the average of all "
                 "outcomes agrees with ordinary compounding. The median is lower, because losses weigh more than gains. "
                 "The table shows percentiles of the simulated values: the 25th "
                 "percentile means 1 in 4 outcomes ended lower. The one-time setup cost is deducted at the start; "
                 "ISK/KF standard tax and rebalancing costs are deducted every year." + shock +
                 (" For AF, values are shown as if sold at that date (30% tax on the gain)." if proj["af_basis"] else "") +
                 " The simulation is reproducible: the same inputs give the same numbers in the app and both exports."))
    items.append(("Swedish tax", f"Tax year {tax['tax_year']}. ISK and KF: yearly tax = capital above the tax-free level "
                 f"({fmt_sek(tax['free_level'])}) × schablonränta {fmt_pct(tax['schablonranta'], 2)} × 30% "
                 f"= {fmt_pct(tax['effective_rate'], 3)} of that capital. The tax-free level is shared across all of a "
                 "person's ISK and KF accounts. AF: 30% on realized gains and dividends; the comparison uses the "
                 "compound yearly return, assumes the holdings are sold after five years and does not model dividends. "
                 f"Fund tax is not included, because every holding is treated as a share. {tax['assumption']} "
                 "In the yearly calculations the value at the end of the year stands in for the capital base. "
                 "The whole amount is assumed to be in the account all year: money deposited later in the year gives a "
                 "lower ISK or KF tax the first year. In an AF, 70% of a loss that is left after gains can be deducted "
                 "from other tax; that is not included. "
                 f"Source of the rates: Skatteverket, checked {tax['checked_on']}."))
    items.append(("Costs", f"Courtage class {costs['class_label']} ({costs['class_rule']}). Foreign-currency trades "
                 f"carry a currency-exchange fee of {fmt_pct(costs['fx_fee_rate'], 2)}. Quarterly rebalancing is assumed "
                 f"to trade {fmt_pct(costs['turnover'], 0)} of each position."))
    items.append(("Stress tests", "Historical scenarios replay the holdings' actual monthly returns in US dollars during the "
                 "COVID-19 crash (2020) and the global financial crisis (2008–2009). Holdings without data for a "
                 "period are left out of that scenario."))
    items.append(("Limitations", "Correlations, returns and volatility change over time; the model assumes they stay "
                 "constant. Dividends, inflation, platform fees and fund fees are not modelled. Results are estimates."))
    return items
