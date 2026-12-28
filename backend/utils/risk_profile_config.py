"""
Risk Profile Configuration - UNIFIED Single Source of Truth

This module defines ALL risk profile parameters used across the project.
All other modules (enhanced_portfolio_config.py, enhanced_portfolio_generator.py, etc.)
should import from here to ensure consistency.

Based on ticker volatility analysis (1,443 tickers):
- Median volatility: 27.93%
- 75th percentile: 35.45%
- 90th percentile: 46.84%

Diversification factor: ~0.72 (for 4 stocks with correlation ~0.3)
Portfolio volatility ≈ Individual stock volatility × 0.72
"""

from typing import Dict, Tuple, List

# =============================================================================
# UNIFIED RISK PROFILE CONFIGURATION - Single Source of Truth
# =============================================================================
# All parameters are centralized here for consistency across the application.

UNIFIED_RISK_PROFILE_CONFIG: Dict[str, Dict] = {
    'very-conservative': {
        # Stock filtering - individual stock volatility range
        'volatility_range': (0.05, 0.18),      # 5-18% annual volatility
        # Stock screening band - NOT the promise to the user.
        # individual stocks are screened and scored on this wider band, because a basket of imperfectly correlated shares is far less volatile than its parts.
        # The portfolio ceiling stays max_portfolio_risk.
        'stock_volatility_range': (0.05, 0.3),
        
        # Portfolio optimization - max portfolio risk constraint
        'max_portfolio_risk': 0.18,            # 18% max
        
        # Return targeting - range for portfolio generation
        'return_range': (0.04, 0.15),          # 4-15%
        
        # Quality control - risk range for quality checks
        # Lowered floor: diversification reduces portfolio risk below stock vol.
        # The old 12.8% floor sat ABOVE the midpoint of this profile's own
        # 5-18% stock band, so no diversified portfolio could ever reach it -
        # every generated portfolio was rejected at storage and the bucket
        # stayed empty. Same defect previously fixed for 'very-aggressive'.
        'quality_risk_range': (0.05, 0.20),   # 5%-20%
        
        # Realistic maximums for safety checks
        'max_realistic_return': 0.19,          # 19% max (return_range max 15% + variance 4% = 19%)
        'max_realistic_risk': 0.28,            # 28% max (risk_range max 20% + variance 8% = 28%)
        
        # Variance tolerances
        'max_return_variance': 0.04,
        'max_risk_variance': 0.08,  # Increased from 0.05 to improve compliance (tested: 30% vs 15% baseline)
        
        # Return tolerance for target matching
        'return_tolerance': 0.01,              # 1%
        
        # Return targets for 12 portfolios
        'return_targets': [4.0, 5.5, 7.0, 8.5, 10.0, 11.5, 13.0, 14.0, 6.0, 8.0, 10.5, 12.5],
        
        # Diversification range
        'diversification_range': (50.0, 100.0),
        
        # Stock count range
        # Raised from (3, 4): measured on the cached prices, a 3-share
        # portfolio clears the ceiling about half the time, while 6-8 shares
        # clears it over 90% of the time. Diversification, not stock picking,
        # is what brings a low-risk portfolio under its limit.
        'stock_count_range': (6, 10),  # raised from (6, 8) for headroom under the ceiling
        
        # Fallback portfolio metrics (middle of valid ranges)
    },
    
    'conservative': {
        'volatility_range': (0.15, 0.25),      # 15-25% annual volatility
        # Stock screening band - NOT the promise to the user.
        # individual stocks are screened and scored on this wider band, because a basket of imperfectly correlated shares is far less volatile than its parts.
        # The portfolio ceiling stays max_portfolio_risk.
        'stock_volatility_range': (0.1, 0.4),
        'max_portfolio_risk': 0.25,            # 25% max
        'return_range': (0.12, 0.24),          # 12-24% (raised floor from 10% for profile separation)
        'quality_risk_range': (0.151, 0.28),  # 15.1%-28.0%
        'max_realistic_return': 0.29,          # 29% max
        'max_realistic_risk': 0.36,            # 36% max
        'max_return_variance': 0.04,
        'max_risk_variance': 0.08,
        'return_tolerance': 0.015,             # 1.5%
        'return_targets': [14.0, 15.0, 16.0, 17.0, 18.0, 19.0, 20.0, 21.0, 14.5, 16.5, 18.5, 20.5],
        'diversification_range': (50.0, 100.0),
        # Raised from (3, 4): measured on the cached prices, a 3-share
        # portfolio clears the ceiling about half the time, while 5-7 shares
        # clears it over 90% of the time. Diversification, not stock picking,
        # is what brings a low-risk portfolio under its limit.
        'stock_count_range': (5, 7),
    },
    
    'moderate': {
        'volatility_range': (0.22, 0.32),      # 22-32% annual volatility
        # Stock screening band - NOT the promise to the user.
        # same as the portfolio range; this profile has a wide enough pool.
        # The portfolio ceiling stays max_portfolio_risk.
        'stock_volatility_range': (0.22, 0.32),
        'max_portfolio_risk': 0.32,            # 32% max
        'return_range': (0.16, 0.32),          # 16-32% (raised floor from 14% for profile separation)
        'quality_risk_range': (0.20, 0.36),  # 20.0%-36.0%
        'max_realistic_return': 0.39,          # 39% max
        'max_realistic_risk': 0.44,            # 44% max
        'max_return_variance': 0.04,
        'max_risk_variance': 0.08,
        'return_tolerance': 0.025,             # 2.5%
        'return_targets': [18.0, 19.0, 20.0, 21.0, 22.0, 23.0, 24.0, 25.0, 19.0, 21.0, 23.0, 25.0],
        'diversification_range': (50.0, 100.0),
        # Back to (3, 5). Diversification lowers return as well as risk, and at
        # 4-6 holdings this profile's returns fell under its 16% floor, so every
        # portfolio was rejected. Each profile has a workable range, not a maximum.
        'stock_count_range': (3, 5),
    },
    
    'aggressive': {
        'volatility_range': (0.28, 0.50),      # 28-50% (widened ceiling for more high-return stocks)
        # Stock screening band - NOT the promise to the user.
        # same as the portfolio range; this profile has a wide enough pool.
        # The portfolio ceiling stays max_portfolio_risk.
        'stock_volatility_range': (0.28, 0.5),
        'max_portfolio_risk': 0.50,            # 50% max (raised from 42%)
        'return_range': (0.22, 0.48),          # 22-48% (raised floor from 14% for clear separation from moderate)
        'quality_risk_range': (0.20, 0.55),    # 20%-55% (widened for higher-risk portfolios)
        'max_realistic_return': 0.55,          # 55% max (return_range max 48% + tolerance 5% + variance 2%)
        'max_realistic_risk': 0.63,            # 63% max (risk_range max 55% + variance 8%)
        'max_return_variance': 0.08,
        'max_risk_variance': 0.08,
        'return_tolerance': 0.05,              # 5% (raised for wider target band)
        'return_targets': [26.0, 28.0, 30.0, 32.0, 34.0, 36.0, 28.0, 30.0, 32.0, 34.0, 36.0, 38.0],
        'diversification_range': (0.0, 100.0), # No minimum — aggressive accepts concentration
        # Widened from (3, 4): with a single fixed size the optimizer kept
        # returning the same composition for the last slot. Quality floor is
        # 20%, well below where this profile sits, so extra shares are safe.
        'stock_count_range': (3, 5),
    },
    
    'very-aggressive': {
        'volatility_range': (0.32, 0.65),      # 32-65% (keep 32% floor for larger stock pool)
        # Stock screening band - NOT the promise to the user.
        # same as the portfolio range; this profile has a wide enough pool.
        # The portfolio ceiling stays max_portfolio_risk.
        'stock_volatility_range': (0.32, 0.65),
        'max_portfolio_risk': 0.65,            # 65% max (raised from 55%)
        'return_range': (0.28, 0.60),          # 28-60% (raised floor from 17% for clear separation)
        'quality_risk_range': (0.20, 0.70),    # 20%-70% (lowered floor: diversification reduces portfolio risk)
        'max_realistic_return': 0.75,          # 75% max (return_range max 60% + variance 12% + tolerance 3%)
        'max_realistic_risk': 0.78,            # 78% max (risk_range max 70% + variance 8%)
        'max_return_variance': 0.12,
        'max_risk_variance': 0.10,
        'return_tolerance': 0.06,              # 6% (raised for wider target band)
        'return_targets': [32.0, 34.0, 36.0, 38.0, 40.0, 42.0, 44.0, 34.0, 36.0, 38.0, 40.0, 42.0],
        'diversification_range': (0.0, 100.0), # No minimum — very-aggressive accepts high concentration
        # Widened from (3, 3): with a single fixed size the optimizer kept
        # returning the same composition for the last slot. Quality floor is
        # 20%, well below where this profile sits, so extra shares are safe.
        'stock_count_range': (3, 5),
    }
}

# =============================================================================
# LEGACY COMPATIBILITY - Derived from unified config
# =============================================================================
# These dictionaries maintain backward compatibility with existing code.

RISK_PROFILE_VOLATILITY: Dict[str, Tuple[float, float]] = {
    profile: config['volatility_range']
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

RISK_PROFILE_STOCK_VOLATILITY: Dict[str, Tuple[float, float]] = {
    profile: config.get('stock_volatility_range', config['volatility_range'])
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

RISK_PROFILE_MAX_RISK: Dict[str, float] = {
    profile: config['max_portfolio_risk']
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

# Maximum risk with 10% buffer for restrictive ranges
RISK_PROFILE_MAX_RISK_WITH_BUFFER: Dict[str, float] = {
    profile: config['max_portfolio_risk'] * 1.10
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

# Return ranges for portfolio generation
RISK_PROFILE_RETURN_RANGES: Dict[str, Tuple[float, float]] = {
    profile: config['return_range']
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

# Return targets for portfolio generation
RISK_PROFILE_RETURN_TARGETS: Dict[str, List[float]] = {
    profile: config['return_targets']
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

# Quality control configuration (for enhanced_portfolio_config compatibility)
RISK_PROFILE_QUALITY_CONTROL: Dict[str, Dict] = {
    profile: {
        'return_range': config['return_range'],
        'risk_range': config['quality_risk_range'],
        'max_return_variance': config['max_return_variance'],
        'max_risk_variance': config['max_risk_variance'],
    }
    for profile, config in UNIFIED_RISK_PROFILE_CONFIG.items()
}

# =============================================================================
# HELPER FUNCTIONS
# =============================================================================

def get_unified_config_for_profile(risk_profile: str) -> Dict:
    """
    Get the complete unified configuration for a risk profile.
    
    Args:
        risk_profile: One of 'very-conservative', 'conservative', 'moderate',
                     'aggressive', 'very-aggressive'
    
    Returns:
        Dict containing all configuration parameters for the profile
    """
    return UNIFIED_RISK_PROFILE_CONFIG.get(risk_profile, UNIFIED_RISK_PROFILE_CONFIG['moderate'])


def get_stock_volatility_range_for_profile(risk_profile: str) -> Tuple[float, float]:
    """Volatility band used to screen and score individual shares.

    Wider than the profile's portfolio range on purpose: diversification pulls
    a basket below the average volatility of its holdings, so screening shares
    against the portfolio ceiling throws away most of the feasible set. The
    ceiling itself is enforced separately by max_portfolio_risk.
    """
    return RISK_PROFILE_STOCK_VOLATILITY.get(
        risk_profile, RISK_PROFILE_VOLATILITY.get(risk_profile, (0.22, 0.32)))


def get_max_risk_for_profile(risk_profile: str, use_buffer: bool = False) -> float:
    """
    Get maximum portfolio risk constraint for a risk profile.
    
    Args:
        risk_profile: One of 'very-conservative', 'conservative', 'moderate', 
                     'aggressive', 'very-aggressive'
        use_buffer: If True, apply 10% buffer for restrictive ranges
    
    Returns:
        Maximum allowed portfolio volatility as decimal (e.g., 0.25 = 25%)
    """
    if use_buffer:
        return RISK_PROFILE_MAX_RISK_WITH_BUFFER.get(risk_profile, 0.32 * 1.10)
    return RISK_PROFILE_MAX_RISK.get(risk_profile, 0.32)  # Default to moderate


def get_volatility_range_for_profile(risk_profile: str) -> Tuple[float, float]:
    """
    Get volatility range for filtering individual tickers.
    
    Args:
        risk_profile: One of 'very-conservative', 'conservative', 'moderate',
                     'aggressive', 'very-aggressive'
    
    Returns:
        Tuple of (min_volatility, max_volatility) as decimals
    """
    return RISK_PROFILE_VOLATILITY.get(risk_profile, (0.22, 0.32))  # Default to moderate


def get_return_range_for_profile(risk_profile: str) -> Tuple[float, float]:
    """
    Get return range for portfolio generation.
    
    Args:
        risk_profile: One of 'very-conservative', 'conservative', 'moderate',
                     'aggressive', 'very-aggressive'
    
    Returns:
        Tuple of (min_return, max_return) as decimals
    """
    return RISK_PROFILE_RETURN_RANGES.get(risk_profile, (0.18, 0.28))  # Default to moderate


def get_return_targets_for_profile(risk_profile: str) -> List[float]:
    """
    Get return targets for portfolio generation.
    
    Args:
        risk_profile: One of 'very-conservative', 'conservative', 'moderate',
                     'aggressive', 'very-aggressive'
    
    Returns:
        List of return targets as percentages (e.g., [18.0, 19.0, ...])
    """
    return RISK_PROFILE_RETURN_TARGETS.get(risk_profile, [20.0] * 12)


def get_quality_risk_range_for_profile(risk_profile: str) -> Tuple[float, float]:
    """
    Get quality control risk range for a risk profile.
    
    Args:
        risk_profile: One of 'very-conservative', 'conservative', 'moderate',
                     'aggressive', 'very-aggressive'
    
    Returns:
        Tuple of (min_risk, max_risk) as decimals
    """
    config = get_unified_config_for_profile(risk_profile)
    return config['quality_risk_range']


def get_risk_profile_display_info(risk_profile: str) -> Dict[str, str]:
    """
    Get display-friendly information about a risk profile.
    
    Returns:
        Dict with 'max_risk_pct' and 'volatility_range_pct' as formatted strings
    """
    config = get_unified_config_for_profile(risk_profile)
    max_risk = config['max_portfolio_risk']
    vol_range = config['volatility_range']
    
    return {
        'max_risk_pct': f"{max_risk * 100:.0f}%",
        'volatility_range_pct': f"{vol_range[0] * 100:.0f}%-{vol_range[1] * 100:.0f}%",
        'max_risk': max_risk,
        'volatility_range': vol_range
    }


# =============================================================================
# VALIDATION
# =============================================================================

def validate_risk_profile(risk_profile: str) -> bool:
    """Check if a risk profile is valid."""
    return risk_profile in UNIFIED_RISK_PROFILE_CONFIG


VALID_RISK_PROFILES = list(UNIFIED_RISK_PROFILE_CONFIG.keys())
