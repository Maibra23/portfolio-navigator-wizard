from pydantic import BaseModel, Field, field_validator
from typing import List, Literal, Optional, Dict
import re

# Valid ticker pattern supporting international formats:
# - US: AAPL, MSFT, BRK.B (1-6 letters, optional .X class)
# - Swedish OMX: RAY-B.ST, HEXA-B.ST, ABB.ST (letters, optional -X class, .XX exchange)
# - European: ALM.MC (Madrid), SAP.DE (Germany), BP.L (London)
_TICKER_PATTERN = re.compile(r'^[A-Z0-9]{1,6}(-[A-Z0-9]{1,2})?(\.[A-Z]{1,3})?$')


class PortfolioAllocation(BaseModel):
    """Portfolio allocation with validated ticker symbol and allocation percentage."""
    symbol: str = Field(..., min_length=1, max_length=12, description="Stock ticker symbol")
    allocation: float = Field(..., ge=0.0, le=100.0, description="Allocation percentage (0-100)")
    name: Optional[str] = Field(None, max_length=200, description="Company name")
    assetType: Optional[Literal['stock', 'bond', 'etf']] = None

    @field_validator('symbol')
    @classmethod
    def validate_symbol(cls, v: str) -> str:
        """Validate and normalize ticker symbol."""
        v = v.upper().strip()
        if not v:
            raise ValueError("Symbol cannot be empty")
        if not _TICKER_PATTERN.match(v):
            raise ValueError(f"Invalid ticker symbol format: {v}")
        return v

# Reusable risk profile type
RiskProfileType = Literal['very-conservative', 'conservative', 'moderate', 'aggressive', 'very-aggressive']


class PortfolioRequest(BaseModel):
    """Portfolio generation request with validated inputs."""
    riskProfile: RiskProfileType
    capital: float = Field(..., ge=1000, le=1_000_000_000, description="Investment capital (1,000 - 1B)")
    selectedStocks: List[PortfolioAllocation]

class PortfolioResponse(BaseModel):
    portfolio: List[PortfolioAllocation]
    name: str  # Add portfolio name
    description: str  # Add portfolio description
    expectedReturn: float  # Average yearly return, used for optimization and simulation
    compoundReturn: float  # What the money really did per year, the main figure shown
    risk: float
    diversificationScore: float
    isTopPick: Optional[bool] = False  # Add Top Pick flag
    # Decision 3: the page must warn when a suggestion is above the limit for
    # the profile. The backend decides this, so the page does not have to keep
    # its own copy of the limits.
    aboveRiskLimit: Optional[bool] = None
    riskLimit: Optional[float] = None
    # Decision 2: the figure the three shown portfolios were ranked on, and the
    # months they share. comparablePeriod is False when they share too few.
    comparablePeriod: Optional[bool] = None
    comparisonCompoundReturn: Optional[float] = None
    comparisonMonths: Optional[int] = None
    comparisonFrom: Optional[str] = None
    comparisonTo: Optional[str] = None

# New models for enhanced portfolio system
class PortfolioValidation(BaseModel):
    isValid: bool
    canProceed: bool
    warnings: List[str]

class PortfolioMetricsRequest(BaseModel):
    """Portfolio metrics calculation request."""
    allocations: List[PortfolioAllocation]
    riskProfile: RiskProfileType

class PortfolioMetricsResponse(BaseModel):
    expectedReturn: float
    risk: float
    diversificationScore: float
    sharpeRatio: float
    totalAllocation: float
    stockCount: int
    validation: PortfolioValidation


# Analytics: stress-test, what-if, hypothetical scenario request models
class StressTestRequest(BaseModel):
    """Request body for /stress-test endpoint."""
    tickers: List[str] = Field(..., min_length=2, description="At least 2 ticker symbols")
    weights: Dict[str, float] = Field(default_factory=dict, description="Weight per ticker (0-1)")
    scenarios: List[str] = Field(..., min_length=1, description="Scenario IDs e.g. covid19, 2008_crisis")
    capital: float = Field(default=0, ge=0, description="Portfolio capital")
    risk_profile: str = Field(default="moderate", description="Risk profile")

    @field_validator("tickers")
    @classmethod
    def tickers_upper(cls, v: List[str]) -> List[str]:
        return [t.upper().strip() for t in v if t]


class WhatIfScenarioRequest(BaseModel):
    """Request body for /what-if-scenario. What-If mode when scenario_type is None; hypothetical when set."""
    tickers: List[str] = Field(..., min_length=2)
    weights: Dict[str, float] = Field(default_factory=dict)
    volatility_multiplier: float = Field(default=1.5, ge=0.1, le=10.0)
    return_adjustment: float = Field(default=0.0)
    time_horizon_months: float = Field(default=12, ge=1, le=60)
    capital: float = Field(default=0, ge=0)
    scenario_type: Optional[str] = Field(None, description="If set, handled as hypothetical")
    market_decline: Optional[float] = Field(None, ge=-1.0, le=0.0)
    duration_months: Optional[int] = Field(None, ge=1, le=120)
    recovery_rate: Optional[str] = Field(None)

    @field_validator("tickers")
    @classmethod
    def tickers_upper(cls, v: List[str]) -> List[str]:
        return [t.upper().strip() for t in v if t]


class HypotheticalScenarioRequest(BaseModel):
    """Request body for /hypothetical-scenario and hypothetical branch of /what-if-scenario."""
    tickers: List[str] = Field(..., min_length=2)
    weights: Dict[str, float] = Field(default_factory=dict)
    scenario_type: str = Field(default="tech_crash", description="tech_crash, inflation, geopolitical, recession")
    market_decline: float = Field(default=-0.30, ge=-1.0, le=0.0, description="Market decline -100% to 0%")
    duration_months: int = Field(default=6, ge=1, le=120)
    recovery_rate: str = Field(default="moderate", description="slow, moderate, fast")
    capital: float = Field(default=0, ge=0)

    @field_validator("tickers")
    @classmethod
    def tickers_upper(cls, v: List[str]) -> List[str]:
        return [t.upper().strip() for t in v if t]