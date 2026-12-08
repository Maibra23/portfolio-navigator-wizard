import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ChartPanelProps {
  title: ReactNode;
  description?: ReactNode;
  /** Right-aligned header controls (zoom, reset, refresh, toggles) */
  actions?: ReactNode;
  /** Shown under the header, e.g. a ChartLegend or a note */
  toolbar?: ReactNode;
  /** Shown under the chart, separated by a hairline */
  footer?: ReactNode;
  /** Text summary for screen readers */
  ariaLabel?: string;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

/** One card per chart: header, optional toolbar, chart body, optional footer. Replaces box-in-box wrappers. */
export function ChartPanel({ title, description, actions, toolbar, footer, ariaLabel, children, className, bodyClassName }: ChartPanelProps) {
  return (
    <section className={cn('rounded-lg border bg-card shadow-card', className)} aria-label={typeof title === 'string' ? title : undefined}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-1">{actions}</div>}
      </header>
      {toolbar && <div className="px-4 pt-3 sm:px-5">{toolbar}</div>}
      <div className={cn('px-2 pb-4 pt-3 sm:px-4', bodyClassName)} role={ariaLabel ? 'img' : undefined} aria-label={ariaLabel}>
        {children}
      </div>
      {footer && <div className="border-t px-4 py-3 text-[13px] text-muted-foreground sm:px-5">{footer}</div>}
    </section>
  );
}
