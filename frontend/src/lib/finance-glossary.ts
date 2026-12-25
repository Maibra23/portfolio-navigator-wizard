/**
 * Plain-language definitions for finance terms used in the wizard.
 * Used by FinanceTooltip to help non-finance users understand metrics and concepts.
 */

export const FINANCE_GLOSSARY: Record<string, { title: string; description: string }> = {
  sharpe_ratio: {
    title: "Sharpe Ratio",
    description:
      "How much extra return you get per unit of risk. Higher is better. Values above 1 are good, above 2 are excellent.",
  },
  efficient_frontier: {
    title: "Efficient Frontier",
    description:
      "The best possible mix of risk and return. Portfolios on this line give you the highest return for a given level of risk.",
  },
  monte_carlo: {
    title: "Monte Carlo simulation",
    description:
      "A way to test your portfolio by running thousands of random market scenarios. It shows a range of possible outcomes, not a single prediction.",
  },
  volatility: {
    title: "Volatility",
    description:
      "How much your investment value tends to swing up and down. Higher volatility means bigger swings; lower means more stable.",
  },
  volatility_tolerance: {
    title: "Volatility tolerance",
    description:
      "How comfortable you are with your portfolio value going up and down in the short term.",
  },
  mvo: {
    title: "Mean-Variance Optimization (MVO)",
    description:
      "A method to find the best mix of investments that balances the average return with the amount of risk you are willing to take.",
  },
  sortino_ratio: {
    title: "Sortino Ratio",
    description:
      "Like Sharpe ratio but only counts downside risk (losses). It measures how well your portfolio rewards you for the risk of losing money.",
  },
  drawdown: {
    title: "Drawdown",
    description:
      "How much your portfolio drops from its peak during a bad period. A 20% drawdown means your portfolio fell 20% from its highest point.",
  },
  max_drawdown: {
    title: "Maximum Drawdown",
    description:
      "The largest peak-to-trough drop your portfolio has had (or could have in simulations). It shows the worst decline in value.",
  },
  expected_return: {
    title: "Average yearly return",
    description:
      "The average of the monthly returns, turned into a yearly rate. It is used for optimization and simulation, and it is always at least as high as the compound return. Not a guarantee.",
  },
  compound_return: {
    title: "Compound yearly return",
    description:
      "What the money really did per year. Example: plus 50 % and then minus 40 % averages to plus 5 %, but 100 kr has become 90 kr. The compound return shows that loss.",
  },
  risk_adjusted_return: {
    title: "Risk-adjusted return",
    description:
      "Return compared to how much risk you took. A portfolio with higher risk-adjusted return gives you more reward for the risk you accept.",
  },
  diversification: {
    title: "Diversification",
    description:
      "Spreading your money across different investments so that if one does poorly, others may do better. It can reduce overall risk.",
  },
  correlation: {
    title: "Correlation",
    description:
      "How two investments tend to move together. Low or negative correlation helps diversification; high correlation means they move in sync.",
  },
  var: {
    title: "Value at Risk (VaR)",
    description:
      "Under normal conditions, the most you could expect to lose in a given period (e.g. 95% of the time you won't lose more than X%).",
  },
  cvar: {
    title: "Conditional VaR (CVaR)",
    description:
      "When things go badly, how bad can it get on average? CVaR looks at the worst outcomes beyond the VaR threshold.",
  },
  beta: {
    title: "Beta",
    description:
      "How much your portfolio tends to move with the overall market. Beta of 1 means it moves with the market; above 1 means more volatile.",
  },
  tail_risk: {
    title: "Tail risk",
    description:
      "The risk of rare but very bad events (like sharp market crashes). It's the chance of extreme losses.",
  },
  recovery_time: {
    title: "Recovery time",
    description:
      "How long it typically took (or might take) for your portfolio to bounce back to its previous peak after a drop.",
  },
  isk: {
    title: "ISK (Investeringssparkonto)",
    description:
      "Investment savings account. Taxed with schablonbeskattning: a fixed tax on the account's capital value (using a statutory rate, schablonränta), not on actual gains. Simple and predictable; no need to track individual transactions.",
  },
  kf: {
    title: "KF (Kapitalförsäkring)",
    description:
      "Capital insurance. Taxed the same way as ISK (schablonbeskattning). Difference: life insurance wrapper — beneficiaries can receive the portfolio outside the estate. Suited for inheritance and estate planning.",
  },
  af: {
    title: "AF (Aktie- och Fondkonto)",
    description:
      "Stock and fund account. Traditional capital gains tax: 30% on realized gains (when you sell) and on dividends. No tax on unrealized gains. Requires transaction tracking; good for buy-and-hold with few trades.",
  },
  schablonbeskattning: {
    title: "Schablonbeskattning",
    description:
      "(Swedish) Standard or imputed tax on capital. Used for ISK and KF: tax is calculated from the account's capital value and a statutory rate (schablonränta), not from actual gains. Part of the capital may be tax-free (frikort).",
  },
};

export type FinanceGlossaryKey = keyof typeof FINANCE_GLOSSARY;

export function getGlossaryEntry(key: string): { title: string; description: string } | undefined {
  return FINANCE_GLOSSARY[key as FinanceGlossaryKey];
}
