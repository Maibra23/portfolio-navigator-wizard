import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StressTest } from "../StressTest";

const portfolio: any = {
  source: "current",
  tickers: ["OLD", "NEW"],
  weights: { OLD: 0.6, NEW: 0.4 },
  metrics: { expected_return: -0.05, risk: 0.2, sharpe_ratio: null },
};

const metrics = {
  total_return: -0.28,
  worst_month_return: -0.2,
  max_drawdown: -0.28,
  max_drawdown_data: { is_significant: true },
  volatility_during_crisis: 0.3,
  volatility_normal_period: null,
  volatility_ratio: null,
  recovery_months: null,
  recovery_date: null,
  recovery_pattern: "Not recovered",
  recovered: false,
  recovery_needed_pct: 28,
  trajectory_projections: { conservative_months: null, moderate_months: null, aggressive_months: null, trajectory_data: [] },
  advanced_risk: { var_95: -0.1, cvar_95: -0.2, tail_risk: 2, downside_deviation: 0.05 },
};

const period = { start: "2020-02-01", end: "2020-04-30" };

async function run(scenario: any, score: number | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes("/stress-test")
      ? { scenarios: { covid19: { period, monthly_performance: [], ...scenario } }, resilience_score: score, overall_assessment: "Text", portfolio_summary: {} }
      : {},
  })));
  render(<ThemeProvider><TooltipProvider><StressTest onNext={() => {}} onPrev={() => {}} selectedPortfolio={portfolio} capital={100000} riskProfile="moderate" /></TooltipProvider></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: /run selected scenario/i }));
  await waitFor(() => expect(screen.getByText("Portfolio Resilience Score")).toBeInTheDocument());
}

afterEach(() => vi.unstubAllGlobals());

it("says that the crisis can not be shown when no holding has prices", async () => {
  await run({ metrics: null, error: "No holding has prices for this period: OLD, NEW.", missing_tickers: ["OLD", "NEW"], covered_weight: 0 }, null);

  expect(screen.getByText(/No holding has prices for this period: OLD, NEW/)).toBeInTheDocument();
  expect(screen.getByText("Not available")).toBeInTheDocument();
  expect(screen.queryByText("Max Drawdown")).not.toBeInTheDocument();
});

it("names the holdings that the figures do not cover", async () => {
  await run({ metrics, missing_tickers: ["NEW"], covered_weight: 0.6 }, 40);

  expect(screen.getByText(/NEW had no prices/)).toHaveTextContent("60.0%");
});

it("shows a missing Sharpe ratio as missing", async () => {
  await run({ metrics, missing_tickers: [], covered_weight: 1 }, 40);

  expect(screen.getByText("Risk-adjusted return").parentElement).toHaveTextContent("—");
  expect(screen.queryByText("Beta")).not.toBeInTheDocument();
});

it("says that a hypothetical scenario is built on assumptions and how the loss is made up", async () => {
  await run({ metrics, missing_tickers: [], covered_weight: 1 }, 40);
  const scenario = { scenario_type: "tech_crash", parameters: { market_decline: -0.3, duration_months: 6, recovery_rate: "moderate" },
    estimated_loss: -0.46, capital_at_risk: 46000, estimated_recovery_months: 15, sector_impact: { Technology: -0.5 },
    monte_carlo: { histogram_data: [{ return_pct: -46, frequency: 1 }], percentiles: { p5: -0.6, p50: -0.46, p95: -0.2 },
      parameters: { expected_return: -0.708, risk: 0.36, time_horizon_years: 0.5, num_simulations: 5000 } } };
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => scenario })));
  fireEvent.click(screen.getByRole("button", { name: /show detailed/i }));
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Scenarios" }), { button: 0 });
  expect(document.body.textContent).not.toContain("40% tech sector crash");
  fireEvent.click(screen.getByRole("button", { name: /run hypothetical scenario/i }));

  expect(await screen.findByText(/assumptions, not measured figures/)).toHaveTextContent(/market decline you chose plus half of the assumed sector falls/);
  expect(document.body.textContent).toMatch(/the yearly rate that gives the estimated loss/);
});

it("does not call a gain in a hypothetical scenario a loss", async () => {
  await run({ metrics, missing_tickers: [], covered_weight: 1 }, 40);
  const scenario = { scenario_type: "geopolitical", parameters: { market_decline: -0.05, duration_months: 6, recovery_rate: "moderate" },
    estimated_loss: 0.05, capital_at_risk: 0, estimated_recovery_months: 2, sector_impact: { Energy: 0.2 }, monte_carlo: null };
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => scenario })));
  fireEvent.click(screen.getByRole("button", { name: /show detailed/i }));
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Scenarios" }), { button: 0 });
  fireEvent.click(screen.getByRole("button", { name: /run hypothetical scenario/i }));

  expect((await screen.findByText("Estimated Gain")).parentElement).toHaveTextContent("5.0%");
  expect(screen.queryByText("Estimated Loss")).not.toBeInTheDocument();
  expect(screen.getByText("No loss")).toBeInTheDocument();
});

it("asks for no recovery when the portfolio is already above its old top", async () => {
  await run({ metrics: { ...metrics, recovery_needed_pct: -62.1 }, missing_tickers: [], covered_weight: 1 }, 40);

  expect(screen.getByText(/Already above/)).toBeInTheDocument();
  expect(screen.queryByText("Recovery Needed")).not.toBeInTheDocument();
});
