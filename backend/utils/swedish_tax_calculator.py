#!/usr/bin/env python3
"""
Swedish Tax Calculator
Implements Swedish tax calculation logic for ISK, KF, and AF accounts.
Based on Swedish tax rules for 2025 and 2026.

Source-of-truth (validate periodically):
- ISK/KF stats- och schablonränta: Riksbanken (statslåneräntan), Skatteverket (schablon = statslåneränta + 1%).
- ISK tax-free levels and tax rate: Skatteverket.
- AF rates: 30% capital gains/dividends; funds 0.4% of the value on 1 January taxed at 30%: Skatteverket.
PARAMETERS_AS_OF: 2025-01 (update when rates change; run tests to flag outdated params).
"""

import logging
import math
from typing import Dict, Optional
from datetime import datetime

logger = logging.getLogger(__name__)

# Single source-of-truth date for parameter validity; update when rates change
PARAMETERS_AS_OF = "2025-01"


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
        # ISK 2025: Tax-free 150k SEK; statslåneränta 1.96%, schablon 2.96%, tax 30% (source: Riksbanken/Skatteverket)
        self.ISK_2025_TAX_FREE_LEVEL = 150000.0  # SEK
        self.ISK_2025_STATSLANERANTA = 0.0196  # 1.96%
        self.ISK_2025_SCHABLONRANTA = 0.0296  # 2.96% (Statslåneränta + 1%)
        self.ISK_2025_TAX_RATE = 0.30  # 30%
        self.ISK_2025_EFFECTIVE_RATE = 0.00888  # 0.888% (Schablonränta * Tax rate)
        
        # ISK 2026: Tax-free 300k SEK; statslåneränta 2.55%, schablon 3.55%, tax 30%
        self.ISK_2026_TAX_FREE_LEVEL = 300000.0  # SEK
        self.ISK_2026_STATSLANERANTA = 0.0255  # 2.55%
        self.ISK_2026_SCHABLONRANTA = 0.0355  # 3.55% (Statslåneränta + 1%)
        self.ISK_2026_TAX_RATE = 0.30  # 30%
        self.ISK_2026_EFFECTIVE_RATE = 0.01065  # 1.065% (Schablonränta * Tax rate)
        
        # AF: 30% on gains and dividends. Funds: a standard income of 0.4% of the value on
        # 1 January is taxed at 30%, for every holding, with no lower limit (Skatteverket)
        self.AF_CAPITAL_GAINS_TAX_RATE = 0.30  # 30% on realized gains
        self.AF_DIVIDEND_TAX_RATE = 0.30  # 30% (deducted at source)
        self.AF_FUND_STANDARD_INCOME_RATE = 0.004
    
    def _validate_input(self, value: float, field_name: str, allow_negative: bool = False) -> None:
        """Validate input values"""
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise ValueError(f"{field_name} must be a number")
        if value < 0 and not allow_negative:
            raise ValueError(f"{field_name} cannot be negative")
    
    def calculate_isk_tax_2025(self, capital_underlag: float) -> Dict[str, float]:
        """
        Calculate ISK tax for 2025
        
        Formula:
        - Tax-free level: 150,000 SEK
        - Schablonränta: 2.96% (Statslåneränta 1.96% + 1%)
        - Tax rate: 30%
        - Effective rate: 0.888% (Schablonränta * Tax rate)
        
        Args:
            capital_underlag: Average capital during the year (SEK)
            
        Returns:
            Dictionary with tax calculation details
        """
        self._validate_input(capital_underlag, "capital_underlag")
        
        tax_free_level = self.ISK_2025_TAX_FREE_LEVEL
        taxable_capital = max(0.0, capital_underlag - tax_free_level)
        
        # Calculate schablonintäkt (imputed income)
        schablonintakt = taxable_capital * self.ISK_2025_SCHABLONRANTA
        
        # Calculate annual tax
        annual_tax = schablonintakt * self.ISK_2025_TAX_RATE
        
        # Effective tax rate on total capital
        if capital_underlag > 0:
            effective_tax_rate = (annual_tax / capital_underlag) * 100
        else:
            effective_tax_rate = 0.0
        
        return {
            "capital_underlag": round(capital_underlag, 2),
            "tax_free_level": round(tax_free_level, 2),
            "taxable_capital": round(taxable_capital, 2),
            "schablonintakt": round(schablonintakt, 2),
            "schablonranta": round(self.ISK_2025_SCHABLONRANTA * 100, 2),
            "annual_tax": round(annual_tax, 2),
            "effective_tax_rate": round(effective_tax_rate, 3),
            "tax_rate": round(self.ISK_2025_TAX_RATE * 100, 1)
        }
    
    def calculate_isk_tax_2026(self, capital_underlag: float) -> Dict[str, float]:
        """
        Calculate ISK tax for 2026
        
        Formula:
        - Tax-free level: 300,000 SEK
        - Schablonränta: 3.55% (Statslåneränta 2.55% + 1%)
        - Tax rate: 30%
        - Effective rate: 1.065% (Schablonränta * Tax rate)
        
        Args:
            capital_underlag: Average capital during the year (SEK)
            
        Returns:
            Dictionary with tax calculation details
        """
        self._validate_input(capital_underlag, "capital_underlag")
        
        tax_free_level = self.ISK_2026_TAX_FREE_LEVEL
        taxable_capital = max(0.0, capital_underlag - tax_free_level)
        
        # Calculate schablonintäkt (imputed income)
        schablonintakt = taxable_capital * self.ISK_2026_SCHABLONRANTA
        
        # Calculate annual tax
        annual_tax = schablonintakt * self.ISK_2026_TAX_RATE
        
        # Effective tax rate on total capital
        if capital_underlag > 0:
            effective_tax_rate = (annual_tax / capital_underlag) * 100
        else:
            effective_tax_rate = 0.0
        
        return {
            "capital_underlag": round(capital_underlag, 2),
            "tax_free_level": round(tax_free_level, 2),
            "taxable_capital": round(taxable_capital, 2),
            "schablonintakt": round(schablonintakt, 2),
            "schablonranta": round(self.ISK_2026_SCHABLONRANTA * 100, 2),
            "annual_tax": round(annual_tax, 2),
            "effective_tax_rate": round(effective_tax_rate, 3),
            "tax_rate": round(self.ISK_2026_TAX_RATE * 100, 1)
        }
    
    def calculate_kf_tax(self, capital_underlag: float, year: int) -> Dict[str, float]:
        """
        Calculate KF (Kapitalförsäkring) tax
        KF uses the same calculation as ISK
        
        Args:
            capital_underlag: Average capital during the year (SEK)
            year: Tax year (2025 or 2026)
            
        Returns:
            Dictionary with tax calculation details
        """
        if year == 2025:
            return self.calculate_isk_tax_2025(capital_underlag)
        elif year == 2026:
            return self.calculate_isk_tax_2026(capital_underlag)
        else:
            raise ValueError(f"Unsupported tax year: {year}. Supported years: 2025, 2026")
    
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
            tax_year: 2025 or 2026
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
            
            if account_type == "ISK":
                if tax_year == 2025:
                    result = self.calculate_isk_tax_2025(capital_underlag)
                elif tax_year == 2026:
                    result = self.calculate_isk_tax_2026(capital_underlag)
                else:
                    raise ValueError(f"Unsupported tax year: {tax_year}")
            else:  # KF
                result = self.calculate_kf_tax(capital_underlag, tax_year)
            
            result["account_type"] = account_type
            result["tax_year"] = tax_year
            return result
            
        elif account_type == "AF":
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
