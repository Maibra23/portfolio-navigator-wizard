import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface StepShellProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  chips?: ReactNode;
  width?: 'narrow' | 'wide';
  children: ReactNode;
  /** Navigation buttons; rendered in a sticky bottom bar. */
  footer?: ReactNode;
  className?: string;
}

export function StepShell({ title, description, icon, chips, width = 'wide', children, footer, className }: StepShellProps) {
  return (
    <section className={cn('mx-auto w-full', width === 'narrow' ? 'max-w-2xl' : 'max-w-6xl', className)}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {icon && (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:h-5 [&_svg]:w-5">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
        {chips && <div className="flex flex-wrap items-center gap-2">{chips}</div>}
      </header>
      <div className="space-y-6">{children}</div>
      {footer && (
        <div className="sticky bottom-0 z-30 -mx-4 mt-8 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">{footer}</div>
        </div>
      )}
    </section>
  );
}

/** Small context chip shown in step headers (risk profile, capital, holdings). */
export function ContextChip({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-surface px-2.5 py-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular font-medium text-foreground">{value}</span>
    </span>
  );
}
