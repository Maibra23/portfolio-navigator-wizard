import { cn } from '@/lib/utils';

export type ProvenanceKind = 'live' | 'cached' | 'estimated' | 'fallback';

const LABELS: Record<ProvenanceKind, string> = {
  live: 'Live',
  cached: 'Cached',
  estimated: 'Estimated',
  fallback: 'Fallback data',
};

const STYLES: Record<ProvenanceKind, string> = {
  live: 'border-gain/30 text-gain',
  cached: 'border-info/30 text-info',
  estimated: 'border-warning/40 text-warning',
  fallback: 'border-warning/40 bg-warning/5 text-warning',
};

export function ProvenanceBadge({ kind, className, title }: { kind: ProvenanceKind; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        STYLES[kind],
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {LABELS[kind]}
    </span>
  );
}
