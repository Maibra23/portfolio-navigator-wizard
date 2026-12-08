import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { SeriesMarker, type MarkerShape } from './SeriesMarker';

export interface TooltipRow {
  label: ReactNode;
  value: ReactNode;
  color?: string;
  shape?: MarkerShape;
  /** Optional signed change shown after the value */
  delta?: { text: string; positive: boolean } | null;
}

interface ChartTooltipFrameProps {
  title?: ReactNode;
  rows?: TooltipRow[];
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Standard surface for custom Recharts tooltip content. Charts keep their own rows/text. */
export function ChartTooltipFrame({ title, rows, children, footer, className }: ChartTooltipFrameProps) {
  return (
    <div className={cn('min-w-[160px] max-w-xs rounded-lg border bg-popover px-3 py-2 text-[12.5px] text-popover-foreground shadow-md', className)}>
      {title && <div className="mb-1.5 font-semibold text-foreground">{title}</div>}
      {rows && rows.length > 0 && (
        <div className="space-y-1">
          {rows.map((r, i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                {r.color && <SeriesMarker shape={r.shape ?? 'circle'} color={r.color} size={10} />}
                {r.label}
              </span>
              <span className="tabular font-medium text-foreground">
                {r.value}
                {r.delta && (
                  <span className={cn('ml-1.5 text-[11.5px]', r.delta.positive ? 'text-gain' : 'text-loss')}>{r.delta.text}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {children}
      {footer && <div className="mt-1.5 border-t pt-1.5 text-[11.5px] text-muted-foreground">{footer}</div>}
    </div>
  );
}
