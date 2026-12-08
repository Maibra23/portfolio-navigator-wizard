/**
 * Named color roles for chart series. Charts pick a role, never a raw hex,
 * so a color always means the same thing across the app.
 *
 * Values are CSS color strings that read the design tokens in src/index.css,
 * so they follow the active theme (Classic / Dark). They work anywhere a CSS
 * color is accepted (SVG fill/stroke, inline styles). Use opacity props rather
 * than appending hex alpha suffixes.
 */

const token = (name: string) => `hsl(var(--${name}))`;

export const direction = {
  gain: token('gain'),
  loss: token('loss'),
  warning: token('warning'),
  neutral: token('muted-foreground'),
} as const;

/**
 * Portfolio identities (decision D1): deliberately NOT red/green so a portfolio
 * never reads as "good" or "bad". Each also has a fixed marker shape.
 */
export const portfolio = {
  current: { color: token('series-current'), fill: token('series-current'), shape: 'circle' as const, label: 'Current' },
  weights: { color: token('series-weights'), fill: token('series-weights'), shape: 'diamond' as const, label: 'Weights-Optimized' },
  market: { color: token('series-market'), fill: token('series-market'), shape: 'star' as const, label: 'Market-Optimized' },
} as const;

export type PortfolioKey = keyof typeof portfolio;

/** Efficient-frontier chart structure */
export const frontier = {
  efficient: token('foreground'),
  inefficient: token('chart-axis'),
  cml: token('warning'),
  riskFree: token('warning'),
  random: token('chart-grid'),
  universe: token('chart-axis'),
} as const;

/** Recovery projections: optimistic = gain, realistic = info, pessimistic = warning
 *  (amber, so it never collides with the red trough marker) */
export const projection = {
  optimistic: direction.gain,
  realistic: token('info'),
  pessimistic: direction.warning,
} as const;

/** Recovery threshold reference lines */
export const threshold = {
  t90: token('warning'),
  t95: token('risk-3'),
  t98: token('gain'),
  t100: token('info'),
} as const;

/** Peak / trough / recovery markers on value-over-time charts */
export const marker = {
  peak: token('gain'),
  trough: token('loss'),
  recovery: token('series-market'),
} as const;

/** Timeline event types */
export const event = {
  crisis: token('loss'),
  policy: token('info'),
  warning: token('warning'),
  recovery: token('gain'),
  default: token('muted-foreground'),
} as const;

/** Color for a timeline event type ('bottom' is grouped with warnings, as in the toggles) */
export const eventColor = (type: string): string =>
  type === 'crisis' ? event.crisis : type === 'policy' ? event.policy : type === 'recovery' ? event.recovery : event.warning;

/** Value / distribution areas that carry no direction */
export const area = {
  value: token('info'),
  valueFill: token('info'),
  distribution: token('info'),
} as const;

/** Categorical palette (sectors, individual holdings): distinct hues, no direction meaning */
export const categorical = Array.from({ length: 10 }, (_, i) => token(`cat-${i + 1}`));
export const categoricalColor = (i: number): string => categorical[((i % categorical.length) + categorical.length) % categorical.length];
