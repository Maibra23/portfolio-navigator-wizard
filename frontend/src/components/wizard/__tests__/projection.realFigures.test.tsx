/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Step 7: the projection names the average return, measures growth from the invested amount,
 * and an old projection never follows into the report.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FiveYearProjectionChart } from "../FiveYearProjectionChart";
import { MonteCarloCard, PerformanceSummaryCard, QualityScoreCard } from "../FinalAnalysisComponents";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { TooltipProvider } from "@/components/ui/tooltip";

const CAPITAL = 100000;
/** 61 months where every band ends at `final` times its own factor */
const answerFor = (final: number) => {
  const path = (factor: number) => Array.from({ length: 61 }, (_, i) => 99000 + ((final * factor - 99000) * i) / 60);
  return {
    years: [0, 1, 2, 3, 4, 5], optimistic: [], base: [], pessimistic: [],
    confidence_bands: { p5: path(0.5), p10: path(0.6), p25: path(0.8), p50: path(1), p75: path(1.2), p90: path(1.4), p95: path(1.5) },
    monthly_points: Array.from({ length: 61 }, (_, i) => i / 12),
    probability_loss: 50.4, probability_loss_20pct: 0.2, statistics: { mean_final: final, median_final: final, p5_final: final / 2, p95_final: final * 1.5 },
    tax_assumption: "", parameters: { num_simulations: 12345 },
  };
};

let answers: Array<() => Promise<Response>>;
let scenarios: () => Promise<Response>;
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
beforeEach(() => {
  scenarios = async () => reply({ scenarios: [] });
  vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("shock-scenarios") ? scenarios() : answers.shift()!())));
});
afterEach(() => vi.unstubAllGlobals());

const weights = { AAA: 1 };
const chart = (risk: number, onChange?: (projection: Record<string, unknown> | null) => void) => (
  <ThemeProvider><TooltipProvider>
    <FiveYearProjectionChart weights={weights} capital={CAPITAL} accountType="ISK" taxYear={2026} courtageClass="mini"
      expectedReturn={0.08} risk={risk} onProjectionChange={onChange} />
  </TooltipProvider></ThemeProvider>
);
const text = () => document.body.textContent ?? "";

it("shows a loss when the outcome is below the amount invested", async () => {
  // The path starts at 99 000 after the buying cost and ends at 99 500: still a loss of 0.5 %
  answers = [async () => reply(answerFor(99500))];
  render(chart(0.2));
  await screen.findByText(/Median \(50th\)/);
  expect(text()).toContain("\u22120.5%");
  expect(text()).not.toContain("+0.5%");
});

it("calls the return in the simulation the average yearly return", async () => {
  answers = [async () => reply(answerFor(120000))];
  render(chart(0.2));
  await screen.findByText(/Median \(50th\)/);
  expect(text()).toMatch(/average yearly return of 8\.0%/);
  expect(text()).not.toMatch(/expected return|worst case/i);
});

it("states the number of simulated paths that was really used", async () => {
  answers = [async () => reply(answerFor(120000))];
  render(chart(0.2));
  await screen.findByText(/Median \(50th\)/);
  expect(text()).toMatch(/12,345 paths/);
  expect(text()).not.toMatch(/5,000/);
});

it("shows an error instead of zeros when a part of the answer is missing", async () => {
  const broken = answerFor(120000);
  broken.confidence_bands.p75 = broken.confidence_bands.p75.slice(0, 10);
  answers = [async () => reply(broken)];
  render(chart(0.2));
  expect(await screen.findByText(/projection is incomplete/i)).toBeInTheDocument();
});

it("shows an error and does not crash when the number of paths is missing", async () => {
  const { parameters: _left, ...broken } = answerFor(120000);
  answers = [async () => reply(broken)];
  render(chart(0.2));
  expect(await screen.findByText(/projection is incomplete/i)).toBeInTheDocument();
});

it("removes the old projection from the report when the new one fails", async () => {
  answers = [async () => reply(answerFor(120000)), async () => reply({ detail: "No figures" }, 400)];
  const onChange = vi.fn();
  const { rerender } = render(chart(0.2, onChange));
  await waitFor(() => expect(onChange.mock.lastCall?.[0]).toMatchObject({ probability_loss: 50.4 }));
  rerender(chart(0.3, onChange));
  await screen.findByText("No figures");
  expect(onChange.mock.lastCall?.[0]).toBeNull();
});

it("ignores a late answer that belongs to an earlier portfolio", async () => {
  let late: (r: Response) => void = () => {};
  answers = [() => new Promise<Response>((resolve) => { late = resolve; }), async () => reply(answerFor(120000))];
  const { rerender } = render(chart(0.2));
  rerender(chart(0.3));
  await screen.findByText(/Median \(50th\)/);
  await act(async () => late(reply(answerFor(300000))));
  expect(text()).toMatch(/120\s000/);
  expect(text()).not.toMatch(/300\s000/);
});

it("calls a chosen stress scenario an assumption", async () => {
  Element.prototype.scrollIntoView = () => {};
  answers = [async () => reply(answerFor(120000)), async () => reply(answerFor(90000))];
  scenarios = async () => reply({ scenarios: [{ id: "rate_hike", name: "Rate hike", description: "Higher rates", duration_months: 12, severity: "moderate", return_impact: "-8%" }] });
  render(chart(0.2));
  fireEvent.keyDown(await screen.findByRole("combobox"), { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "Rate hike" }), { key: "Enter" });
  expect(await screen.findByText(/This scenario is an assumption, not a measured event or a forecast/)).toBeInTheDocument();
});

it("says so when the stress scenarios can not be loaded", async () => {
  answers = [async () => reply(answerFor(120000))];
  scenarios = async () => reply({ detail: "down" }, 500);
  render(chart(0.2));
  expect(await screen.findByText(/stress scenarios could not be loaded/i)).toBeInTheDocument();
});

it("does not show a simulation without its loss probabilities as if the risk were zero", () => {
  const complete = { percentiles: { p5: -0.2, p25: -0.05, p50: 0.04, p75: 0.14, p95: 0.3 }, histogram_data: [],
    probability_positive: 61, probability_loss_thresholds: { loss_10pct: 17, loss_20pct: 5 },
    parameters: { expected_return: 0.06, risk: 0.15, num_simulations: 10000, time_horizon_years: 1 } } as any;
  const card = (simulation: any) => (
    <ThemeProvider><TooltipProvider>
      <MonteCarloCard monteCarloData={{ current: simulation, weights: simulation }} selectedPortfolio="current" capital={CAPITAL} isTriple={false} />
    </TooltipProvider></ThemeProvider>
  );
  const { rerender } = render(card(complete));
  expect(text()).toContain("average yearly return 6.0%");
  expect(text()).toContain("17.0%");
  rerender(card({ ...complete, probability_loss_thresholds: undefined }));
  expect(text()).toMatch(/simulation could not be calculated/i);
});

it("says beside the figures that returns are measured in US dollars", async () => {
  answers = [async () => reply(answerFor(120000))];
  render(chart(0.2));
  await screen.findByText(/Median \(50th\)/);
  expect(text()).toMatch(/measured in US dollars/);
});

it("shows a missing part of the quality score as missing, not as zero", () => {
  const part = (score: number) => ({ score });
  const quality = { composite_score: 55, rating: "Fair", factor_breakdown: {
    risk_profile_compliance: part(80), diversification: part(60), consistency: part(0) } } as any;
  render(<ThemeProvider><TooltipProvider>
    <QualityScoreCard qualityData={{ current: quality }} selectedPortfolio="current" isTriple={false} />
  </TooltipProvider></ThemeProvider>);
  expect(text()).toContain("80/100");
  expect(text().match(/(?<!\d)0\/100/g)).toHaveLength(1); // consistency really is zero
  expect(text()).toContain("missing");
});

it("shows the loss of the portfolio, not a difference of zero with itself", () => {
  const metrics = { expected_return: -0.043, compound_return: -0.053, risk: 0.145, sharpe_ratio: -0.56 };
  render(<TooltipProvider>
    <PerformanceSummaryCard tripleOptimizationResults={{ current_portfolio: { metrics } } as any} selectedPortfolio="current" riskProfile="moderate" />
  </TooltipProvider>);
  expect(text()).toContain("−5.3%");
  expect(text()).toContain("14.5%");
  expect(text()).not.toMatch(/(^|[^0-9.])0\.0%/);
});
