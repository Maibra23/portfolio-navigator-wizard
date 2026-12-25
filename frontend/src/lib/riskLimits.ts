/**
 * The highest yearly risk (volatility) for each risk profile. The optimizer uses the
 * same limits, in backend/utils/risk_profile_config.py. A test compares the two lists.
 */
const MAX_RISK: Record<string, number> = {
  "very-conservative": 0.18,
  conservative: 0.25,
  moderate: 0.32,
  aggressive: 0.5,
  "very-aggressive": 0.65,
};

export const maxRiskFor = (riskProfile: string | null | undefined): number =>
  MAX_RISK[riskProfile ?? "moderate"] ?? MAX_RISK.moderate;
