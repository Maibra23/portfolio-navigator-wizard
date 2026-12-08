/**
 * Resolve a design token to a hex color at runtime, for canvas libraries (confetti) that
 * cannot use CSS variables. Falls back when the token is unavailable (tests, SSR).
 */
function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

export function tokenHex(name: string, fallback = '#2357c7'): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  const m = raw.match(/^(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  return m ? hslToHex(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])) : fallback;
}

/** Celebration palette taken from the current theme */
export const celebrationColors = (): string[] =>
  ['primary', 'series-weights', 'gain', 'info', 'series-market', 'warning'].map((t) => tokenHex(t));
