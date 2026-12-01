import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LoadingStateProps {
  message?: string;
  variant?: 'spinner' | 'inline';
  className?: string;
}

export function LoadingState({ message = 'Loading…', variant = 'spinner', className }: LoadingStateProps) {
  if (variant === 'inline') {
    return (
      <span role="status" className={cn('inline-flex items-center gap-2 text-sm text-muted-foreground', className)}>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {message}
      </span>
    );
  }
  return (
    <div role="status" className={cn('flex flex-col items-center justify-center gap-3 py-12 text-center', className)}>
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}
