import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { usePortfolioState } from "@/hooks/usePortfolioState";
import { useWizardState } from "@/hooks/useWizardState";
import { FinalizePortfolio } from "../FinalizePortfolio";
import { PortfolioComparisonTable } from "../PortfolioComparisonTable";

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
