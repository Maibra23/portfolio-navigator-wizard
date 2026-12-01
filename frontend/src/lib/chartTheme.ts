/**
 * Single source of chart styling for all Recharts surfaces.
 * Hex values mirror the --chart-* tokens in src/index.css (Recharts needs
 * concrete colors, not CSS variables, for SVG attributes in some places).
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
  canvas: '#FCFCFD', // --chart-canvas
  cardBackground: '#FFFFFF', // --card
  border: '#E2E5EB', // --border
  grid: '#DDE0E6', // --chart-grid
  axes: {
    line: '#8E96A3', // --chart-axis
    tick: '#525B6A',
    label: '#333B4D', // --chart-text
  },
  text: {
    primary: '#1A2033', // --foreground
    secondary: '#606775', // --muted-foreground
    subtle: 'rgba(96, 103, 117, 0.75)',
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
    color: '#333B4D',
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
      background: '#FFFFFF',
      border: `1px solid ${chartTheme.border}`,
      borderRadius: 8,
      boxShadow: '0 4px 12px rgba(26, 32, 51, 0.08)',
      fontSize: 12,
      padding: '8px 10px',
    },
    labelStyle: { color: chartTheme.text.primary, fontWeight: 600, marginBottom: 4 },
    itemStyle: { color: chartTheme.text.primary, padding: 0 },
  },
} as const;
