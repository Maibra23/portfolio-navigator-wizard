#!/usr/bin/env python3
"""
Swedish Tax Calculator
Implements Swedish tax calculation logic for ISK, KF, and AF accounts.

Every rate comes from config/swedish_tax_rates.json, which holds a source and a check date.
"""

import logging
import math
from typing import Dict, Optional

import numpy as np

from .swedish_tax_rates import CAPITAL_TAX_RATE, FUND_STANDARD_INCOME_RATE, rates_for_year

logger = logging.getLogger(__name__)


FUND_TAX_NOTE = (
    "Tax on funds is not included, because every holding is treated as a share. "
    "For funds, 0.4 percent of the value on 1 January is taxed at 30 percent every year: "
    "120 kr per 100 000 kr."
)


class SwedishTaxCalculator:
    """
    Calculates Swedish tax for different account types:
    - ISK (Investeringssparkonto): Investment savings account
    - KF (Kapitalförsäkring): Capital insurance
    - AF (Aktie- och fonddepå): Traditional securities account
    """
    
    def __init__(self):
        """Initialize the tax calculator"""
        self.ISK_TAX_RATE = CAPITAL_TAX_RATE
        # AF: 30% on gains and dividends. Funds: a standard income of 0.4% of the value on
        # 1 January is taxed at 30%, for every holding, with no lower limit (Skatteverket)
        self.AF_CAPITAL_GAINS_TAX_RATE = CAPITAL_TAX_RATE
        self.AF_DIVIDEND_TAX_RATE = CAPITAL_TAX_RATE  # deducted at source
        self.AF_FUND_STANDARD_INCOME_RATE = FUND_STANDARD_INCOME_RATE
    
    def _validate_input(self, value: float, field_name: str, allow_negative: bool = False) -> None:
        """Validate input values"""
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise ValueError(f"{field_name} must be a number")
        if value < 0 and not allow_negative:
            raise ValueError(f"{field_name} cannot be negative")
    
    def isk_tax(self, capital, year: int):
        """Yearly ISK and KF tax without rounding, for one amount or a numpy array of amounts."""
        rates = rates_for_year(year)
        return np.maximum(0.0, capital - rates["tax_free_level"]) * rates["standard_rate"] * self.ISK_TAX_RATE
    
    def calculate_isk_tax(self, capital_underlag: float, year: int) -> Dict[str, float]:
        """
        Calculate the yearly tax of an ISK. KF uses the same calculation.
        
        Tax = capital above the tax-free level x standard rate (schablonränta) x 30%.
        The standard rate is the government borrowing rate on 30 November the year before
        plus one percentage point, and at least 1.25%.
        
        Args:
            capital_underlag: Capital base of the year (SEK)
            year: Tax year, which must have rates confirmed by Skatteverket
            
        Returns:
            Dictionary with tax calculation details
        """
        rates = rates_for_year(year)
        self._validate_input(capital_underlag, "capital_underlag")
        
        taxable_capital = max(0.0, capital_underlag - rates["tax_free_level"])
        schablonintakt = taxable_capital * rates["standard_rate"]
        annual_tax = float(self.isk_tax(capital_underlag, year))
        effective_tax_rate = annual_tax / capital_underlag * 100 if capital_underlag > 0 else 0.0
        
        return {
            "capital_underlag": round(capital_underlag, 2),
            "tax_free_level": round(rates["tax_free_level"], 2),
            "taxable_capital": round(taxable_capital, 2),
            "schablonintakt": round(schablonintakt, 2),
            "schablonranta": round(rates["standard_rate"] * 100, 2),
            "annual_tax": round(annual_tax, 2),
            "effective_tax_rate": round(effective_tax_rate, 3),
            "tax_rate": round(self.ISK_TAX_RATE * 100, 1),
            "source": rates["source"],
        }
    
    def calculate_af_tax(self, realized_gains: float, dividends: float, 
                        fund_holdings: float) -> Dict[str, float]:
        """
        Calculate AF (Aktie- och fonddepå) account tax
        
        Tax components:
        - Capital gains: 30% on realized gains. A loss gives no tax. The value of
          deducting the loss from other income is not included.
        - Dividends: 30% (deducted at source)
        - Funds: 0.4% of the value on 1 January is a standard income, taxed at 30%
        
        Args:
            realized_gains: Realized capital gains (SEK), negative for a loss
            dividends: Dividend income (SEK)
            fund_holdings: Value of fund holdings on 1 January (SEK)
            
        Returns:
            Dictionary with tax calculation details
        """
        self._validate_input(realized_gains, "realized_gains", allow_negative=True)
        self._validate_input(dividends, "dividends")
        self._validate_input(fund_holdings, "fund_holdings")
        
        capital_gains_tax = max(0.0, realized_gains) * self.AF_CAPITAL_GAINS_TAX_RATE
        dividend_tax = dividends * self.AF_DIVIDEND_TAX_RATE
        fund_standard_income = fund_holdings * self.AF_FUND_STANDARD_INCOME_RATE
        fund_tax = fund_standard_income * self.AF_CAPITAL_GAINS_TAX_RATE
        
        return {
            "realized_gains": round(realized_gains, 2),
            "dividends": round(dividends, 2),
            "fund_holdings": round(fund_holdings, 2),
            "capital_gains_tax": round(capital_gains_tax, 2),
            "dividend_tax": round(dividend_tax, 2),
            "fund_standard_income": round(fund_standard_income, 2),
            "fund_schablon_tax": round(fund_tax, 2),
            "total_tax": round(capital_gains_tax + dividend_tax + fund_tax, 2),
            "capital_gains_tax_rate": round(self.AF_CAPITAL_GAINS_TAX_RATE * 100, 1),
            "dividend_tax_rate": round(self.AF_DIVIDEND_TAX_RATE * 100, 1),
            "fund_standard_income_rate": round(self.AF_FUND_STANDARD_INCOME_RATE * 100, 3),
            "fund_tax_note": None if fund_holdings > 0 else FUND_TAX_NOTE,
        }
    
    def calculate_tax(self, account_type: str, tax_year: int, 
                     capital_underlag: Optional[float] = None,
                     realized_gains: Optional[float] = None,
                     dividends: Optional[float] = None,
                     fund_holdings: Optional[float] = None) -> Dict[str, any]:
        """
        Main method to calculate tax based on account type
        
        Args:
            account_type: "ISK", "KF", or "AF"
            tax_year: A year with rates confirmed by Skatteverket
            capital_underlag: For ISK/KF accounts
            realized_gains: For AF accounts
            dividends: For AF accounts
            fund_holdings: For AF accounts
            
        Returns:
            Dictionary with tax calculation results
        """
        account_type = account_type.upper()
        
        if account_type in ["ISK", "KF"]:
            if capital_underlag is None:
                raise ValueError(f"capital_underlag is required for {account_type} accounts")
            
            result = self.calculate_isk_tax(capital_underlag, tax_year)
            result["account_type"] = account_type
            result["tax_year"] = tax_year
            return result
            
        elif account_type == "AF":
            rates_for_year(tax_year)
            if realized_gains is None:
                realized_gains = 0.0
            if dividends is None:
                dividends = 0.0
            if fund_holdings is None:
                fund_holdings = 0.0
            
            result = self.calculate_af_tax(realized_gains, dividends, fund_holdings)
            result["account_type"] = account_type
            result["tax_year"] = tax_year
            return result
        else:
            raise ValueError(f"Unsupported account type: {account_type}. Supported: ISK, KF, AF")
