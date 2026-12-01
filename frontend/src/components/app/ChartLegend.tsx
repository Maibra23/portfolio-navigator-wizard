import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { SeriesMarker, type MarkerShape } from './SeriesMarker';

export interface LegendItem {
  key: string;
  label: ReactNode;
  color: string;
  shape?: MarkerShape;
  /** For toggle legends: whether the series is currently shown */
  active?: boolean;
  /** Present → the item is a toggle button */
  onToggle?: () => void;
  /** Extra trailing text, e.g. a count or value */
  meta?: ReactNode;
}

interface ChartLegendProps {
  items: LegendItem[];
  className?: string;
  ariaLabel?: string;
}

/** Legend chips. Items with onToggle are buttons (aria-pressed); others are static labels. */
export function ChartLegend({ items, className, ariaLabel = 'Chart legend' }: ChartLegendProps) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)} role="group" aria-label={ariaLabel}>
      {items.map(item => {
        const body = (
          <>
            <SeriesMarker shape={item.shape} color={item.color} />
            <span>{item.label}</span>
            {item.meta && <span className="tabular text-muted-foreground">{item.meta}</span>}
          </>
        );
        const base = 'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-medium transition-colors';
        if (item.onToggle) {
          const on = item.active !== false;
          return (
            <button
              key={item.key}
              type="button"
              onClick={item.onToggle}
              aria-pressed={on}
              className={cn(
                base,
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                on ? 'bg-card text-foreground hover:bg-muted/60' : 'border-dashed bg-transparent text-muted-foreground opacity-60 hover:opacity-90',
              )}
            >
              {body}
            </button>
          );
        }
        return (
          <span key={item.key} className={cn(base, 'border-transparent bg-transparent px-1.5 text-muted-foreground')}>
            {body}
          </span>
        );
      })}
    </div>
  );
}
