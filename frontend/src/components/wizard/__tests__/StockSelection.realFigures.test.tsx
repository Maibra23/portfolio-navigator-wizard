import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { StockSelection } from "../StockSelection";

const holdings = [
  { symbol: "AAA", allocation: 50 },
  { symbol: "BBB", allocation: 30 },
  { symbol: "CCC", allocation: 20 },
];
const losing = {
  name: "Losing portfolio",
  description: "Text",
  portfolio: holdings,
  expectedReturn: -0.081,
  compoundReturn: -0.114,
  risk: 0.2,
  diversificationScore: 61,
};
const unavailable = { status: 503, body: { code: 503, message: "Price data is missing for AAA." } };

type Answer = { status?: number; body: unknown };
let answers: Record<string, Answer>;
let metricRequests: any[];

function Page({ start = [] as any[] }) {
  const [stocks, setStocks] = useState<any[]>(start);
  return (
    <ThemeProvider>
      <TooltipProvider>
        <button onClick={() => setStocks([{ symbol: "AAA", allocation: 20 }, { symbol: "BBB", allocation: 30 }, { symbol: "CCC", allocation: 50 }])}>
          change weights
        </button>
        <StockSelection onNext={() => {}} onPrev={() => {}} onStocksUpdate={setStocks} selectedStocks={stocks} riskProfile="moderate" capital={100000} />
      </TooltipProvider>
    </ThemeProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  answers = {};
  metricRequests = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes("calculate-metrics")) metricRequests.push(JSON.parse(String(options?.body)));
    const key = Object.keys(answers).find((part) => url.includes(part));
    const { status = 200, body } = key ? answers[key] : { status: 404, body: { message: "Not found" } };
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

it("shows an error and a button instead of invented portfolios, and loads the real ones on retry", async () => {
  answers["recommendations/moderate"] = unavailable;
  render(<Page start={holdings} />);

  expect(await screen.findByText(/Price data is missing for AAA/)).toBeInTheDocument();
  expect(screen.queryByText("Use This Portfolio")).not.toBeInTheDocument();

  answers["recommendations/moderate"] = { body: [losing] };
  fireEvent.click(within(screen.getByTestId("recommendations-error")).getByRole("button", { name: /try again/i }));

  expect(await screen.findByText("Losing portfolio")).toBeInTheDocument();
});

it("shows a losing portfolio with its real loss, compound return first", async () => {
  answers["recommendations/moderate"] = { body: [losing] };
  render(<Page start={holdings} />);

  const card = (await screen.findByText("Use This Portfolio")).closest(".relative") as HTMLElement;
  expect(within(card).getByText("−11.4%")).toHaveClass("text-loss");
  expect(within(card).getByText(/Average yearly return −8.1%/)).toBeInTheDocument();
});

it("refuses a portfolio whose figures are missing", async () => {
  answers["recommendations/moderate"] = { body: [{ ...losing, compoundReturn: null }] };
  render(<Page start={holdings} />);

  expect(await screen.findByTestId("recommendations-error")).toBeInTheDocument();
  expect(screen.queryByText("Losing portfolio")).not.toBeInTheDocument();
});

it("calculates new figures when the weights of a chosen portfolio change", async () => {
  answers["recommendations/moderate"] = { body: [losing] };
  answers["calculate-metrics"] = unavailable;
  render(<Page start={holdings} />);
  fireEvent.click(await screen.findByText("Use This Portfolio"));
  const panel = () => screen.getByTestId("portfolio-performance");
  await waitFor(() => expect(panel()).toHaveTextContent("−11.4%"));

  fireEvent.click(screen.getByText("change weights"));

  // No figures of the old portfolio, no estimate: an error and a button
  await waitFor(() => expect(panel()).toHaveTextContent("Price data is missing for AAA"), { timeout: 3000 });
  expect(panel()).not.toHaveTextContent("%");

  answers["calculate-metrics"] = {
    body: { expectedReturn: 0.05, compoundReturn: 0.031, risk: 0.18, diversificationScore: 55, sharpeRatio: 0.07,
            totalAllocation: 100, stockCount: 3, validation: { isValid: true, canProceed: true, warnings: [] } },
  };
  fireEvent.click(within(panel()).getByRole("button", { name: /try again/i }));
  await waitFor(() => expect(panel()).toHaveTextContent("3.1%"));
  expect(metricRequests.at(-1).allocations[2]).toEqual({ symbol: "CCC", allocation: 50 });
});

it("says when a recommended portfolio has a higher risk than the profile allows", async () => {
  answers["recommendations/moderate"] = { body: [{ ...losing, risk: 0.41 }, { ...losing, name: "Calm portfolio", risk: 0.2 }] };
  render(<Page start={holdings} />);

  await screen.findByText("Calm portfolio");
  expect(screen.getAllByText(/above the limit of 32 % for your profile/)).toHaveLength(1);
});
