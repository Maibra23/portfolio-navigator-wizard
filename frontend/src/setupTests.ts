import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Polyfill window.matchMedia for jsdom (required by sonner, radix, etc.)
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false
  })
});

// Polyfill ResizeObserver for jsdom (required by recharts ResponsiveContainer)
class ResizeObserverMock {
  observe = () => {};
  unobserve = () => {};
  disconnect = () => {};
}
window.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

// Polyfill IntersectionObserver for jsdom (required by the sticky step navigation)
window.IntersectionObserver = ResizeObserverMock as unknown as typeof IntersectionObserver;

// The scroll animation keeps a timer running after a test file has ended, which failed the whole run at random
vi.mock('@/components/wizard/TimelineScrollReveal', () => ({
  TimelineScrollReveal: ({ children }: { children: unknown }) => children
}));
