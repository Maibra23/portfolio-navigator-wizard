import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ArrowRight, TrendingUp, Shield, DollarSign, Info, BarChart3, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { WelcomeStep } from './wizard/WelcomeStep';
import { RiskProfiler } from './wizard/RiskProfiler';
import { CapitalInput } from './wizard/CapitalInput';
import { AppShell } from './app/AppShell';
import { LoadingState } from './app/LoadingState';
import { WizardStepper } from './app/WizardStepper';

export type RiskProfile = 'very-conservative' | 'conservative' | 'moderate' | 'aggressive' | 'very-aggressive' | null;

export interface PortfolioAllocation {
  symbol: string;
  allocation: number;
  name?: string;
  assetType?: 'stock' | 'bond' | 'etf';
}

export interface PortfolioMetrics {
  expectedReturn: number;
  risk: number;
  diversificationScore: number;
  sharpeRatio: number;
}

// Selected portfolio data from optimization step
export interface SelectedPortfolioData {
  source: 'current' | 'weights' | 'market';
  tickers: string[];
  weights: Record<string, number>;
  metrics: {
    expected_return: number;
    risk: number;
    sharpe_ratio: number;
  };
}

export interface WizardData {
  riskProfile: RiskProfile;
  capital: number;
  selectedStocks: PortfolioAllocation[];
  portfolioMetrics: PortfolioMetrics | null;
  selectedPortfolio: SelectedPortfolioData | null;
}

const STEPS = [
  { id: 'welcome', title: 'Welcome', icon: TrendingUp },
  { id: 'risk', title: 'Risk Profile', icon: Shield },
  { id: 'capital', title: 'Capital Input', icon: DollarSign },
  { id: 'stocks', title: 'Stock Selection', icon: TrendingUp },
  { id: 'optimization', title: 'Optimization', icon: BarChart3 },
  { id: 'stress-test', title: 'Stress Test', icon: Shield },
];

// Data-heavy steps get the wide content container; forms stay narrow
const WIDE_STEPS = new Set(['welcome', 'stocks', 'optimization', 'stress-test']);

// Heavy data steps load on demand so the first paint doesn't parse their code
const StockSelection = lazy(() => import('./wizard/StockSelection').then(m => ({ default: m.StockSelection })));
const PortfolioOptimization = lazy(() => import('./wizard/PortfolioOptimization').then(m => ({ default: m.PortfolioOptimization })));
const StressTest = lazy(() => import('./wizard/StressTest').then(m => ({ default: m.StressTest })));

const STORAGE_KEY = 'pnw:wizard:v1';

const EMPTY_WIZARD_DATA: WizardData = {
  riskProfile: null,
  capital: 0,
  selectedStocks: [],
  portfolioMetrics: null,
  selectedPortfolio: null,
};

// Restores {currentStep, wizardData} from sessionStorage; ignores anything that doesn't match the expected shape
const loadPersisted = (): { currentStep: number; wizardData: WizardData } | null => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const step = parsed?.currentStep;
    const data = parsed?.wizardData;
    if (
      !Number.isInteger(step) || step < 0 || step >= STEPS.length ||
      !data || typeof data !== 'object' ||
      typeof data.capital !== 'number' ||
      !Array.isArray(data.selectedStocks)
    ) {
      return null;
    }
    return {
      currentStep: step,
      wizardData: { ...EMPTY_WIZARD_DATA, ...data },
    };
  } catch {
    return null;
  }
};

export const PortfolioWizard = () => {
  const [initial] = useState(loadPersisted);
  const [currentStep, setCurrentStep] = useState(initial?.currentStep ?? 0);
  const [wizardData, setWizardData] = useState<WizardData>(initial?.wizardData ?? EMPTY_WIZARD_DATA);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ currentStep, wizardData }));
    } catch {
      // Storage unavailable (private mode / quota) — persistence is best-effort
    }
  }, [currentStep, wizardData]);

  const startOver = () => {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setWizardData(EMPTY_WIZARD_DATA);
    setCurrentStep(0);
  };

  const nextStep = () => {
    if (currentStep < STEPS.length - 1) {
      setCurrentStep(currentStep + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const goToStep = (index: number) => {
    // Back-navigation only; forward stays gated by each step's own Continue button
    if (index < currentStep) {
      setCurrentStep(index);
    }
  };

  const updateWizardData = useCallback((data: Partial<WizardData>) => {
    setWizardData(prev => ({ ...prev, ...data }));
  }, []);

  // Stable callbacks: StockSelection lists onMetricsUpdate as an effect dependency,
  // so a new function identity per render would re-run the effect in a loop
  const handleProfileUpdate = useCallback((riskProfile: RiskProfile) => updateWizardData({ riskProfile }), [updateWizardData]);
  const handleCapitalUpdate = useCallback((capital: number) => updateWizardData({ capital }), [updateWizardData]);
  const handleStocksUpdate = useCallback((selectedStocks: PortfolioAllocation[]) => updateWizardData({ selectedStocks }), [updateWizardData]);
  const handleMetricsUpdate = useCallback((portfolioMetrics: PortfolioMetrics | null) => updateWizardData({ portfolioMetrics }), [updateWizardData]);
  const handlePortfolioSelection = useCallback((selectedPortfolio: SelectedPortfolioData) => updateWizardData({ selectedPortfolio }), [updateWizardData]);

  const renderStep = () => {
    switch (STEPS[currentStep].id) {
      case 'welcome':
        return <WelcomeStep onNext={nextStep} />;
      case 'risk':
        return (
          <RiskProfiler
            onNext={nextStep}
            onPrev={prevStep}
            onProfileUpdate={handleProfileUpdate}
            currentProfile={wizardData.riskProfile}
          />
        );
      case 'capital':
        return (
          <CapitalInput
            onNext={nextStep}
            onPrev={prevStep}
            onCapitalUpdate={handleCapitalUpdate}
            currentCapital={wizardData.capital}
          />
        );
      case 'stocks':
        return (
          <StockSelection
            onNext={nextStep}
            onPrev={prevStep}
            onStocksUpdate={handleStocksUpdate}
            onMetricsUpdate={handleMetricsUpdate}
            selectedStocks={wizardData.selectedStocks}
            riskProfile={wizardData.riskProfile || 'moderate'}
            capital={wizardData.capital}
          />
        );
      case 'optimization':
        return (
          <PortfolioOptimization
            onNext={nextStep}
            onPrev={prevStep}
            selectedStocks={wizardData.selectedStocks}
            riskProfile={wizardData.riskProfile || 'moderate'}
            capital={wizardData.capital}
            portfolioMetrics={wizardData.portfolioMetrics}
            onPortfolioSelection={handlePortfolioSelection}
          />
        );
      case 'stress-test':
        return (
          <StressTest
            onNext={nextStep}
            onPrev={prevStep}
            selectedPortfolio={wizardData.selectedPortfolio}
            capital={wizardData.capital}
            riskProfile={wizardData.riskProfile || 'moderate'}
          />
        );
      default:
        return (
          <div className="text-center py-12">
            <h3 className="text-xl font-semibold mb-4">Step {currentStep + 1} - Coming Soon</h3>
            <p className="text-muted-foreground mb-6">This step is under development.</p>
            <div className="flex gap-4 justify-center">
              {currentStep > 0 && (
                <Button variant="outline" onClick={prevStep}>
                  Previous
                </Button>
              )}
              <Button onClick={nextStep} disabled={currentStep >= STEPS.length - 1}>
                Next Step
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </div>
          </div>
        );
    }
  };

  return (
    <AppShell
      nav={
        <Button asChild variant="ghost" size="sm">
          <Link to="/ticker-info">
            <Info className="h-4 w-4" />
            Ticker Info
          </Link>
        </Button>
      }
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <WizardStepper
            steps={STEPS}
            currentIndex={currentStep}
            onStepClick={goToStep}
          />
        </div>
        {currentStep > 0 && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" aria-label="Start over">
                <RotateCcw className="h-4 w-4" />
                <span className="hidden sm:inline">Start over</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Start over?</AlertDialogTitle>
                <AlertDialogDescription>
                  This clears your risk profile, capital, selected stocks and optimization choices, and returns you to the Welcome step.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={startOver}>Start over</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      {/* Main Wizard Content */}
      <div className={`${WIDE_STEPS.has(STEPS[currentStep].id) ? 'max-w-6xl' : 'max-w-3xl'} mx-auto px-4 sm:px-6 py-8`}>
        <Suspense fallback={<LoadingState message="Loading step…" />}>
          {renderStep()}
        </Suspense>
      </div>
    </AppShell>
  );
};