import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toneText, type Tone } from './tones';

interface MetricChipProps {
  label: ReactNode;
  value: ReactNode;
  tooltip?: ReactNode;
  tone?: Tone;
  className?: string;
}

export function MetricChip({ label, value, tooltip, tone = 'default', className }: MetricChipProps) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-md border bg-card px-3 py-2', className)}>
      <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {label}
        {tooltip && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="More information"
                className="rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">{tooltip}</TooltipContent>
          </Tooltip>
        )}
      </span>
      <span className={cn('tabular text-sm font-semibold', toneText[tone])}>{value}</span>
    </div>
  );
}
