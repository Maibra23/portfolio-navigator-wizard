import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { toneText, type Tone } from './tones';

interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  caption?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  size?: 'md' | 'lg';
  className?: string;
}

export function StatCard({ label, value, caption, icon, tone = 'default', size = 'md', className }: StatCardProps) {
  return (
    <div className={cn('rounded-lg border bg-card p-4 shadow-card', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
        {icon && <span className="text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">{icon}</span>}
      </div>
      <div
        className={cn(
          'tabular mt-1 font-semibold leading-tight',
          size === 'lg' ? 'text-3xl' : 'text-2xl',
          toneText[tone],
        )}
      >
        {value}
      </div>
      {caption && <div className="mt-1 text-xs text-muted-foreground">{caption}</div>}
    </div>
  );
}
