import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ExpandableProps {
  children: ReactNode;
  /** Collapsed height in px (≈ 2 lines of 14px text by default) */
  collapsedHeight?: number;
  className?: string;
}

/**
 * Decision D3: long explanatory copy shows its first lines with a "Learn more"
 * toggle. Content stays in the DOM (readable by screen readers and search);
 * the toggle only appears when the content is actually taller than the preview.
 */
export function Expandable({ children, collapsedHeight = 48, className }: ExpandableProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight > collapsedHeight + 8);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [collapsedHeight]);

  const collapsed = overflows && !open;
  return (
    <div className={className}>
      <div
        ref={ref}
        className={cn('relative overflow-hidden transition-[max-height]')}
        style={collapsed ? { maxHeight: collapsedHeight, maskImage: 'linear-gradient(to bottom, black 55%, transparent)', WebkitMaskImage: 'linear-gradient(to bottom, black 55%, transparent)' } : undefined}
      >
        {children}
      </div>
      {overflows && (
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="mt-1.5 inline-flex items-center gap-1 rounded text-[13px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? 'Show less' : 'Learn more'}
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
