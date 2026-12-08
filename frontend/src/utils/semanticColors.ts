/**
 * Semantic Color System for Dark Mode Compatibility
 *
 * This module provides theme-safe color utilities that work in both light and dark modes.
 * Use these instead of hard-coded Tailwind colors like `text-green-600` or `bg-blue-50`.
 *
 * Usage:
 *   import { colors, bgColors, borderColors, cn } from '@/utils/semanticColors';
 *   <span className={colors.positive}>+15.2%</span>
 *   <div className={cn(bgColors.info, "p-4")}>Info box</div>
 */

import { cn as clsx } from "@/lib/utils";

// Re-export cn for convenience
export { clsx as cn };

// ============================================================================
// TEXT COLORS - For text content that needs semantic meaning
// ============================================================================

export const colors = {
  // Financial indicators
  positive: "text-gain",
  negative: "text-loss",
  neutral: "text-muted-foreground",

  // Status colors
  warning: "text-warning",
  info: "text-info",
  success: "text-gain",
  error: "text-loss",

  // Chart/data visualization colors
  primary: "text-primary",
  secondary: "text-series-market",
  tertiary: "text-risk-3",
  quaternary: "text-warning",

  // Muted variants (softer contrast)
  positiveMuted: "text-gain/80",
  negativeMuted: "text-loss/80",
  warningMuted: "text-warning/80",
  infoMuted: "text-info/80",
} as const;

// ============================================================================
// BACKGROUND COLORS - For containers, alerts, badges
// ============================================================================

export const bgColors = {
  // Financial indicators
  positive: "bg-gain/10",
  negative: "bg-loss/10",
  neutral: "bg-muted",

  // Status colors
  warning: "bg-warning/10",
  info: "bg-info/10",
  success: "bg-gain/10",
  error: "bg-loss/10",

  // Semi-transparent variants (for overlays)
  positiveSubtle: "bg-gain/5",
  negativeSubtle: "bg-loss/5",
  warningSubtle: "bg-warning/5",
  infoSubtle: "bg-info/5",

  // Chart/data visualization
  primary: "bg-primary/10",
  secondary: "bg-series-market/10",
  tertiary: "bg-risk-3/10",
  quaternary: "bg-warning/10",
} as const;

// ============================================================================
// BORDER COLORS - For cards, alerts, dividers
// ============================================================================

export const borderColors = {
  positive: "border-gain/30",
  negative: "border-loss/30",
  neutral: "border-border",
  warning: "border-warning/30",
  info: "border-info/30",
  success: "border-gain/30",
  error: "border-loss/30",
  primary: "border-primary/30",
  secondary: "border-series-market/30",
} as const;

// ============================================================================
// COMBINED STYLES - Common patterns for alerts, badges, etc.
// ============================================================================

export const alertStyles = {
  warning: "bg-warning/10 text-foreground border-warning/30",
  info: "bg-info/10 text-foreground border-info/30",
  success: "bg-gain/10 text-foreground border-gain/30",
  error: "bg-loss/10 text-foreground border-loss/30",
} as const;

export const badgeStyles = {
  positive: "bg-gain/15 text-gain border-gain/30",
  negative: "bg-loss/15 text-loss border-loss/30",
  warning: "bg-warning/15 text-warning border-warning/30",
  info: "bg-info/15 text-info border-info/30",
  neutral: "bg-muted text-muted-foreground border-border",
} as const;

// ============================================================================
// ICON COLORS - For lucide-react icons
// ============================================================================

export const iconColors = {
  positive: "text-gain",
  negative: "text-loss",
  warning: "text-warning",
  info: "text-info",
  success: "text-gain",
  neutral: "text-muted-foreground",
  primary: "text-primary",
} as const;

// ============================================================================
// HOVER STATES - Interactive element colors
// ============================================================================

export const hoverStyles = {
  warning: "hover:bg-warning/10",
  info: "hover:bg-info/10",
  success: "hover:bg-gain/10",
  error: "hover:bg-loss/10",
  neutral: "hover:bg-muted/80",
} as const;

// ============================================================================
// FOCUS RING STYLES - For accessibility
// ============================================================================

export const focusRingStyles = {
  warning: "focus:ring-2 focus:ring-warning",
  info: "focus:ring-2 focus:ring-info",
  success: "focus:ring-2 focus:ring-gain",
  error: "focus:ring-2 focus:ring-loss",
  primary: "focus:ring-2 focus:ring-primary",
} as const;

// ============================================================================
// CHART COLORS - For Recharts and data visualization
// ============================================================================

export const chartColors = {
  // Token-based CSS colors: the same values resolve correctly in both themes.
  light: {
    positive: "hsl(var(--gain))",
    negative: "hsl(var(--loss))",
    primary: "hsl(var(--primary))",
    secondary: "hsl(var(--series-market))",
    tertiary: "hsl(var(--risk-3))",
    quaternary: "hsl(var(--warning))",
    grid: "hsl(var(--chart-grid))",
    text: "hsl(var(--chart-text))",
  },
  dark: {
    positive: "hsl(var(--gain))",
    negative: "hsl(var(--loss))",
    primary: "hsl(var(--primary))",
    secondary: "hsl(var(--series-market))",
    tertiary: "hsl(var(--risk-3))",
    quaternary: "hsl(var(--warning))",
    grid: "hsl(var(--chart-grid))",
    text: "hsl(var(--chart-text))",
  },
} as const;

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Get the appropriate text color class for a numeric value
 * Positive numbers get green, negative get red, zero/null get neutral
 */
export function getValueColor(value: number | null | undefined): string {
  if (value === null || value === undefined) return colors.neutral;
  if (value > 0) return colors.positive;
  if (value < 0) return colors.negative;
  return colors.neutral;
}

/**
 * Get the appropriate background color class for a numeric value
 */
export function getValueBgColor(value: number | null | undefined): string {
  if (value === null || value === undefined) return bgColors.neutral;
  if (value > 0) return bgColors.positive;
  if (value < 0) return bgColors.negative;
  return bgColors.neutral;
}

/**
 * Get chart color based on current theme
 * Use this with Recharts: fill={getChartColor('positive', isDark)}
 */
export function getChartColor(
  colorKey: keyof typeof chartColors.light,
  isDark: boolean
): string {
  return isDark ? chartColors.dark[colorKey] : chartColors.light[colorKey];
}

/**
 * Generate a complete alert style string
 */
export function getAlertStyle(type: keyof typeof alertStyles): string {
  return alertStyles[type];
}

/**
 * Generate a complete badge style string
 */
export function getBadgeStyle(type: keyof typeof badgeStyles): string {
  return badgeStyles[type];
}
