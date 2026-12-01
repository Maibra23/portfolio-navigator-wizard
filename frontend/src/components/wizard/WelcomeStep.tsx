import { Button } from '@/components/ui/button';
import { ArrowRight, TrendingUp, Shield, BarChart3, Target, Calculator, AlertTriangle, Check, Clock } from 'lucide-react';

interface WelcomeStepProps {
  onNext: () => void;
}

export const WelcomeStep = ({ onNext }: WelcomeStepProps) => {
  const features = [
    {
      icon: Shield,
      title: 'Risk Assessment',
      description: 'Discover your investment personality through our comprehensive risk profiler'
    },
    {
      icon: Calculator,
      title: 'Capital Planning',
      description: 'Set your investment amount and build a portfolio that fits your budget'
    },
    {
      icon: TrendingUp,
      title: 'Stock Selection',
      description: 'Choose from curated picks or search the entire market for your ideal investments'
    },
    {
      icon: BarChart3,
      title: 'Portfolio Optimization',
      description: 'See the efficient frontier and optimize your risk-return balance'
    },
    {
      icon: Target,
      title: 'Performance Analysis',
      description: 'Understand your expected returns and portfolio composition'
    },
    {
      icon: AlertTriangle,
      title: 'Stress Testing',
      description: 'Test your portfolio against historical crises and market scenarios'
    }
  ];

  const learnings = [
    'Your personal risk tolerance and investment style',
    'How to optimize your portfolio for the best risk-return ratio',
    'How your investments might perform during market stress',
    'Professional portfolio management techniques',
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <header className="max-w-2xl">
        <p className="text-sm font-medium text-primary">Portfolio Navigator</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">Welcome to Portfolio Wizard</h1>
        <p className="mt-3 text-base text-muted-foreground">
          Your complete guide to building, optimizing, and testing a custom investment portfolio.
          We'll walk you through every step, from understanding your risk tolerance to stress-testing
          your investments against real market scenarios.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((feature, index) => {
          const Icon = feature.icon;
          return (
            <div key={index} className="rounded-lg border bg-card p-4 shadow-card">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-md bg-primary/10">
                <Icon className="h-[18px] w-[18px] text-primary" aria-hidden="true" />
              </div>
              <h3 className="text-[15px] font-semibold text-foreground">{feature.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{feature.description}</p>
            </div>
          );
        })}
      </div>

      <div className="rounded-lg border bg-muted/40 p-5">
        <h3 className="text-[15px] font-semibold text-foreground">What You'll Learn</h3>
        <ul className="mt-3 grid gap-2 text-sm text-foreground sm:grid-cols-2">
          {learnings.map(item => (
            <li key={item} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
        <Button onClick={onNext} size="lg">
          Start Building Your Portfolio
          <ArrowRight className="h-5 w-5" />
        </Button>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Clock className="h-4 w-4" aria-hidden="true" />
          This process takes about 10-15 minutes to complete
        </p>
      </div>
    </div>
  );
};
