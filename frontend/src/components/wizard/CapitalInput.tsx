import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowRight, ArrowLeft, Wallet } from 'lucide-react';
import { StepShell } from '@/components/app/StepShell';
import { InlineAlert } from '@/components/app/InlineAlert';
import { formatSEK } from '@/lib/format';
import { cn } from '@/lib/utils';

interface CapitalInputProps {
  onNext: () => void;
  onPrev: () => void;
  onCapitalUpdate: (capital: number) => void;
  currentCapital: number;
}

export const CapitalInput = ({ onNext, onPrev, onCapitalUpdate, currentCapital }: CapitalInputProps) => {
  const [capital, setCapital] = useState(currentCapital > 0 ? currentCapital.toString() : '');
  const [error, setError] = useState('');

  const handleCapitalChange = (value: string) => {
    setCapital(value);
    setError('');
  };

  const handleNext = () => {
    const numCapital = parseFloat(capital);

    if (isNaN(numCapital) || numCapital < 1000) {
      setError('Please enter a minimum investment of 1,000 SEK');
      return;
    }

    onCapitalUpdate(numCapital);
    onNext();
  };

  const capitalValue = parseFloat(capital) || 0;
  const isValid = capitalValue >= 1000;

  return (
    <StepShell
      width="narrow"
      icon={<Wallet />}
      title="Investment Capital"
      description="How much would you like to invest in your portfolio?"
      footer={
        <>
          <Button variant="outline" onClick={onPrev}>
            <ArrowLeft className="h-4 w-4" />
            Previous
          </Button>
          <Button onClick={handleNext} disabled={!isValid}>
            Continue to Stock Selection
            <ArrowRight className="h-4 w-4" />
          </Button>
        </>
      }
    >
      <div className="rounded-lg border bg-card p-5 shadow-card space-y-4">
        <div className="space-y-2">
          <Label htmlFor="capital" className="text-sm font-medium">
            Investment Amount
          </Label>
          <div className="relative">
            <Input
              id="capital"
              type="number"
              inputMode="numeric"
              placeholder="10000"
              value={capital}
              onChange={(e) => handleCapitalChange(e.target.value)}
              className="tabular h-12 pr-14 text-base"
              min="1000"
              step="1000"
              aria-describedby="capital-preview"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
              SEK
            </span>
          </div>
          {capitalValue > 0 && (
            <p
              id="capital-preview"
              className={cn('text-sm', isValid ? 'text-muted-foreground' : 'text-warning')}
            >
              Investment amount: <span className="tabular font-medium text-foreground">{formatSEK(capitalValue)}</span>
              {!isValid && capitalValue > 0 && (
                <span className="ml-2">(Minimum 1,000 SEK required)</span>
              )}
            </p>
          )}
        </div>

        {error && <InlineAlert tone="loss" title={error} />}
      </div>

      <div className="rounded-lg border bg-muted/40 p-4">
        <h4 className="text-sm font-semibold text-foreground mb-2">Investment Guidelines</h4>
        <ul className="list-disc pl-5 text-sm text-muted-foreground space-y-1">
          <li>Minimum investment: 1,000 SEK</li>
          <li>Consider your financial situation and emergency fund</li>
          <li>Only invest money you can afford to lose</li>
          <li>Diversification helps manage risk</li>
        </ul>
      </div>
    </StepShell>
  );
};
