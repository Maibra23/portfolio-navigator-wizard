import React, { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import {
  Tooltip as UITooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme } from "@/utils/chartThemes";
import { getRechartsTooltipProps } from "@/utils/rechartsTooltipConfig";
import { LandscapeHint } from "@/components/ui/landscape-hint";

interface TwoDimensionalMapProps {
  mptScore: number;
  prospectScore: number;
  isGamifiedPath?: boolean;
  /** Render only the chart (no explanation card) */
  chartOnly?: boolean;
  className?: string;
}

// Quadrant explanations (show on click/hover) - exported for use in ResultsPage
export const QUADRANT_EXPLANATIONS = {
  "high-high": {
    title: "Fully Risk-Seeking",
    explanation: "You're comfortable with risk analytically and emotionally.",
    implication: "Your portfolio can align with your analytical preferences.",
  },
  "low-high": {
    title: "Emotionally Bold, Analytically Cautious",
    explanation:
      "You may feel confident about taking risks, but your analytical responses suggest caution.",
    implication:
      "Building investment knowledge may help align your feelings with fundamentals.",
  },
  "high-low": {
    title: "Analytically Bold, Emotionally Cautious",
    explanation:
      "You understand risk-return connection, but may feel uncomfortable during downturns.",
    implication:
      "Consider whether your analytical view or emotional response should guide your portfolio.",
  },
  "low-low": {
    title: "Fully Risk-Averse",
    explanation: "You prefer safety on all dimensions.",
    implication:
      "A conservative portfolio aligns with your complete risk profile.",
  },
} as const;

// Quadrant colors (subtle tints)
const QUADRANT_COLORS = {
  "high-high": "hsl(var(--risk-3) / 0.1)",
  "low-high": "hsl(var(--warning) / 0.1)",
  "high-low": "hsl(var(--info) / 0.1)",
  "low-low": "hsl(var(--muted-foreground) / 0.08)",
} as const;

type QuadrantKey = keyof typeof QUADRANT_EXPLANATIONS;

export const getQuadrant = (mpt: number, prospect: number): QuadrantKey => {
  const highMpt = mpt >= 50;
  const highProspect = prospect >= 50;
  if (highMpt && highProspect) return "high-high";
  if (!highMpt && highProspect) return "low-high";
  if (highMpt && !highProspect) return "high-low";
  return "low-low";
};

/** Shown as optional disclaimer when under-19; breakdown is always visible. */
export const GAMIFIED_DISCLAIMER =
  "Based on a shorter assessment. Complete the full assessment at 19+ for the most precise breakdown.";

export const TwoDimensionalMap: React.FC<TwoDimensionalMapProps> = ({
  mptScore,
  prospectScore,
  isGamifiedPath = false,
  chartOnly = false,
  className,
}) => {
  const userPoint = useMemo(
    () => [
      {
        x: Math.max(0, Math.min(100, mptScore)),
        y: Math.max(0, Math.min(100, prospectScore)),
      },
    ],
    [mptScore, prospectScore],
  );

  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);
  const quadrant = getQuadrant(mptScore, prospectScore);
  const explanation = QUADRANT_EXPLANATIONS[quadrant];

  const chartBlock = (
    <div className="relative w-full">
      <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[10px] font-medium text-muted-foreground">
        Analytical (MPT) →
      </div>
      <div className="absolute top-1/2 -left-1 -translate-y-1/2 -rotate-90 text-[10px] font-medium text-muted-foreground">
        Emotional (Prospect) →
      </div>
      <div className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 5, right: 5, bottom: 20, left: 30 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
            <XAxis
              type="number"
              dataKey="x"
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              tick={{ fontSize: 10, fill: chartTheme.axes.label }}
            />
            <YAxis
              type="number"
              dataKey="y"
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              tick={{ fontSize: 10, fill: chartTheme.axes.label }}
            />
            <ReferenceArea
              x1={50}
              x2={100}
              y1={50}
              y2={100}
              fill="hsl(var(--risk-3) / 0.25)"
            />
            <ReferenceArea
              x1={0}
              x2={50}
              y1={50}
              y2={100}
              fill="hsl(var(--warning) / 0.25)"
            />
            <ReferenceArea
              x1={50}
              x2={100}
              y1={0}
              y2={50}
              fill="hsl(var(--info) / 0.25)"
            />
            <ReferenceArea
              x1={0}
              x2={50}
              y1={0}
              y2={50}
              fill="hsl(var(--muted-foreground) / 0.2)"
            />
            <ReferenceLine
              x={50}
              stroke="hsl(var(--chart-axis))"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
            <ReferenceLine
              y={50}
              stroke="hsl(var(--chart-axis))"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
            <Scatter
              data={userPoint}
              fill="hsl(var(--primary))"
              shape={(props) => {
                const { cx, cy } = props;
                return (
                  <g>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={14}
                      fill="hsl(var(--primary) / 0.15)"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={8}
                      fill="hsl(var(--primary))"
                      stroke="hsl(var(--card))"
                      strokeWidth={2.5}
                    />
                  </g>
                );
              }}
            />
            <Tooltip
              {...getRechartsTooltipProps(theme)}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const point = payload[0].payload;
                return (
                  <div className="space-y-0.5">
                    <div className="font-semibold text-xs">Your Position</div>
                    <div className="text-[10px]">Analytical: {Math.round(point.x)}</div>
                    <div className="text-[10px]">Emotional: {Math.round(point.y)}</div>
                  </div>
                );
              }}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );

  if (chartOnly) {
    return (
      <TooltipProvider>
        <div className={cn("w-full", className)}>{chartBlock}</div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <LandscapeHint storageKey="two-dimensional-map-landscape-hint">
      <Card className={cn("w-full", className)}>
        <CardHeader className="pb-3 text-center">
          <CardTitle className="text-base font-semibold">
            Risk Breakdown
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Analytical vs Emotional Risk Tolerance
          </p>
        </CardHeader>
        <CardContent className="p-4">
          {chartBlock}
          <div
            className="rounded-lg p-2.5 text-xs border-2 mt-4"
            style={{
              backgroundColor: QUADRANT_COLORS[quadrant],
              borderColor:
                quadrant === "high-high"
                  ? "hsl(var(--risk-3))"
                  : quadrant === "low-high"
                    ? "hsl(var(--warning))"
                    : quadrant === "high-low"
                      ? "hsl(var(--info))"
                      : "hsl(var(--muted-foreground) / 0.5)",
            }}
          >
            <div className="font-bold text-foreground">{explanation.title}</div>
            <p className="mt-1 text-muted-foreground leading-snug">
              {explanation.explanation}
            </p>
          </div>
          {isGamifiedPath && (
            <p className="text-xs text-muted-foreground mt-3 text-center">
              {GAMIFIED_DISCLAIMER}
            </p>
          )}
        </CardContent>
      </Card>
      </LandscapeHint>
    </TooltipProvider>
  );
};
