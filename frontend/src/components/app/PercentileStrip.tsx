import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PercentilePoint {
  key: string;
  /** e.g. "5th", "Median" */
  label: ReactNode;
  /** Position on the scale (same unit for all points) */
  value: number;
  /** Text shown for the value; defaults to value with % */
  display?: ReactNode;
  caption?: ReactNode;
}

interface PercentileStripProps {
  points: PercentilePoint[];
  color?: string;
  /** Optional selection (e.g. highlight that percentile on a chart) */
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  className?: string;
  ariaLabel?: string;
}

/** Percentiles laid out on one horizontal scale with their values as cards beneath. */
export function PercentileStrip({ points, color = 'hsl(var(--primary))', selectedKey, onSelect, className, ariaLabel = 'Percentiles' }: PercentileStripProps) {
  if (points.length === 0) return null;
  const min = Math.min(...points.map(p => p.value));
  const max = Math.max(...points.map(p => p.value));
  const span = max - min || 1;
  const pos = (v: number) => `${((v - min) / span) * 100}%`;

  return (
    <div className={cn('space-y-3', className)}>
      <div className="relative mx-3 h-6" aria-hidden="true">
        <div className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-muted" />
        <div
          className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full"
          style={{ left: pos(points[1]?.value ?? min), right: `calc(100% - ${pos(points[points.length - 2]?.value ?? max)})`, background: color, opacity: 0.35 }}
        />
        {points.map(p => (
          <span
            key={p.key}
            className={cn('absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card', selectedKey === p.key && 'h-4 w-4')}
            style={{ left: pos(p.value), background: color }}
          />
        ))}
      </div>
      <div className={cn('grid gap-2', points.length >= 5 ? 'grid-cols-3 sm:grid-cols-5' : 'grid-cols-3')} role={onSelect ? 'radiogroup' : 'list'} aria-label={ariaLabel}>
        {points.map(p => {
          const content = (
            <>
              <span className="block text-xs text-muted-foreground">{p.label}</span>
              <span className="tabular block text-[15px] font-semibold text-foreground">{p.display ?? `${p.value.toFixed(1)}%`}</span>
              {p.caption && <span className="block text-xs text-muted-foreground">{p.caption}</span>}
            </>
          );
          const cls = cn('rounded-md border bg-card px-2.5 py-2 text-left', selectedKey === p.key && 'border-primary bg-primary/5 ring-2 ring-primary/30');
          return onSelect ? (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={selectedKey === p.key}
              onClick={() => onSelect(p.key)}
              className={cn(cls, 'transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
            >
              {content}
            </button>
          ) : (
            <div key={p.key} role="listitem" className={cls}>
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
