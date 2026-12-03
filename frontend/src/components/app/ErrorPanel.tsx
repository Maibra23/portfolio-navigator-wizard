import { useState } from 'react';
import type { ReactNode } from 'react';
import { AlertCircle, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ErrorPanelProps {
  message: ReactNode;
  details?: string[];
  suggestions?: string[];
  action?: ReactNode;
  className?: string;
}

const BULLET = /^([•\-*]|\d+[.)])\s*/;

/** Splits a multiline error string into a summary line, bullet suggestions and remaining detail lines. */
export function splitErrorMessage(text: string): { message: string; details: string[]; suggestions: string[] } {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const [message = text, ...rest] = lines;
  const suggestions = rest.filter(l => BULLET.test(l)).map(l => l.replace(BULLET, ''));
  const details = rest.filter(l => !BULLET.test(l));
  return { message, details, suggestions };
}

export function ErrorPanel({ message, details = [], suggestions = [], action, className }: ErrorPanelProps) {
  const [open, setOpen] = useState(false);
  return (
    <div role="alert" className={cn('rounded-lg border border-destructive/40 bg-destructive/5 p-4', className)}>
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium text-foreground">{message}</p>
          {suggestions.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {suggestions.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
          {details.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                className="inline-flex items-center gap-1 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
                {open ? 'Hide details' : 'Show details'}
              </button>
              {open && (
                <div className="mt-2 space-y-1 whitespace-pre-wrap rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  {details.map((d, i) => (
                    <p key={i}>{d}</p>
                  ))}
                </div>
              )}
            </div>
          )}
          {action && <div className="pt-1">{action}</div>}
        </div>
      </div>
    </div>
  );
}
