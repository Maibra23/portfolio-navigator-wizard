import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { toneText, type Tone } from './tones';

export interface KeyValueItem {
  label: ReactNode;
  value: ReactNode;
  tone?: Tone;
  hint?: ReactNode;
}

/** Aligned label/value rows; `columns` lays them out 1-, 2- or 3-up on wider screens. */
export function KeyValueList({ items, columns = 1, className }: { items: KeyValueItem[]; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <dl
      className={cn(
        'grid gap-x-6',
        columns === 2 && 'sm:grid-cols-2',
        columns === 3 && 'sm:grid-cols-2 lg:grid-cols-3',
        className,
      )}
    >
      {items.map((item, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 border-b py-2 last:border-b-0">
          <dt className="min-w-0 flex-1 text-[13px] text-muted-foreground">
            {item.label}
            {item.hint && <span className="block text-xs text-muted-foreground/80">{item.hint}</span>}
          </dt>
          <dd className={cn('tabular text-right text-[13px] font-semibold', toneText[item.tone ?? 'default'])}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
