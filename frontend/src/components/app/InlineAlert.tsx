import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toneSurface, toneText, type Tone } from './tones';

const ICONS: Record<Tone, typeof Info> = {
  default: Info,
  info: Info,
  gain: CheckCircle2,
  warning: AlertTriangle,
  loss: XCircle,
};

interface InlineAlertProps {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function InlineAlert({ tone = 'info', title, children, className }: InlineAlertProps) {
  const Icon = ICONS[tone];
  return (
    <div
      role={tone === 'loss' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border p-3 text-sm', toneSurface[tone], className)}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', toneText[tone === 'default' ? 'info' : tone])} aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}
