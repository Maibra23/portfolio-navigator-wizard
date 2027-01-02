import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { STORAGE_KEY, usePortfolioState } from "@/hooks/usePortfolioState";
import { useWizardState } from "@/hooks/useWizardState";
import { FinalizePortfolio } from "../FinalizePortfolio";
import { PortfolioComparisonTable } from "../PortfolioComparisonTable";
import { validateTab } from "@/utils/tabValidation";

const holdings = [
  { symbol: "AAA", allocation: 50 },
  { symbol: "BBB", allocation: 30 },
  { symbol: "CCC", allocation: 20 },
];

let answers: Record<string, { status?: number; body: unknown }>;
let requests: { url: string; body: any }[];

beforeEach(() => {
  localStorage.clear();
  requests = [];
  answers = { "tax/calculate": { body: { annualTax: 0, effectiveTaxRate: 0 } } };
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    requests.push({ url, body: options?.body ? JSON.parse(String(options.body)) : null });
    const key = Object.keys(answers).find((part) => url.includes(part));
    const { status = 200, body } = key ? answers[key] : { status: 404, body: { message: "Not found" } };
    return new Response(JSON.stringify(body), { status });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const page = () =>
  render(
    <ThemeProvider><TooltipProvider>
      <FinalizePortfolio onComplete={() => {}} onPrev={() => {}} capital={100000} riskProfile="moderate"
        initialSelectedStocks={holdings} initialTab="tax-cost" />
    </TooltipProvider></ThemeProvider>,
  );

const chooseAccount = (accountType: string) => {
  const { result, unmount } = renderHook(() => usePortfolioState());
  act(() => {
    result.current.updateConstructedPortfolio(holdings);
    result.current.updateTaxSettings({ accountType: accountType as "AF", courtagClass: "mini" });
  });
  unmount();
};

it("asks for no tax or projection from invented figures when the real ones are missing", async () => {
  chooseAccount("AF");
  answers["calculate-metrics"] = { status: 503, body: { message: "Price data is missing for AAA." } };
  page();

  const error = await screen.findByTestId("metrics-error", undefined, { timeout: 3000 });
  expect(error).toHaveTextContent("Price data is missing for AAA");
  expect(requests.filter((r) => r.url.includes("five-year"))).toEqual([]);
  expect(requests.filter((r) => r.url.includes("tax/calculate") && r.body.accountType === "AF")).toEqual([]);

  answers["calculate-metrics"] = {
    body: { expectedReturn: 0.02, compoundReturn: -0.05, risk: 0.3, diversificationScore: 55, sharpeRatio: -0.1,
            totalAllocation: 100, stockCount: 3, validation: { isValid: true, canProceed: true, warnings: [] } },
  };
  fireEvent.click(within(error).getByRole("button", { name: /try again/i }));

  // The simulation uses the average yearly return and the tax example the compound one
  await waitFor(() => expect(requests.find((r) => r.url.includes("five-year"))?.body).toMatchObject({ expectedReturn: 0.02, risk: 0.3 }), { timeout: 3000 });
  const af = requests.filter((r) => r.url.includes("tax/calculate") && r.body.accountType === "AF");
  expect(af.length).toBeGreaterThan(0);
  af.forEach((r) => expect(r.body.realizedGains).toBeCloseTo(-5000));
});

it("does not restore figures saved by the version that could invent them", () => {
  localStorage.setItem("wizard_flow_state", JSON.stringify({ wizardData: { portfolioMetrics: { expectedReturn: 0.12 } } }));
  localStorage.setItem("finalize_portfolio_state", JSON.stringify({ optimizedPortfolio: { current_portfolio: {} } }));
  expect(renderHook(() => useWizardState()).result.current.state.wizardData.portfolioMetrics).toBeNull();
  expect(renderHook(() => usePortfolioState()).result.current.state.optimizedPortfolio).toBeNull();
});

it("compares losing and very profitable portfolios without guessing the unit", () => {
  const portfolio = (average: number, compound: number, sharpe: number | null) => ({
    tickers: ["AAA"], weights: { AAA: 1 },
    metrics: { expected_return: average, compound_return: compound, risk: 0.2, sharpe_ratio: sharpe },
  });
  render(
    <ThemeProvider><TooltipProvider>
      <PortfolioComparisonTable tripleOptimizationResults={{
        current_portfolio: portfolio(-0.081, -0.114, null),
        weights_optimized_portfolio: { optimized_portfolio: portfolio(1.5, 1.2, 0.8) },
        market_optimized_portfolio: null,
      }} />
    </TooltipProvider></ThemeProvider>,
  );
  const row = (name: RegExp) => screen.getAllByRole("row", { name })[0];
  const main = row(/Yearly return \(compound\)/);
  expect(main).toHaveTextContent("−11.4%");
  expect(main).toHaveTextContent("120.0%");
  expect(main).toHaveTextContent("+131.4%");
  expect(row(/Average yearly return/)).toHaveTextContent("−8.1%");
  // An unknown ratio is a dash and gives no difference
  expect(row(/Sharpe/)).toHaveTextContent(/—.*0\.80$/);
});

it("says when the compared portfolios are measured over different periods", () => {
  const figures = (data_points: number) => ({ expected_return: 0.1, compound_return: 0.08, risk: 0.2, sharpe_ratio: 0.3, data_points });
  const optimized = (months: number) => ({ optimized_portfolio: { tickers: ["A"], weights: { A: 1 }, metrics: figures(months) } });
  const table = (market: number) => <ThemeProvider><TooltipProvider><PortfolioComparisonTable tripleOptimizationResults={{
    current_portfolio: { tickers: ["A"], weights: { A: 1 }, metrics: figures(238) },
    weights_optimized_portfolio: optimized(238), market_optimized_portfolio: optimized(market) }} /></TooltipProvider></ThemeProvider>;

  const { rerender, container } = render(table(59));
  expect(container).toHaveTextContent("19.8 years");
  expect(container).toHaveTextContent("4.9 years");
  expect(container).toHaveTextContent(/measured over different periods/);

  rerender(table(238));
  expect(container).not.toHaveTextContent(/measured over different periods/);
});

const market = {
  source: "market" as const,
  tickers: ["M1", "M2", "M3", "M4", "M5", "M6"],
  weights: { M1: 0.3, M2: 0.2, M3: 0.2, M4: 0.1, M5: 0.1, M6: 0.1 },
  metrics: null,
};
const builder = (chosen: any, stocks = holdings) =>
  render(
    <ThemeProvider><TooltipProvider>
      <FinalizePortfolio onComplete={() => {}} onPrev={() => {}} capital={100000} riskProfile="moderate"
        initialSelectedStocks={stocks} initialSelectedPortfolio={chosen} />
    </TooltipProvider></ThemeProvider>,
  );
const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");

it("builds the final report on the portfolio that was chosen in the optimization step", async () => {
  builder(market);
  await waitFor(() => expect(saved().constructedPortfolio.map((s: any) => s.symbol)).toEqual(market.tickers));
  expect(saved().constructedPortfolio[0].allocation).toBeCloseTo(30);
  // Six holdings came from the app itself, so the limit of four must not stop them
  expect(screen.queryByText(/Maximum 4 stocks/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Confirm Portfolio/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /Continue to Optimiz/ })).toBeEnabled());
});

it("replaces an earlier portfolio when another one is chosen, and keeps own changes otherwise", async () => {
  const first = builder(null);
  await waitFor(() => expect(saved().constructedPortfolio.map((s: any) => s.symbol)).toEqual(["AAA", "BBB", "CCC"]));
  first.unmount();

  const { result, unmount } = renderHook(() => usePortfolioState());
  act(() => {
    result.current.updateConstructedPortfolio([...holdings.slice(0, 2), { symbol: "OWN", allocation: 20 }]);
    result.current.updateOptimizedPortfolio({ made: "for the first portfolio" });
  });
  unmount();
  const again = builder(null);
  await waitFor(() => expect(saved().constructedPortfolio[2].symbol).toBe("OWN"));
  again.unmount();

  builder(market);
  await waitFor(() => expect(saved().constructedPortfolio.map((s: any) => s.symbol)).toEqual(market.tickers));
  expect(saved().optimizedPortfolio).toBeNull();
});

it("holds exactly the weights of the latest choice when the user goes back and chooses again", async () => {
  const weights = { source: "weights" as const, tickers: ["AAA", "BBB", "CCC"], metrics: null,
    weights: { AAA: 0.123456, BBB: 0.345678, CCC: 0.530866 } };
  const sameSharesOtherWeights = { ...weights, source: "current" as const, weights: { AAA: 0.5, BBB: 0.3, CCC: 0.2 } };
  for (const chosen of [market, weights, sameSharesOtherWeights, market]) {
    requests = [];
    const view = builder(chosen);
    await waitFor(() => expect(saved().constructedPortfolio).toHaveLength(chosen.tickers.length));
    for (const { symbol, allocation } of saved().constructedPortfolio)
      expect(allocation / 100).toBeCloseTo((chosen.weights as Record<string, number>)[symbol], 10);
    // The return and risk on the page are asked for with the same portfolio
    await waitFor(() => expect(requests.filter((r) => r.url.includes("calculate-metrics")).length).toBeGreaterThan(0));
    const asked = JSON.stringify(requests.filter((r) => r.url.includes("calculate-metrics")).pop()!.body);
    for (const symbol of chosen.tickers) expect(asked).toContain(`"${symbol}"`);
    view.unmount();
  }
});

it.each(["About 30% is in shares you already hold.", undefined])(
  "says how the market portfolio was put together when a portfolio is optimized again (note: %s)", async (caution) => {
    const optimized = {
      optimized_portfolio: {
        tickers: ["AAA"], weights: { AAA: 1 }, caution,
        metrics: { expected_return: 0.1, compound_return: 0.08, risk: 0.2, sharpe_ratio: 0.3, data_points: 120 },
      },
      efficient_frontier: [], inefficient_frontier: [], random_portfolios: [],
    };
    answers["optimization/triple"] = {
      body: {
        current_portfolio: optimized.optimized_portfolio, weights_optimized_portfolio: optimized,
        market_optimized_portfolio: optimized, optimization_metadata: { recommendation: "weights" },
      },
    };
    render(
      <ThemeProvider><TooltipProvider>
        <FinalizePortfolio onComplete={() => {}} onPrev={() => {}} capital={100000} riskProfile="moderate"
          initialSelectedStocks={holdings} initialTab="optimize" />
      </TooltipProvider></ThemeProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Run Optimization" }));

    await screen.findAllByRole("row", { name: /Yearly return .compound./ });
    const note = screen.queryByTestId("market-portfolio-caution");
    if (caution) expect(note).toHaveTextContent(`About the market portfolio: ${caution}`);
    // Nothing is made up when the backend sent no note
    else expect(note).not.toBeInTheDocument();
  },
);

it("shows no fixed number of available shares", async () => {
  answers["ticker-universe"] = { body: { selectable_count: 1270 } };
  const { container } = builder(market);
  await waitFor(() => expect(container).toHaveTextContent(/1[,.  ]?270/));
  expect(container).not.toHaveTextContent(/1,432/);
});

it("does not list a share that the optimizer gave no money", async () => {
  builder({ ...market, source: "weights", tickers: ["M1", "M2", "M3", "M4"], weights: { M1: 0.5, M2: 0, M3: 0.3, M4: 0.2 } });
  await waitFor(() => expect(saved().constructedPortfolio.map((s: any) => s.symbol)).toEqual(["M1", "M3", "M4"]));
  expect(saved().startedFrom.holdings).toBe(3);
});

it("lets the user go on after picking a larger portfolio on the final step itself", () => {
  const { result } = renderHook(() => usePortfolioState());
  const eight = Array.from({ length: 8 }, (_, i) => ({ symbol: `M${i}`, allocation: 12.5 }));
  act(() => result.current.startFrom("own", holdings));
  act(() => result.current.updateConstructedPortfolio(eight, true));
  expect(validateTab("builder", result.current.state)).toMatchObject({ isValid: true, errors: [] });
  expect(result.current.state.startedFrom?.key).toBe("own");

  // The limit of four still holds for shares the user adds to an own portfolio
  act(() => result.current.startFrom("own again", holdings));
  act(() => result.current.updateConstructedPortfolio(eight));
  expect(validateTab("builder", result.current.state).isValid).toBe(false);
});
