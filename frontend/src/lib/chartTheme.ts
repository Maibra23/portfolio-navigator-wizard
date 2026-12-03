/**
 * Single source of chart styling for all Recharts surfaces.
 * Structural colors read the --chart-* / surface tokens in src/index.css, so charts
 * follow the active theme. The series palette stays concrete (mid-luminance hues that
 * read on both light and dark canvases).
 */

// Series palette — mirrors --chart-s1 … --chart-s10
export const vividPalette = [
  '#16a34a', // s1 green
  '#dc2626', // s2 red
  '#2563eb', // s3 blue
  '#ca8a04', // s4 gold
  '#9333ea', // s5 purple
  '#ea580c', // s6 orange
  '#0891b2', // s7 cyan
  '#be185d', // s8 pink
  '#65a30d', // s9 lime
  '#0e7490', // s10 teal
];

export const chartTheme = {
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
  clusterPalette: {
    selected: vividPalette[0],
    benchmark1: vividPalette[1],
    benchmark2: vividPalette[2],
    benchmarks: vividPalette.slice(1),
    fallback: vividPalette[3],
  },
  portfolioPalette: vividPalette,
  hull: {
    strokeOpacity: 0.55,
    strokeDasharray: '5 6',
  },
  pie: {
    palette: vividPalette,
  },
  spacing: {
    cardPadding: '24px',
    sectionGap: '24px',
  },
  radius: '12px',
  hoverFadeOpacity: 0.4,
  legend: {
    fontSize: 12,
    color: 'hsl(var(--chart-text))',
  },
};

export type ChartTheme = typeof chartTheme;

/** Shared Recharts props so every chart has the same axes, grid and tooltip surface. */
export const chartDefaults = {
  margin: { top: 12, right: 20, bottom: 28, left: 8 },
  grid: { stroke: chartTheme.grid, strokeDasharray: '3 3' },
  axis: {
    stroke: chartTheme.axes.line,
    tick: { fontSize: 11, fill: chartTheme.axes.tick },
    tickLine: false,
  },
  axisLabel: { fontSize: 12, fill: chartTheme.axes.label },
  tooltip: {
    cursor: { stroke: chartTheme.axes.line, strokeDasharray: '3 3' },
    wrapperStyle: { outline: 'none', zIndex: 20 },
    contentStyle: {
      background: 'hsl(var(--popover))',
      border: `1px solid ${chartTheme.border}`,
      borderRadius: 8,
      boxShadow: '0 4px 12px hsl(222 32% 12% / 0.12)',
      fontSize: 12,
      padding: '8px 10px',
    },
    labelStyle: { color: chartTheme.text.primary, fontWeight: 600, marginBottom: 4 },
    itemStyle: { color: chartTheme.text.primary, padding: 0 },
  },
} as const;
