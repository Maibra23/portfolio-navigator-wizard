import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowRight, TrendingUp, Shield, DollarSign, Info, BarChart3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { WelcomeStep } from './wizard/WelcomeStep';
import { RiskProfiler } from './wizard/RiskProfiler';
import { CapitalInput } from './wizard/CapitalInput';
import { StockSelection } from './wizard/StockSelection';
import { PortfolioOptimization } from './wizard/PortfolioOptimization';
import { StressTest } from './wizard/StressTest';
import { AppShell } from './app/AppShell';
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
const WIDE_STEPS = new Set(['stocks', 'optimization', 'stress-test']);

export const PortfolioWizard = () => {
  const [currentStep, setCurrentStep] = useState(0);
  const [wizardData, setWizardData] = useState<WizardData>({
    riskProfile: null,
    capital: 0,
    selectedStocks: [],
    portfolioMetrics: null,
    selectedPortfolio: null,
  });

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

  const updateWizardData = (data: Partial<WizardData>) => {
    setWizardData(prev => ({ ...prev, ...data }));
  };

  const renderStep = () => {
    switch (STEPS[currentStep].id) {
      case 'welcome':
        return <WelcomeStep onNext={nextStep} />;
      case 'risk':
        return (
          <RiskProfiler
            onNext={nextStep}
            onPrev={prevStep}
            onProfileUpdate={(profile) => updateWizardData({ riskProfile: profile })}
            currentProfile={wizardData.riskProfile}
          />
        );
      case 'capital':
        return (
          <CapitalInput
            onNext={nextStep}
            onPrev={prevStep}
            onCapitalUpdate={(capital) => updateWizardData({ capital })}
            currentCapital={wizardData.capital}
          />
        );
      case 'stocks':
        return (
          <StockSelection
            onNext={nextStep}
            onPrev={prevStep}
            onStocksUpdate={(selectedStocks) => updateWizardData({ selectedStocks })}
            onMetricsUpdate={(metrics) => updateWizardData({ portfolioMetrics: metrics })}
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
            onPortfolioSelection={(portfolio) => {
              updateWizardData({ selectedPortfolio: portfolio });
            }}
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
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <WizardStepper
          steps={STEPS}
          currentIndex={currentStep}
          onStepClick={goToStep}
        />
      </div>

      {/* Main Wizard Content */}
      <div className={`${WIDE_STEPS.has(STEPS[currentStep].id) ? 'max-w-6xl' : 'max-w-3xl'} mx-auto px-4 sm:px-6 py-8`}>
        {renderStep()}
      </div>
    </AppShell>
  );
};