import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Progress } from '@/components/ui/progress';

interface WizardStepperProps {
  steps: { id: string; title: string }[];
  currentIndex: number;
  /** Called only for completed steps (index < currentIndex). Forward navigation stays gated. */
  onStepClick?: (index: number) => void;
  /** Show the step title in the compact (mobile) variant. Off when the page renders its own heading. */
  compactTitle?: boolean;
}

export function WizardStepper({ steps, currentIndex, onStepClick, compactTitle = true }: WizardStepperProps) {
  const progress = ((currentIndex + 1) / steps.length) * 100;

  return (
    <div>
      {/* Compact (mobile) */}
      <div className="md:hidden">
        {compactTitle && (
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="font-semibold text-foreground">{steps[currentIndex].title}</span>
            <span className="tabular text-muted-foreground">
              Step {currentIndex + 1} of {steps.length}
            </span>
          </div>
        )}
        <Progress value={progress} className="h-1.5" aria-label={`Step ${currentIndex + 1} of ${steps.length}`} />
      </div>

      {/* Full stepper: circles on one line, labels underneath (fits 8 steps in the content column) */}
      <ol
        className="hidden md:grid"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
        aria-label="Wizard progress"
      >
        {steps.map((step, i) => {
          const completed = i < currentIndex;
          const current = i === currentIndex;
          const clickable = completed && !!onStepClick;
          return (
            <li key={step.id} className="relative flex justify-center">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn('absolute left-0 right-1/2 top-3.5 h-px', i <= currentIndex ? 'bg-primary' : 'bg-border')}
                />
              )}
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn('absolute left-1/2 right-0 top-3.5 h-px', i < currentIndex ? 'bg-primary' : 'bg-border')}
                />
              )}
              <button
                type="button"
                onClick={clickable ? () => onStepClick!(i) : undefined}
                disabled={!clickable}
                aria-current={current ? 'step' : undefined}
                aria-label={`${step.title}${completed ? ' (completed, go back)' : current ? ' (current step)' : ''}`}
                className={cn(
                  'group relative z-10 flex flex-col items-center gap-1.5 rounded-md px-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  clickable ? 'cursor-pointer' : 'cursor-default',
                )}
              >
                <span
                  className={cn(
                    'tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors',
                    completed && 'border-primary bg-primary text-primary-foreground group-hover:bg-primary/90',
                    current && 'border-primary bg-surface text-primary ring-4 ring-primary/15',
                    !completed && !current && 'border-border bg-surface text-muted-foreground',
                  )}
                >
                  {completed ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                </span>
                <span
                  className={cn(
                    'text-caption leading-tight',
                    current ? 'font-semibold text-foreground' : 'text-muted-foreground',
                    clickable && 'group-hover:text-foreground',
                  )}
                >
                  {step.title}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
