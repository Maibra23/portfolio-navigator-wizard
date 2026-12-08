import type { ReactNode } from 'react';
import { CheckCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';

interface PortfolioCardProps {
  variant?: 'recommendation' | 'strategy';
  title: string;
  description?: string;
  badge?: { label: string; emphasis?: boolean };
  metrics: { expectedReturn: number; risk: number; diversificationScore: number };
  allocations: { symbol: string; allocation: number }[];
  selected: boolean;
  onSelect: () => void;
  footer?: ReactNode;
}

/**
 * One card implementation for recommendation and strategy portfolios.
 * The whole card is clickable for pointer users; the inner button is the
 * keyboard/screen-reader control.
 */
export function PortfolioCard({
  variant = 'recommendation',
  title,
  description,
  badge,
  metrics,
  allocations,
  selected,
  onSelect,
  footer,
}: PortfolioCardProps) {
  const returnTone = metrics.expectedReturn < 0 ? 'text-loss' : 'text-gain';

  return (
    <div
      onClick={onSelect}
      className={cn(
        'relative flex cursor-pointer flex-col rounded-lg border bg-card p-4 shadow-card transition-colors',
        selected ? 'border-primary ring-2 ring-primary/30' : 'hover:border-primary/40',
      )}
    >
      <div className={cn('flex items-start justify-between gap-2', selected && 'pr-20')}>
        <h4 className="text-[15px] font-semibold text-foreground">{title}</h4>
        {badge && !selected && (
          <span
            className={cn(
              'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
              badge.emphasis ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
            )}
          >
            {badge.label}
          </span>
        )}
        {selected && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
            <CheckCircle className="h-3 w-3" aria-hidden="true" />
            Selected
          </span>
        )}
      </div>
      {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}

      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <dt className="text-xs text-muted-foreground">Expected Return</dt>
          <dd className={cn('tabular text-lg font-semibold', returnTone)}>{(metrics.expectedReturn * 100).toFixed(1)}%</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Risk Level</dt>
          <dd className="tabular text-lg font-semibold text-foreground">{(metrics.risk * 100).toFixed(1)}%</dd>
        </div>
      </dl>

      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs">
          <span className="text-muted-foreground">Diversification Score</span>
          <span className="tabular font-medium text-foreground">{metrics.diversificationScore}%</span>
        </div>
        <Progress value={metrics.diversificationScore} className="h-1.5" aria-label="Diversification score" />
      </div>

      <div className="mt-3 space-y-1 text-xs">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Total Allocation</span>
          <span className="tabular font-medium text-foreground">100%</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Number of Assets</span>
          <span className="tabular font-medium text-foreground">{allocations.length}</span>
        </div>
      </div>

      <div className="mt-3 space-y-1 border-t pt-3 text-xs">
        <div className="mb-1 font-medium text-foreground">Allocations</div>
        {allocations.slice(0, 3).map((allocation, idx) => (
          <div key={idx} className="flex justify-between">
            <span className="text-muted-foreground">{allocation.symbol}</span>
            <span className="tabular font-medium text-foreground">{allocation.allocation}%</span>
          </div>
        ))}
        {allocations.length > 3 && (
          <div className="text-muted-foreground">+{allocations.length - 3} more stocks</div>
        )}
      </div>

      {footer}

      <Button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        className="mt-4 w-full"
        variant={selected ? 'default' : 'outline'}
        size="sm"
        aria-pressed={selected}
      >
        <CheckCircle className="h-3.5 w-3.5" />
        {selected ? 'Selected' : 'Use This Portfolio'}
      </Button>
    </div>
  );
}
