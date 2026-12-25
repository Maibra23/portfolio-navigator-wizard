export interface Allocation {
  symbol: string;
  allocation: number;
  name?: string;
  sector?: string;
  assetType?: "stock" | "bond" | "etf";
}

/** Figures calculated by the server from real prices. All rates are fractions: -0.05 is minus 5 %. */
export interface PortfolioMetrics {
  /** Average yearly return, used for optimization and simulation */
  expectedReturn: number;
  /** Compound yearly return: what the money really did per year. The main figure shown. */
  compoundReturn: number;
  risk: number;
  diversificationScore: number;
  /** null when the risk is zero or the ratio is unknown */
  sharpeRatio: number | null;
}

export interface PortfolioRecommendation {
  name: string;
  description: string;
  allocations: Allocation[];
  expectedReturn: number;
  compoundReturn: number;
  risk: number;
  diversificationScore: number;
  strategy?: string;
}

/** The same figures as the optimization endpoints name them */
export interface PortfolioFigures {
  /** Average yearly return */
  expected_return: number;
  /** Compound yearly return */
  compound_return: number;
  risk: number;
  /** null when the ratio is unknown */
  sharpe_ratio: number | null;
  /** The number of months the figures are measured over */
  data_points?: number;
}

// Same levels as utils/return_metrics.py on the server. They only decide when a warning is shown.
const UNUSUAL_RETURN = 0.5;
const UNUSUAL_SHARPE = 2.5;

export const isUnusuallyHigh = (figures: Partial<PortfolioFigures>): boolean =>
  figures.expected_return > UNUSUAL_RETURN ||
  figures.compound_return > UNUSUAL_RETURN ||
  figures.sharpe_ratio > UNUSUAL_SHARPE;

/** The portfolio that one step hands to the next */
export interface SelectedPortfolioData {
  source: "current" | "weights" | "market";
  tickers: string[];
  weights: Record<string, number>;
  /** null when the figures could not be calculated */
  metrics: PortfolioFigures | null;
}

export interface MetricsAnswer {
  metrics: PortfolioMetrics;
  validation: { isValid: boolean; canProceed: boolean; warnings: string[] };
  totalAllocation: number;
  stockCount: number;
}

export const isFigure = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const REQUIRED = ["expectedReturn", "compoundReturn", "risk", "diversificationScore"] as const;

/** Raises when a figure is missing, so that no typed in value can take its place. */
export function requireFigures(data: Record<string, unknown>) {
  if (REQUIRED.some((key) => !isFigure(data[key]))) {
    throw new Error("The server did not return complete figures for this portfolio.");
  }
}

/** The explanation in an error answer. The server sends it as message or detail. */
export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.json();
    const text = data.message ?? data.detail;
    return typeof text === "string" && text ? text : fallback;
  } catch {
    return fallback;
  }
}

/** Real figures for these weights, or an error that says why there are none. */
export async function fetchPortfolioMetrics(
  allocations: Allocation[],
  riskProfile: string,
  signal?: AbortSignal,
): Promise<MetricsAnswer> {
  const response = await fetch("/api/v1/portfolio/calculate-metrics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ allocations, riskProfile }),
    signal,
  });
  if (!response.ok) {
    throw new Error(await readApiError(response, "The portfolio figures could not be calculated."));
  }
  const data = await response.json();
  requireFigures(data);
  return {
    metrics: {
      expectedReturn: data.expectedReturn,
      compoundReturn: data.compoundReturn,
      risk: data.risk,
      diversificationScore: data.diversificationScore,
      sharpeRatio: isFigure(data.sharpeRatio) ? data.sharpeRatio : null,
    },
    validation: data.validation,
    totalAllocation: data.totalAllocation,
    stockCount: data.stockCount,
  };
}

/** Portfolios from the server. Raises when the list is empty or a figure is missing. */
export async function readRecommendations(response: Response, strategy?: string): Promise<PortfolioRecommendation[]> {
  if (!response.ok) {
    throw new Error(await readApiError(response, "The portfolios could not be loaded."));
  }
  const list = await response.json();
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("No portfolios with real figures are available right now.");
  }
  return list.map((item, index) => {
    requireFigures(item);
    return {
      name: item.name || `Portfolio ${index + 1}`,
      description: item.description || "",
      allocations: (item.portfolio ?? []).map((a: Allocation) => ({
        ...a,
        allocation: Math.round(a.allocation * 100) / 100,
      })),
      expectedReturn: item.expectedReturn,
      compoundReturn: item.compoundReturn,
      risk: item.risk,
      diversificationScore: item.diversificationScore,
      ...(strategy ? { strategy: item.strategy || strategy } : {}),
    };
  });
}

export const sameAllocations = (a: Allocation[], b: Allocation[]) =>
  a.length === b.length &&
  a.every((x) => b.some((y) => y.symbol === x.symbol && Math.abs(y.allocation - x.allocation) < 0.01));

export const returnTone = (value: number): "gain" | "loss" | "default" =>
  value > 0 ? "gain" : value < 0 ? "loss" : "default";
