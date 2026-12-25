"""
Tests for the five year Monte Carlo projection and its shock scenarios.
"""

import pytest
from utils.five_year_projection import (
    run_five_year_projection,
    get_projection_scenarios,
)


class TestMonteCarloMode:
    """Test Monte Carlo projection mode."""

    @pytest.fixture
    def base_params(self):
        """Common parameters for tests."""
        return {
            "initial_capital": 100000,
            "weights": {"AAPL": 0.5, "MSFT": 0.5},
            "expected_return": 0.08,
            "risk": 0.15,
            "account_type": "ISK",
            "tax_year": 2025,
            "courtage_class": "mini",
            "rebalancing_frequency": "quarterly",
        }

    def test_monte_carlo_response_structure(self, base_params):
        """Monte Carlo mode should return extended structure."""
        result = run_five_year_projection(**base_params)

        # Legacy fields for backward compatibility
        assert "years" in result
        assert "optimistic" in result
        assert "base" in result
        assert "pessimistic" in result

        # New Monte Carlo fields
        assert "confidence_bands" in result
        assert "monthly_points" in result
        assert "probability_loss" in result

    def test_monte_carlo_confidence_bands(self, base_params):
        """Should have all percentile bands."""
        result = run_five_year_projection(**base_params)

        bands = result["confidence_bands"]
        assert "p5" in bands
        assert "p10" in bands
        assert "p25" in bands
        assert "p50" in bands
        assert "p75" in bands
        assert "p90" in bands
        assert "p95" in bands

    def test_monte_carlo_monthly_resolution(self, base_params):
        """Should have monthly time points (61 points for 5 years)."""
        result = run_five_year_projection(**base_params)

        # 5 years * 12 months + 1 = 61 points
        assert len(result["monthly_points"]) == 61
        assert len(result["confidence_bands"]["p50"]) == 61

    def test_monte_carlo_probability_loss(self, base_params):
        """Should have valid probability of loss."""
        result = run_five_year_projection(**base_params)

        prob = result["probability_loss"]
        assert prob is not None
        assert 0 <= prob <= 100

    def test_monte_carlo_backward_compatible(self, base_params):
        """Legacy fields should match corresponding percentiles."""
        result = run_five_year_projection(**base_params)

        # optimistic = p75, base = p50, pessimistic = p25 (annual samples)
        for name, band in (("optimistic", "p75"), ("base", "p50"), ("pessimistic", "p25")):
            assert result[name] == result["confidence_bands"][band][::12]


class TestShockScenarios:
    """Test shock scenario application."""

    @pytest.fixture
    def base_params(self):
        """Common parameters for tests."""
        return {
            "initial_capital": 100000,
            "weights": {"AAPL": 0.5, "MSFT": 0.5},
            "expected_return": 0.08,
            "risk": 0.15,
            "account_type": "ISK",
            "tax_year": 2025,
            "courtage_class": "mini",
        }

    def test_shock_scenario_applied(self, base_params):
        """Shock scenario should be reflected in results."""
        # Run without shock
        base_result = run_five_year_projection(**base_params)

        # Run with mild recession shock
        shock_result = run_five_year_projection(
            **base_params,
            shock_scenario="mild_recession"
        )

        # Shock result should show lower final values
        base_final = base_result["base"][-1]
        shock_final = shock_result["base"][-1]

        assert shock_final < base_final, (
            f"Shocked ({shock_final}) should be less than base ({shock_final})"
        )

    def test_shock_scenario_in_response(self, base_params):
        """Shock scenario name should be in response."""
        result = run_five_year_projection(
            **base_params,
            shock_scenario="rate_hike"
        )

        assert result.get("shock_scenario") == "rate_hike"

    def test_invalid_shock_scenario(self, base_params):
        """An unknown scenario is an error, so nobody takes the normal projection for a shocked one."""
        with pytest.raises(ValueError):
            run_five_year_projection(**base_params, shock_scenario="nonexistent_scenario")


class TestGetProjectionScenarios:
    """Test scenario listing function."""

    def test_list_scenarios_returns_list(self):
        """Should return a list of scenarios."""
        scenarios = get_projection_scenarios()

        assert isinstance(scenarios, list)
        assert len(scenarios) > 0

    def test_scenario_structure(self):
        """Each scenario should have expected fields."""
        scenarios = get_projection_scenarios()

        for scenario in scenarios:
            assert "id" in scenario
            assert "name" in scenario
            assert "description" in scenario


class TestEdgeCases:
    """Test edge cases and error handling."""

    def test_high_volatility(self):
        """Should handle high volatility portfolios."""
        result = run_five_year_projection(
            initial_capital=100000,
            weights={"AAPL": 1.0},
            expected_return=0.05,
            risk=0.50,  # Very high volatility
            account_type="ISK",
            tax_year=2025,
            courtage_class="mini",
        )

        # Should have higher probability of loss with high vol
        assert result["probability_loss"] > 10

    def test_negative_expected_return(self):
        """Should handle negative expected returns."""
        result = run_five_year_projection(
            initial_capital=100000,
            weights={"AAPL": 1.0},
            expected_return=-0.05,  # Negative return
            risk=0.15,
            account_type="ISK",
            tax_year=2025,
            courtage_class="mini",
        )

        # Final median should be less than initial
        assert result["base"][-1] < 100000
