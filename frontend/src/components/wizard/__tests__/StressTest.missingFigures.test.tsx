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
