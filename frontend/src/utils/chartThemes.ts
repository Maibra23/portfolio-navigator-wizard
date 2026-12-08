/**
 * Theme-Aware Chart Colors and Themes
 *
 * Provides dynamic color palettes and chart configurations that adapt
 * to the currently selected theme (Classic or Dark).
 */

import { ThemeType } from '@/lib/themeConfig';
import { categorical } from '@/lib/seriesColors';

/**
 * Get chart colors based on current theme
 */
export const getChartTheme = (_theme: ThemeType) => ({
  // Token-based: every value resolves per theme through the CSS variables in index.css
  canvas: 'hsl(var(--chart-canvas))',
  cardBackground: 'hsl(var(--card))',
  border: 'hsl(var(--border))',
  grid: 'hsl(var(--chart-grid))',
  axes: {
    line: 'hsl(var(--chart-axis))',
    tick: 'hsl(var(--muted-foreground))',
    label: 'hsl(var(--chart-text))',
  },
  text: {
    primary: 'hsl(var(--foreground))',
    secondary: 'hsl(var(--muted-foreground))',
    subtle: 'hsl(var(--muted-foreground) / 0.75)',
  },
  tooltip: {
    background: 'hsl(var(--popover))',
    border: 'hsl(var(--border))',
    text: 'hsl(var(--popover-foreground))',
  },
});

/**
 * Data visualization color palette
 * These colors work well on both light and dark backgrounds
 */
export const getVisualizationPalette = (_theme: ThemeType): string[] => [...categorical];

/**
 * Risk profile colors that adapt to theme
 */
export const getRiskColors = (_theme: ThemeType) => ({
  // Token-based: resolves per theme via CSS variables
  conservative: 'hsl(var(--risk-2))',
  moderate: 'hsl(var(--risk-3))',
  aggressive: 'hsl(var(--risk-4))',
  veryConservative: 'hsl(var(--risk-1))',
  veryAggressive: 'hsl(var(--risk-5))',
});

/**
 * Portfolio comparison colors
 */
export const getPortfolioColors = (_theme: ThemeType) => ({
  // Portfolio identities (D1): slate / blue / violet, never red-green. Token-based per theme.
  current: 'hsl(var(--series-current))',
  weightsOptimized: 'hsl(var(--series-weights))',
  marketOptimized: 'hsl(var(--series-market))',
});

/**
 * Gradient colors for charts (for Classic theme)
 */
export const getGradientColors = (theme: ThemeType) => {
  if (theme === 'dark') {
    // No gradients in dark theme
    return null;
  }

  return {
    primary: ['hsl(var(--primary))', 'hsl(var(--primary) / 0.7)'],
    accent: ['hsl(var(--gain))', 'hsl(var(--gain) / 0.7)'],
    warning: ['hsl(var(--warning))', 'hsl(var(--warning) / 0.7)'],
    danger: ['hsl(var(--loss))', 'hsl(var(--loss) / 0.7)'],
  };
};

/**
 * Get CSS variable value from document
 * Useful for getting theme colors at runtime
 */
export const getCSSVariable = (variable: string): string => {
  if (typeof window === 'undefined') return '';
  return getComputedStyle(document.documentElement)
    .getPropertyValue(variable)
    .trim();
};

/**
 * Get HSL color from CSS variable and convert to hex
 */
export const getThemeColor = (variable: string): string => {
  const hsl = getCSSVariable(variable);
  if (!hsl) return '#000000';

  // Convert HSL to hex (simplified - assumes HSL format like "214 84% 56%")
  const [h, s, l] = hsl.split(/\s+/).map(v => parseFloat(v));

  // HSL to RGB conversion
  const hue = h / 360;
  const sat = s / 100;
  const lum = l / 100;

  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  let r, g, b;
  if (sat === 0) {
    r = g = b = lum;
  } else {
    const q = lum < 0.5 ? lum * (1 + sat) : lum + sat - lum * sat;
    const p = 2 * lum - q;
    r = hue2rgb(p, q, hue + 1 / 3);
    g = hue2rgb(p, q, hue);
    b = hue2rgb(p, q, hue - 1 / 3);
  }

  const toHex = (x: number) => {
    const hex = Math.round(x * 255).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  };

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

/**
 * Complete Recharts theme configuration
 */
export const getRechartsTheme = (theme: ThemeType) => {
  const chartTheme = getChartTheme(theme);

  return {
    // Cartesian grid styling
    cartesianGrid: {
      stroke: chartTheme.grid,
      strokeDasharray: '3 3',
    },

    // Axis styling
    xAxis: {
      stroke: chartTheme.axes.line,
      tick: { fill: chartTheme.axes.label, fontSize: 12 },
      axisLine: { stroke: chartTheme.axes.line },
      tickLine: { stroke: chartTheme.axes.tick },
    },

    yAxis: {
      stroke: chartTheme.axes.line,
      tick: { fill: chartTheme.axes.label, fontSize: 12 },
      axisLine: { stroke: chartTheme.axes.line },
      tickLine: { stroke: chartTheme.axes.tick },
    },

    // Tooltip styling
    tooltip: {
      contentStyle: {
        backgroundColor: chartTheme.tooltip.background,
        border: `1px solid ${chartTheme.tooltip.border}`,
        borderRadius: '8px',
        color: chartTheme.tooltip.text,
      },
      itemStyle: {
        color: chartTheme.tooltip.text,
      },
      labelStyle: {
        color: chartTheme.tooltip.text,
        fontWeight: 600,
      },
    },

    // Legend styling
    legend: {
      wrapperStyle: {
        color: chartTheme.text.primary,
      },
    },
  };
};

export default {
  getChartTheme,
  getVisualizationPalette,
  getRiskColors,
  getPortfolioColors,
  getGradientColors,
  getThemeColor,
  getRechartsTheme,
};
