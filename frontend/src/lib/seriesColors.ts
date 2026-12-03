/**
 * Named color roles for chart series. Charts pick a role, never a raw hex,
 * so a color always means the same thing across the app.
 *
 * Direction colors mirror the --gain / --loss / --warning / --primary tokens.
 */

export const direction = {
  gain: '#218355', // --gain
  loss: '#c52626', // --loss
  warning: '#d58b0b', // --warning
  neutral: '#606876', // --muted-foreground
} as const;

/**
 * Portfolio identities (decision D1): deliberately NOT red/green so a portfolio
 * never reads as "good" or "bad". Each also has a fixed marker shape.
 */
export const portfolio = {
  current: { color: '#475569', fill: '#64748b', shape: 'circle' as const, label: 'Current' },
  weights: { color: '#2357c7', fill: '#3b6fd8', shape: 'diamond' as const, label: 'Weights-Optimized' },
  market: { color: '#7c3aed', fill: '#8b5cf6', shape: 'star' as const, label: 'Market-Optimized' },
} as const;

export type PortfolioKey = keyof typeof portfolio;

/** Efficient-frontier chart structure */
export const frontier = {
  efficient: '#1e293b',
  inefficient: '#94a3b8',
  cml: '#d58b0b',
  riskFree: '#d58b0b',
  random: '#cbd5e1',
  universe: '#94a3b8',
} as const;

/** Recovery projections: optimistic = gain, realistic = primary, pessimistic = warning
 *  (amber, so it never collides with the red trough marker) */
export const projection = {
  optimistic: direction.gain,
  realistic: '#2357c7',
  pessimistic: direction.warning,
} as const;

/** Recovery threshold reference lines */
export const threshold = {
  t90: '#d58b0b',
  t95: '#0f766e',
  t98: '#218355',
  t100: '#2357c7',
} as const;

/** Peak / trough / recovery markers on value-over-time charts */
export const marker = {
  peak: '#218355',
  trough: '#c52626',
  recovery: '#7c3aed',
} as const;

/** Timeline event types */
export const event = {
  crisis: '#c52626',
  policy: '#2357c7',
  warning: '#d58b0b',
  recovery: '#218355',
  default: '#606876',
} as const;

/** Color for a timeline event type ('bottom' is grouped with warnings, as in the toggles) */
export const eventColor = (type: string): string =>
  type === 'crisis' ? event.crisis : type === 'policy' ? event.policy : type === 'recovery' ? event.recovery : event.warning;

/** Value / distribution areas that carry no direction */
export const area = {
  value: '#2357c7',
  valueFill: '#2357c7',
  distribution: '#2357c7',
} as const;
