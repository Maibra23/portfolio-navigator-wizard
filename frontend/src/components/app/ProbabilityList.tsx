import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { toneText, type Tone } from './tones';

export interface ProbabilityItem {
  label: ReactNode;
  value: ReactNode;
  tone?: Tone;
  /** 0–100, draws a thin bar under the statement */
  percent?: number;
}

/** Probability statements as readable rows with an emphasized value and optional bar. */
export function ProbabilityList({ items, className }: { items: ProbabilityItem[]; className?: string }) {
  return (
    <ul className={cn('divide-y rounded-md border', className)}>
      {items.map((item, i) => (
        <li key={i} className="px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-foreground">{item.label}</span>
            <span className={cn('tabular shrink-0 text-[14px] font-semibold', toneText[item.tone ?? 'default'])}>{item.value}</span>
          </div>
          {typeof item.percent === 'number' && Number.isFinite(item.percent) && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className={cn('h-full rounded-full', item.tone === 'loss' ? 'bg-loss' : item.tone === 'gain' ? 'bg-gain' : item.tone === 'warning' ? 'bg-warning' : 'bg-primary')}
                style={{ width: `${Math.min(100, Math.max(0, item.percent))}%` }}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
