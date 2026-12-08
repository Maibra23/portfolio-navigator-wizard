import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { direction } from '@/lib/seriesColors';

interface GaugeProps {
  /** 0–100 */
  value: number;
  /** Band thresholds: >= strong → gain, >= moderate → warning, else loss */
  strong?: number;
  moderate?: number;
  caption?: ReactNode;
  size?: number;
  className?: string;
  label?: string;
  /** Override the band color (hex) and value text class */
  color?: string;
  toneClass?: string;
}

/** Circular score gauge (shared by Quality Score and Resilience Score). */
export function Gauge({ value, strong = 70, moderate = 50, caption = 'out of 100', size = 128, className, label, color: colorOverride, toneClass }: GaugeProps) {
  const v = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  const color = colorOverride ?? (v >= strong ? direction.gain : v >= moderate ? direction.warning : direction.loss);
  const textTone = toneClass ?? (v >= strong ? 'text-gain' : v >= moderate ? 'text-warning' : 'text-loss');
  const stroke = Math.max(8, Math.round(size * 0.09));
  const r = size / 2 - stroke / 2 - 2;
  const circumference = 2 * Math.PI * r;

  return (
    <div
      className={cn('relative shrink-0', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label ? label + ': ' : ''}${v.toFixed(0)} out of 100`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="hsl(var(--muted))" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${(v / 100) * circumference} ${circumference}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={cn('tabular text-3xl font-semibold leading-none', textTone)}>{v.toFixed(0)}</span>
        {caption && <span className="mt-1 text-xs text-muted-foreground">{caption}</span>}
      </div>
    </div>
  );
}
