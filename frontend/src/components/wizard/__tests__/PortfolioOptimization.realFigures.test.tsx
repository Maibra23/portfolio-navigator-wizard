import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { PortfolioOptimization } from "../PortfolioOptimization";

const holdings = [
  { symbol: "AAA", allocation: 50 },
  { symbol: "BBB", allocation: 30 },
  { symbol: "CCC", allocation: 20 },
];
const metrics = { expected_return: -0.081, compound_return: -0.114, risk: 0.2, sharpe_ratio: null };
const optimized = {
  optimized_portfolio: {
    tickers: ["AAA", "BBB"], weights: { AAA: 0.6, BBB: 0.4 }, weights_list: [0.6, 0.4],
    metrics: { expected_return: 1.5, compound_return: 1.2, risk: 0.3, sharpe_ratio: 0.8 },
  },
  efficient_frontier: [], inefficient_frontier: [], random_portfolios: [], metadata: { risk_free_rate: 0.038 },
};

let answers: Record<string, { status?: number; body: unknown }>;
beforeEach(() => {
  answers = {};
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = Object.keys(answers).find((part) => url.includes(part));
    const { status = 200, body } = key ? answers[key] : { status: 404, body: { message: "Not found" } };
    return new Response(JSON.stringify(body), { status });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const page = (onPortfolioSelection = vi.fn()) => {
  render(
    <ThemeProvider><TooltipProvider>
      <PortfolioOptimization onNext={() => {}} onPrev={() => {}} selectedStocks={holdings} riskProfile="moderate"
        capital={100000} onPortfolioSelection={onPortfolioSelection} />
    </TooltipProvider></ThemeProvider>,
  );
  return onPortfolioSelection;
};

it("says that the figures are missing and offers to try again", async () => {
  answers["calculate-metrics"] = { status: 503, body: { message: "Price data is missing for AAA." } };
  page();
  const error = await screen.findByTestId("metrics-error", undefined, { timeout: 3000 });
  expect(error).toHaveTextContent("Price data is missing for AAA");
  expect(within(error).getByRole("button", { name: /try again/i })).toBeInTheDocument();
});

it("shows and passes on the real loss of the current portfolio", async () => {
  answers["optimization/triple"] = {
    body: {
      current_portfolio: { tickers: ["AAA", "BBB", "CCC"], weights: { AAA: 0.5, BBB: 0.3, CCC: 0.2 }, metrics },
      weights_optimized_portfolio: optimized, market_optimized_portfolio: null, comparison: {},
      optimization_metadata: { recommendation: "current" },
    },
  };
  const selected = page();
  fireEvent.click(await screen.findByRole("button", { name: /^optimize/i }));

  const row = await screen.findByRole("row", { name: /Yearly return \(compound\)/ }, { timeout: 3000 });
  expect(row).toHaveTextContent("−11.4%");
  expect(row).toHaveTextContent("120.0%");

  fireEvent.click(screen.getByRole("button", { name: "Select Current" }));
  fireEvent.click(screen.getByRole("button", { name: /^continue/i }));
  await waitFor(() => expect(selected).toHaveBeenCalled());
  expect(selected.mock.calls.at(-1)[0].metrics).toEqual({
    expected_return: -0.081, compound_return: -0.114, risk: 0.2, sharpe_ratio: null,
  });
});

it.each([[0.41, true], [0.3, false]])("explains an optimized portfolio with risk %s against the limit of the profile", async (risk, explained) => {
  const risky = {
    ...optimized,
    optimized_portfolio: { ...optimized.optimized_portfolio, metrics: { ...optimized.optimized_portfolio.metrics, risk } },
    random_portfolios: [{ risk: 0.2, return: 0.1, weights: {}, sharpe_ratio: 0.3 }],
  };
  answers["optimization/triple"] = {
    body: {
      current_portfolio: { tickers: ["AAA", "BBB", "CCC"], weights: { AAA: 0.5, BBB: 0.3, CCC: 0.2 }, metrics },
      weights_optimized_portfolio: risky, market_optimized_portfolio: risky, comparison: {},
      optimization_metadata: { recommendation: "current" },
    },
  };
  page();
  fireEvent.click(await screen.findByRole("button", { name: /^optimize/i }));

  const text = await screen.findByText(/Maximum risk 32%/, undefined, { timeout: 3000 });
  expect(/above the limit/.test(text.textContent ?? "")).toBe(explained);
});

it.each([[120, false], [37, true]])("says how the market portfolio was put together, over %i months", async (sharedMonths, short) => {
  answers["optimization/triple"] = {
    body: {
      current_portfolio: { tickers: ["AAA", "BBB", "CCC"], weights: { AAA: 0.5, BBB: 0.3, CCC: 0.2 }, metrics },
      weights_optimized_portfolio: optimized,
      market_optimized_portfolio: {
        ...optimized, optimized_portfolio: { ...optimized.optimized_portfolio, caution: "About 30% is in shares you already hold." },
      },
      comparison: {},
      optimization_metadata: { recommendation: "market", comparedOverSharedMonths: true, sharedMonths },
    },
  };
  page();
  fireEvent.click(await screen.findByRole("button", { name: /^optimize/i }));

  const note = await screen.findByTestId("market-portfolio-caution", undefined, { timeout: 3000 });
  expect(note).toHaveTextContent("About the portfolio suggested here: About 30% is in shares you already hold.");
  expect(note).toHaveTextContent(`compared over the ${sharedMonths} months they all share`);
  expect(/a short period/.test(note.textContent ?? "")).toBe(short);
});

it("stops waiting and says so when the reply stops halfway", async () => {
  const normal = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (!url.includes("optimization/triple")) return normal(url, options);
    const body = new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"current_portfolio":'));
        options?.signal?.addEventListener("abort", () => stream.error(new DOMException("aborted", "AbortError")));
      },
    });
    return new Response(body);
  }));
  const wait = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) => wait(run, ms === 60000 ? 50 : ms));
  page();
  fireEvent.click(await screen.findByRole("button", { name: /^optimize/i }));

  expect((await screen.findAllByText(/timed out after 60 seconds/, undefined, { timeout: 3000 })).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: /^optimize/i })).toBeEnabled();
});
