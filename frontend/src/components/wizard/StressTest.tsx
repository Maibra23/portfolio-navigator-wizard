/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { 
  LineChart, 
  AreaChart, 
  BarChart, 
  ComposedChart,
  ResponsiveContainer, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  Line, 
  Area, 
  Bar,
  ReferenceDot,
  ReferenceLine,
  Cell
} from 'recharts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { StepShell, ContextChip } from '@/components/app/StepShell';
import { StatCard } from '@/components/app/StatCard';
import { MetricChip } from '@/components/app/MetricChip';
import { Gauge } from '@/components/app/Gauge';
import { InfoTip } from '@/components/app/InfoTip';
import { SectionHeader } from '@/components/app/SectionHeader';
import { SeriesMarker } from '@/components/app/SeriesMarker';
import { chartDefaults } from '@/lib/chartTheme';
import { area, direction, event as eventColors, eventColor, marker, projection, threshold, threshold as thresholdRoles } from '@/lib/seriesColors';
import { ChartLegend } from '@/components/app/ChartLegend';
import { PercentileStrip } from '@/components/app/PercentileStrip';
import { ProbabilityList } from '@/components/app/ProbabilityList';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingState } from '@/components/app/LoadingState';
import { InlineAlert } from '@/components/app/InlineAlert';
import { ErrorPanel } from '@/components/app/ErrorPanel';
import { formatSEK } from '@/lib/format';
import { Tooltip as UITooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { 
  Shield, 
  TrendingDown, 
  TrendingUp, 
  AlertTriangle, 
  CheckCircle, 
  ArrowRight, 
  ArrowLeft,
  Loader2,
  Info,
  BarChart3,
  Activity,
  AlertCircle,
  Building2,
  Check,
  Download,
  Share2,
  Settings,
  Zap,
  Calendar,
  GitCompare,
  FileText
} from 'lucide-react';

interface SelectedPortfolioData {
  source: 'current' | 'weights' | 'market';
  tickers: string[];
  weights: Record<string, number>;
  metrics: {
    expected_return: number;
    risk: number;
    sharpe_ratio: number;
  };
}

interface StressTestProps {
  onNext: () => void;
  onPrev: () => void;
  selectedPortfolio: SelectedPortfolioData | null;
  capital: number;
  riskProfile: string;
}

export const StressTest: React.FC<StressTestProps> = ({
  onNext,
  onPrev,
  selectedPortfolio,
  capital,
  riskProfile
}) => {
  const [selectedScenario, setSelectedScenario] = useState<string | null>('covid19');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingStep, setLoadingStep] = useState('');
  const [stressTestResults, setStressTestResults] = useState<{
    portfolio_summary: any;
    scenarios: {
      covid19?: any;
      '2008_crisis'?: any;
    };
    resilience_score: number;
    overall_assessment: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeScenario, setActiveScenario] = useState<string | null>(null);
  const [whatIfResults, setWhatIfResults] = useState<any>(null);
  const [whatIfLoading, setWhatIfLoading] = useState(false);
  const [whatIfParams, setWhatIfParams] = useState({
    volatility_multiplier: 2.0,
    return_adjustment: -0.15,
    time_horizon_months: 12
  });
  const [showComparison, setShowComparison] = useState(false);
  const [hypotheticalParams, setHypotheticalParams] = useState({
    scenario_type: 'tech_crash',
    market_decline: -30,
    sector_impact: 'technology',
    duration_months: 6,
    recovery_rate: 'moderate'
  });
  const [hypotheticalResults, setHypotheticalResults] = useState<any>(null);
  const [hypotheticalLoading, setHypotheticalLoading] = useState(false);
  const [activeView, setActiveView] = useState<'overview' | 'comparison' | 'monte-carlo' | 'what-if' | 'hypothetical' | 'timeline'>('overview');
  const [selectedTimelineEvent, setSelectedTimelineEvent] = useState<any>(null);
  // Toggle states for Interactive Timeline legend
  const [visibleEventTypes, setVisibleEventTypes] = useState<{
    crisis: boolean;
    policy: boolean;
    recovery: boolean;
    warning: boolean;
  }>({
    crisis: true,
    policy: true,
    recovery: true,
    warning: true
  });
  const [showRecoveryThresholds, setShowRecoveryThresholds] = useState(true);
  const [showRecoveryThresholdsOverview, setShowRecoveryThresholdsOverview] = useState(true);

  // Cache warm-up: Pre-warm Redis cache when portfolio is available
  React.useEffect(() => {
    if (selectedPortfolio && selectedPortfolio.tickers && selectedPortfolio.tickers.length > 0) {
      // Warm cache in background (non-blocking)
      fetch('/api/portfolio/warm-tickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tickers: selectedPortfolio.tickers })
      }).catch(() => {
        // Silently fail - cache warm-up is optional
      });
    }
  }, [selectedPortfolio]);

  // Key market events for interactive timeline annotations
  const crisisEvents = {
    covid19: [
      { date: '2020-02', event: 'WHO declares COVID-19 pandemic concerns', type: 'warning' },
      { date: '2020-03', event: 'Fed emergency rate cut to 0%', type: 'policy' },
      { date: '2020-03', event: 'Market circuit breakers triggered 4x', type: 'crisis' },
      { date: '2020-04', event: 'Fed launches $2.3T lending programs', type: 'policy' },
      { date: '2020-06', event: 'Markets recover to pre-crisis levels', type: 'recovery' }
    ],
    '2008_crisis': [
      { date: '2008-03', event: 'Bear Stearns collapse', type: 'crisis' },
      { date: '2008-09', event: 'Lehman Brothers bankruptcy', type: 'crisis' },
      { date: '2008-10', event: 'Fed slashes rates, TARP announced', type: 'policy' },
      { date: '2009-03', event: 'Market bottom reached', type: 'bottom' },
      { date: '2009-06', event: 'Recovery begins', type: 'recovery' }
    ]
  };

  const handleRunStressTest = async () => {
    if (!selectedPortfolio || !selectedScenario) return;
    
    // Validation
    if (!selectedPortfolio.tickers || selectedPortfolio.tickers.length < 2) {
      setError('Portfolio must contain at least 2 tickers for stress testing');
      return;
    }
    
    if (!selectedPortfolio.weights || Object.keys(selectedPortfolio.weights).length === 0) {
      setError('Portfolio weights are required for stress testing');
      return;
    }
    
    setIsLoading(true);
    setError(null);
    setLoadingProgress(0);
    setLoadingStep('Initializing analysis...');
    
    // Simulate progress updates
    let progressInterval: NodeJS.Timeout | null = setInterval(() => {
      setLoadingProgress(prev => {
        if (prev < 90) {
          const steps = [
            'Fetching historical data...',
            'Calculating portfolio values...',
            'Analyzing crisis period...',
            'Computing risk metrics...',
            'Running Monte Carlo simulation...',
            'Finalizing results...'
          ];
          const stepIndex = Math.floor((prev / 90) * steps.length);
          setLoadingStep(steps[stepIndex] || 'Processing...');
          return prev + 10;
        }
        return prev;
      });
    }, 500);
    
    try {
      const response = await fetch('/api/portfolio/stress-test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tickers: selectedPortfolio.tickers,
          weights: selectedPortfolio.weights,
          scenarios: [selectedScenario],
          capital: capital,
          risk_profile: riskProfile,
        }),
      });
      
      if (progressInterval) {
        clearInterval(progressInterval);
        progressInterval = null;
      }
      setLoadingProgress(100);
      setLoadingStep('Complete!');
      
      if (!response.ok) {
        let errorMessage = 'Failed to run stress test';
        try {
          const errorData = await response.json();
          errorMessage = errorData.detail || errorData.message || errorMessage;
        } catch {
          // If response is not JSON, use status text
          errorMessage = response.statusText || errorMessage;
        }
        throw new Error(errorMessage);
      }
      
      const data = await response.json();
      
      // Validate response structure
      if (!data || !data.scenarios || Object.keys(data.scenarios).length === 0) {
        throw new Error('No scenario results returned from server');
      }
      
      setStressTestResults(data);
      setActiveScenario(selectedScenario);
    } catch (err: any) {
      console.error('Stress test error:', err);
      setError(err.message || 'An error occurred while running stress tests. Please try again.');
      if (progressInterval) {
        clearInterval(progressInterval);
        progressInterval = null;
      }
      setLoadingProgress(0);
      setLoadingStep('');
    } finally {
      setIsLoading(false);
      setTimeout(() => {
        setLoadingProgress(0);
        setLoadingStep('');
      }, 500);
    }
  };
  
  const handleExportResults = () => {
    if (!stressTestResults) return;
    
    // Create CSV content
    const csvRows = [];
    csvRows.push('Portfolio Stress Test Results');
    csvRows.push('');
    csvRows.push('Portfolio Summary');
    csvRows.push(`Tickers,${stressTestResults.portfolio_summary.tickers.join(';')}`);
    csvRows.push(`Capital,${stressTestResults.portfolio_summary.capital}`);
    csvRows.push(`Risk Profile,${stressTestResults.portfolio_summary.risk_profile}`);
    csvRows.push('');
    csvRows.push('Resilience Score');
    csvRows.push(`Score,${stressTestResults.resilience_score}`);
    csvRows.push(`Assessment,${stressTestResults.overall_assessment}`);
    csvRows.push('');
    
    // Add scenario data
    Object.entries(stressTestResults.scenarios).forEach(([scenario, data]: [string, any]) => {
      csvRows.push(`${data.scenario_name || scenario}`);
      csvRows.push(`Total Return,${(data.metrics.total_return * 100).toFixed(2)}%`);
      csvRows.push(`Max Drawdown,${(data.metrics.max_drawdown * 100).toFixed(2)}%`);
      csvRows.push(`Recovery Months,${data.metrics.recovery_months || 'N/A'}`);
      csvRows.push('');
    });
    
    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stress-test-results-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  // Lets clickable cards respond to Enter/Space like buttons
  const activateOnKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.currentTarget.click();
    }
  };

  const getResilienceColor = (score: number) => {
    if (score >= 70) return 'text-gain';
    if (score >= 50) return 'text-warning';
    return 'text-loss';
  };

  const getResilienceBadgeColor = (score: number) => {
    if (score >= 70) return 'bg-gain';
    if (score >= 50) return 'bg-warning';
    return 'bg-loss';
  };

  const getResilienceLabel = (score: number) => {
    if (score >= 70) return 'Strong';
    if (score >= 50) return 'Moderate';
    return 'Weak';
  };

  return (
    <StepShell
      width="wide"
      icon={<Shield />}
      title="Portfolio Stress Test"
      description="Test your portfolio's resilience during historical market crises"
      chips={
        <>
          <ContextChip label="Risk profile" value={riskProfile} />
          <ContextChip label="Capital" value={formatSEK(capital)} />
          {selectedPortfolio && (
            <ContextChip
              label="Portfolio"
              value={selectedPortfolio.source === 'current' ? 'Current' : selectedPortfolio.source === 'weights' ? 'Weights-Optimized' : 'Market-Optimized'}
            />
          )}
        </>
      }
      footer={
        <>
            <Button variant="outline" onClick={onPrev}>
              <ArrowLeft className="h-4 w-4" />
              Previous
            </Button>
            <div className="flex gap-2">
              {stressTestResults && (
                <Button variant="outline" onClick={() => {
                  setStressTestResults(null);
                  setSelectedScenario('covid19');
                  setError(null);
                }}>
                  Run Again
                </Button>
              )}
              <Button 
                onClick={onNext}
              >
                {stressTestResults ? 'Complete & Proceed' : 'Skip Stress Test'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
        </>
      }
    >
          {/* Error Display */}
          {error && <ErrorPanel message={error} />}

          {/* Step Indicator - Progressive Disclosure */}
          <ol className="flex flex-wrap items-center justify-center gap-3 pb-6 border-b" aria-label="Stress test progress">
            {[
              { label: 'Select Scenario', done: !!selectedScenario, active: !selectedScenario },
              { label: 'Run Test', done: !!stressTestResults, active: isLoading },
              { label: 'Review Results', done: !!stressTestResults, active: false },
            ].map((stepItem, idx, all) => (
              <li key={stepItem.label} className="flex items-center gap-3">
                <span className="flex items-center gap-2">
                  <span
                    className={`tabular flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold ${
                      stepItem.done
                        ? 'border-primary bg-primary text-primary-foreground'
                        : stepItem.active
                          ? 'border-primary bg-surface text-primary ring-4 ring-primary/15'
                          : 'border-border bg-surface text-muted-foreground'
                    }`}
                  >
                    {stepItem.active && isLoading && idx === 1
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : stepItem.done ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                  </span>
                  <span className={`text-sm ${stepItem.done || stepItem.active ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                    {stepItem.label}
                  </span>
                </span>
                {idx < all.length - 1 && <span aria-hidden="true" className="h-px w-8 bg-border" />}
              </li>
            ))}
          </ol>

          {/* Scenario Selection */}
          {!stressTestResults && (
            <div className="space-y-4">
              <div className="text-center">
                <h3 className="text-lg font-semibold mb-2">Select Stress Test Scenario</h3>
                <p className="text-sm text-muted-foreground">
                  Choose one scenario to test your portfolio's resilience
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* COVID-19 Scenario Card */}
                <Card 
                  className={`cursor-pointer transition-all ${
                    selectedScenario === 'covid19' 
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
                      : 'hover:border-primary/40'
                  } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                  onClick={() => setSelectedScenario('covid19')}
                  role="radio"
                  aria-checked={selectedScenario === 'covid19'}
                  tabIndex={0}
                  onKeyDown={activateOnKey}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          {selectedScenario === 'covid19' && (
                            <CheckCircle className="h-5 w-5 text-primary" />
                          )}
                          <AlertCircle className="h-5 w-5 text-primary" />
                          <h3 className="font-semibold text-lg">2020 COVID-19 Crash</h3>
                        </div>
                        <p className="text-xs text-muted-foreground mb-3">
                          Fastest market crash in modern history (Feb-Apr 2020). Tests rapid volatility and recovery capability.
                        </p>
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <div>• Crisis Duration: 3 months</div>
                          <div>• Recovery Pattern: V-shaped</div>
                          <div>• Volatility: High</div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* 2008 Crisis Scenario Card */}
                <Card 
                  className={`cursor-pointer transition-all ${
                    selectedScenario === '2008_crisis' 
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
                      : 'hover:border-primary/40'
                  } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                  onClick={() => setSelectedScenario('2008_crisis')}
                  role="radio"
                  aria-checked={selectedScenario === '2008_crisis'}
                  tabIndex={0}
                  onKeyDown={activateOnKey}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          {selectedScenario === '2008_crisis' && (
                            <CheckCircle className="h-5 w-5 text-primary" />
                          )}
                          <Building2 className="h-5 w-5 text-warning" />
                          <h3 className="font-semibold text-lg">2008 Financial Crisis</h3>
                        </div>
                        <p className="text-xs text-muted-foreground mb-3">
                          Most severe crisis since Great Depression (Sep 2008 - Mar 2010). Tests prolonged drawdown and correlation breakdown.
                        </p>
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <div>• Crisis Duration: 18 months</div>
                          <div>• Recovery Pattern: Prolonged</div>
                          <div>• Correlation Breakdown: Yes</div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Options */}
              <div className="flex flex-col gap-3 pt-4">
                {/* Progress Indicator */}
                {isLoading && (
                  <div className="space-y-2 rounded-lg border bg-muted/40 p-3" aria-live="polite">
                    <LoadingState variant="inline" message={loadingStep || 'Running stress test…'} />
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/60" />
                    </div>
                    <p className="text-xs text-muted-foreground">Steps shown are estimates; the analysis usually finishes within a few seconds.</p>
                  </div>
                )}
                
                {/* Run Button */}
                <div className="flex justify-center pt-2">
                  <Button
                    onClick={handleRunStressTest}
                    disabled={!selectedScenario || isLoading || !selectedPortfolio}
                    className="min-w-[200px]"
                    size="lg"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                        Running Stress Test...
                      </>
                    ) : (
                      <>
                        <Shield className="mr-2 h-5 w-5" />
                        Run Selected Scenario
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {!selectedPortfolio && (
                <InlineAlert tone="info" title="Please select a portfolio in the Optimization step before running stress tests." />
              )}
            </div>
          )}

          {/* Results Display */}
          {stressTestResults && (
            <div className="space-y-6">
              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowComparison(!showComparison)}
                    disabled={Object.keys(stressTestResults.scenarios).length < 2}
                  >
                    <GitCompare className="h-4 w-4 mr-2" />
                    {showComparison ? 'Hide Comparison' : 'Show Comparison'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportResults}
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Export Results
                  </Button>
                </div>
                <Badge variant="outline" className="text-sm">
                  Processing Time: {stressTestResults.processing_time_seconds}s
                </Badge>
              </div>
              
              {/* View Tabs */}
              <Tabs value={activeView} onValueChange={(v) => setActiveView(v as any)}>
                <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto sm:grid sm:grid-cols-6">
                  <TabsTrigger value="overview" className="flex shrink-0 items-center gap-1.5 text-xs" aria-label="Overview" title="Overview">
                    <FileText className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Overview</span>
                  </TabsTrigger>
                  <TabsTrigger value="timeline" className="flex shrink-0 items-center gap-1.5 text-xs" aria-label="Timeline" title="Timeline">
                    <Calendar className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Timeline</span>
                  </TabsTrigger>
                  <TabsTrigger value="comparison" className="flex shrink-0 items-center gap-1.5 text-xs" aria-label="Compare" title="Compare" disabled={!showComparison || Object.keys(stressTestResults.scenarios).length < 2}>
                    <GitCompare className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Compare</span>
                  </TabsTrigger>
                  <TabsTrigger value="monte-carlo" className="flex shrink-0 items-center gap-1.5 text-xs" aria-label="Monte Carlo" title="Monte Carlo">
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Monte Carlo</span>
                  </TabsTrigger>
                  <TabsTrigger value="what-if" className="flex shrink-0 items-center gap-1.5 text-xs" aria-label="What-If" title="What-If">
                    <Zap className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">What-If</span>
                  </TabsTrigger>
                  <TabsTrigger value="hypothetical" className="flex shrink-0 items-center gap-1.5 text-xs" aria-label="Scenarios" title="Scenarios">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Scenarios</span>
                  </TabsTrigger>
                </TabsList>
                
                {/* Overview Tab */}
                <TabsContent value="overview" className="space-y-6 mt-6">
                  {/* Portfolio Summary Card */}
                  <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center justify-between">
                    <span>Portfolio Summary</span>
                    <Badge variant="outline" className="text-xs">
                      {selectedPortfolio!.source === 'current' ? 'Current Portfolio' : 
                       selectedPortfolio!.source === 'weights' ? 'Weights-Optimized' : 
                       'Market-Optimized'}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="mb-4">
                    <div className="text-sm text-muted-foreground mb-2">
                      <strong className="text-foreground">Tickers:</strong> {selectedPortfolio!.tickers.join(', ')}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Portfolio forwarded from Recommendations tab ({selectedPortfolio!.tickers.length} holdings)
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <StatCard
                      label="Expected Return"
                      value={`${(selectedPortfolio!.metrics.expected_return * 100).toFixed(1)}%`}
                      tone={selectedPortfolio!.metrics.expected_return < 0 ? 'loss' : 'gain'}
                    />
                    <StatCard
                      label="Risk Level"
                      value={`${(selectedPortfolio!.metrics.risk * 100).toFixed(1)}%`}
                    />
                    <StatCard
                      label="Sharpe Ratio"
                      value={selectedPortfolio!.metrics.sharpe_ratio.toFixed(2)}
                    />
                  </div>
                </CardContent>
              </Card>

                  {/* Resilience Score Card */}
                  <section className="rounded-lg border bg-card p-4 shadow-card sm:p-5">
                    <SectionHeader icon={<Shield />} title="Portfolio Resilience Score" description="How well the portfolio held up across the stress scenario, on a 0–100 scale." />
                    <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
                      <Gauge value={Math.min(100, Math.max(0, stressTestResults.resilience_score))} strong={70} moderate={50} label="Resilience score" />
                      <div className="min-w-0 flex-1">
                        <span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold text-white ${getResilienceBadgeColor(stressTestResults.resilience_score)}`}>
                          {getResilienceLabel(stressTestResults.resilience_score)} Resilience
                        </span>
                        <p className="mt-3 text-sm text-foreground">
                          {stressTestResults.overall_assessment}
                        </p>
                      </div>
                    </div>
                  </section>
                  
                  {/* Scenario Results - Show based on selected scenario */}
                  {selectedScenario === 'covid19' && stressTestResults.scenarios.covid19 && (
                    <Card className="overflow-hidden border-t-[3px] border-t-info shadow-card">
                      <CardHeader>
                        <CardTitle className="text-lg flex items-center gap-2">
                          <Activity className="h-5 w-5 text-primary" />
                          2020 COVID-19 Crash Analysis
                        </CardTitle>
                        <p className="text-sm text-muted-foreground">
                          Period: {stressTestResults.scenarios.covid19.period.start} to {stressTestResults.scenarios.covid19.period.end}
                        </p>
                      </CardHeader>
                      <CardContent className="space-y-6">
                        {/* Key Metrics - Compact Horizontal Layout */}
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <MetricChip
                            label="Total Return"
                            tone={stressTestResults.scenarios.covid19.metrics.total_return < 0 ? "loss" : "gain"}
                            tooltip={<>
                              Total return over the entire crisis period (from start to end date). Positive values indicate portfolio growth despite the crisis.
                            </>}
                            value={<>
                              {(stressTestResults.scenarios.covid19.metrics.total_return * 100).toFixed(1)}%
                            </>}
                          />
                          
                          <MetricChip
                            label="Max Drawdown"
                            tone="loss"
                            tooltip={<>
                              <div className="font-semibold mb-1">Maximum Drawdown</div>
                                <div className="mb-2">Maximum decline from pre-crisis peak to crisis trough.</div>
                                <div className="mb-1"><strong>Calculation:</strong> (Trough Value - Peak Value) / Peak Value</div>
                                <div className="mb-1"><strong>Peak:</strong> Portfolio value at crisis start (or max before crisis)</div>
                                <div className="mb-1"><strong>Trough:</strong> Minimum value during crisis period</div>
                                <div className="text-warning mt-2">Only shown if drawdown exceeds 3% threshold</div>
                            </>}
                            value={<>
                              {(stressTestResults.scenarios.covid19.metrics.max_drawdown * 100).toFixed(1)}%
                            </>}
                          />
                          
                          <MetricChip
                            label="Recovery Time"
                            tone="default"
                            tooltip={<>
                              <div className="font-semibold mb-1">Recovery Time to Peak</div>
                                <div className="mb-2">Time to recover to 100% of pre-crisis peak value (full recovery).</div>
                                <div className="mb-1"><strong>If Recovered:</strong> Actual months from trough to peak</div>
                                <div className="mb-1"><strong>If Not Recovered:</strong> Projected months based on current trajectory (realistic scenario)</div>
                                <div className="mb-1"><strong>Target:</strong> 100% of peak (full recovery)</div>
                                <div className="text-warning mt-2">Only calculated if drawdown exceeds 3% threshold</div>
                            </>}
                            value={<>
                              {stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant 
                                ? (stressTestResults.scenarios.covid19.metrics.recovered
                                    ? `${stressTestResults.scenarios.covid19.metrics.recovery_months} mo`
                                    : stressTestResults.scenarios.covid19.metrics.trajectory_projections?.realistic_months
                                      ? `${stressTestResults.scenarios.covid19.metrics.trajectory_projections.realistic_months.toFixed(1)} mo (proj)`
                                      : 'N/A')
                                : 'N/A'}
                            </>}
                          />
                          
                          <MetricChip
                            label="Pattern"
                            tone="default"
                            tooltip={<>
                              V-shaped: Quick recovery (&lt;6 months). U-shaped: Moderate recovery (6-12 months). L-shaped: Slow or no recovery (&gt;12 months).
                            </>}
                            value={<>
                              {stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant
                                ? stressTestResults.scenarios.covid19.metrics.recovery_pattern.replace(' (projected)', '')
                                : 'N/A'}
                            </>}
                          />
                          
                          {stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant && 
                           stressTestResults.scenarios.covid19.metrics.recovery_needed_pct !== undefined && (
                            <MetricChip
                              label="Recovery Needed"
                              tone="warning"
                              tooltip={<>
                                <div className="font-semibold mb-1">Recovery Needed</div>
                                  <div className="mb-2">Percentage increase needed to restore portfolio to pre-crisis peak value.</div>
                                  <div className="mb-1"><strong>Calculation:</strong> ((Peak Value - Current Value) / Peak Value) × 100</div>
                                  <div className="mb-1"><strong>Peak:</strong> Portfolio value at crisis start</div>
                                  <div className="mb-1"><strong>Current:</strong> Latest portfolio value</div>
                                  <div className="text-warning mt-2">Only shown if drawdown exceeds 3% threshold</div>
                              </>}
                              value={<>
                                {stressTestResults.scenarios.covid19.metrics.recovery_needed_pct.toFixed(1)}%
                              </>}
                            />
                          )}
                          
                          {/* Projections - Only show if recovery is needed (recovery_needed_pct > 0) */}
                          {stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant && 
                           stressTestResults.scenarios.covid19.metrics.recovery_needed_pct > 0 &&
                           stressTestResults.scenarios.covid19.metrics.trajectory_projections && (
                            <div className="flex items-center gap-2 rounded-md border bg-card px-3 py-2">
                              <span className="text-xs font-medium text-muted-foreground">Projections</span>
                              <UITooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-muted-foreground cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent className="w-64 p-3 text-xs">
                                  <div className="font-semibold mb-1">Trajectory Projections</div>
                                  <div className="mb-2">Estimated months to reach peak value based on current trend analysis.</div>
                                  <div className="mb-1"><strong>Realistic:</strong> Mean projection based on linear regression</div>
                                  <div className="mb-1"><strong>Optimistic:</strong> Upper bound (faster recovery)</div>
                                  <div className="mb-1"><strong>Pessimistic:</strong> Lower bound (slower recovery)</div>
                                  <div className="text-warning mt-2">Based on last 6 months trend</div>
                                </TooltipContent>
                              </UITooltip>
                              <span className="tabular text-xs font-medium" style={{ color: projection.optimistic }}>
                                {stressTestResults.scenarios.covid19.metrics.trajectory_projections.optimistic_months 
                                  ? `O:${stressTestResults.scenarios.covid19.metrics.trajectory_projections.optimistic_months.toFixed(1)}`
                                  : 'O:N/A'}
                              </span>
                              <span className="tabular text-xs font-semibold" style={{ color: projection.realistic }}>
                                {stressTestResults.scenarios.covid19.metrics.trajectory_projections.realistic_months 
                                  ? `R:${stressTestResults.scenarios.covid19.metrics.trajectory_projections.realistic_months.toFixed(1)}`
                                  : 'R:N/A'}
                              </span>
                              <span className="tabular text-xs font-medium" style={{ color: projection.pessimistic }}>
                                {stressTestResults.scenarios.covid19.metrics.trajectory_projections.pessimistic_months 
                                  ? `P:${stressTestResults.scenarios.covid19.metrics.trajectory_projections.pessimistic_months.toFixed(1)}`
                                  : 'P:N/A'}
                              </span>
                            </div>
                          )}
                          {/* Show message when portfolio already recovered above peak */}
                          {stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant && 
                           stressTestResults.scenarios.covid19.metrics.recovery_needed_pct <= 0 && (
                            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-gain/5 border border-gain/30">
                              <CheckCircle className="h-4 w-4 text-gain" />
                              <span className="text-xs text-gain font-medium">Already above peak - projections N/A</span>
                            </div>
                          )}
                        </div>

                        {/* Portfolio Value Timeline Chart */}
                        {stressTestResults.scenarios.covid19.monthly_performance && 
                         stressTestResults.scenarios.covid19.monthly_performance.length > 0 && (
                          <div className="space-y-3 rounded-lg border p-4">
                            <div>
                              <h4 className="text-[15px] font-semibold text-foreground">Portfolio Value Over Time</h4>
                              <p className="text-[13px] text-muted-foreground">Monthly portfolio value with peak, trough and recovery markers; dashed lines show projected recovery paths.</p>
                            </div>
                            <div role="img" aria-label="Portfolio value over time during the COVID-19 crash, with projected recovery paths" className="h-72 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <ComposedChart 
                                  data={(() => {
                                    // Normalize data so January 2020 starts at 100%
                                    const jan2020Value = stressTestResults.scenarios.covid19.monthly_performance.find((m: any) => m.month === '2020-01')?.value || 1.0;
                                    const normalizationFactor = 1.0 / jan2020Value;
                                    
                                    const baseData = stressTestResults.scenarios.covid19.monthly_performance.map((m: any) => ({
                                      date: m.month,
                                      value: ((m.value || 0) * normalizationFactor) * 100,
                                      return: (m.return || 0) * 100,
                                      optimistic: null,
                                      realistic: null,
                                      pessimistic: null
                                    }));
                                    
                                    // Ensure peak/trough dates exist in chart data for ReferenceDot rendering
                                    // This handles cases where dates might be slightly off or missing
                                    if (stressTestResults.scenarios.covid19.peaks_troughs?.peak) {
                                      const peakDate = stressTestResults.scenarios.covid19.peaks_troughs.peak.date?.substring(0, 7) || '';
                                      if (peakDate && !baseData.find((d: any) => d.date === peakDate)) {
                                        // Peak date not in data - find closest month or insert
                                        const peakValue = ((stressTestResults.scenarios.covid19.peaks_troughs.peak.value || 0) * normalizationFactor) * 100;
                                        baseData.push({ date: peakDate, value: peakValue, return: null, optimistic: null, realistic: null, pessimistic: null });
                                        baseData.sort((a: any, b: any) => a.date.localeCompare(b.date));
                                      }
                                    }
                                    
                                    if (stressTestResults.scenarios.covid19.peaks_troughs?.trough) {
                                      const troughDate = stressTestResults.scenarios.covid19.peaks_troughs.trough.date?.substring(0, 7) || '';
                                      if (troughDate && !baseData.find((d: any) => d.date === troughDate)) {
                                        const troughValue = ((stressTestResults.scenarios.covid19.peaks_troughs.trough.value || 0) * normalizationFactor) * 100;
                                        baseData.push({ date: troughDate, value: troughValue, return: null, optimistic: null, realistic: null, pessimistic: null });
                                        baseData.sort((a: any, b: any) => a.date.localeCompare(b.date));
                                      }
                                    }
                                    
                                    // Add trajectory data if available
                                    // Projection lines should start from the end of the portfolio value line
                                    if (stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant && 
                                        stressTestResults.scenarios.covid19.metrics.trajectory_projections?.trajectory_data &&
                                        stressTestResults.scenarios.covid19.metrics.trajectory_projections.trajectory_data.length > 0) {
                                      const lastDataPoint = baseData[baseData.length - 1];
                                      const lastDate = lastDataPoint?.date;
                                      const lastValue = lastDataPoint?.value; // This is the last actual portfolio value
                                      
                                      if (lastDate && lastValue !== null && lastValue !== undefined) {
                                        const [year, month] = lastDate.split('-').map(Number);
                                        
                                        // First point: connect to the last actual portfolio value
                                        // This ensures smooth connection from actual data to projections
                                        const firstProjectionPoint = stressTestResults.scenarios.covid19.metrics.trajectory_projections.trajectory_data[0];
                                        baseData.push({
                                          date: lastDate, // Same date as last actual point
                                          value: lastValue, // Keep actual value for smooth connection
                                          return: null,
                                          optimistic: (firstProjectionPoint?.optimistic || 0) * 100,
                                          realistic: (firstProjectionPoint?.realistic || 0) * 100,
                                          pessimistic: (firstProjectionPoint?.pessimistic || 0) * 100
                                        });
                                        
                                        // Add remaining projection points
                                        stressTestResults.scenarios.covid19.metrics.trajectory_projections.trajectory_data.slice(1).forEach((point: any, idx: number) => {
                                          const futureMonth = month + idx + 2; // +2 because we already added first point
                                          const futureYear = year + Math.floor((futureMonth - 1) / 12);
                                          const futureMonthNormalized = ((futureMonth - 1) % 12) + 1;
                                          const futureDate = `${futureYear}-${String(futureMonthNormalized).padStart(2, '0')}`;
                                          
                                          baseData.push({
                                            date: futureDate,
                                            value: null, // No actual value, only projections
                                            return: null,
                                            optimistic: (point.optimistic || 0) * 100,
                                            realistic: (point.realistic || 0) * 100,
                                            pessimistic: (point.pessimistic || 0) * 100
                                          });
                                        });
                                      }
                                    }
                                    
                                    return baseData;
                                  })()}
                                  margin={{ left: 10, right: 10, top: 10, bottom: 10 }}
                                >
                                  <CartesianGrid {...chartDefaults.grid} horizontal={false} />
                                  <XAxis 
                                    dataKey="date" 
                                    allowDuplicatedCategory={false}
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    label={{ value: 'Month', position: 'insideBottom', offset: -5, ...chartDefaults.axisLabel }}
                                  />
                                  <YAxis 
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    tickFormatter={(value) => `${value.toFixed(0)}%`}
                                    label={{ value: 'Portfolio Value (%)', angle: -90, position: 'left', offset: 0, style: { textAnchor: 'middle' }, ...chartDefaults.axisLabel }}
                                    domain={[(dataMin: number) => Math.floor(dataMin - 6), (dataMax: number) => Math.ceil(dataMax + 4)]}
                                    width={70}
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    formatter={(value: number) => [`${value.toFixed(1)}%`, 'Portfolio Value']}
                                    labelFormatter={(label) => `Month: ${label}`}
                                  />
                                  <Area 
                                    type="monotone" 
                                    dataKey="value" 
                                    stroke={area.value}
                                    fill={area.valueFill}
                                    fillOpacity={0.12}
                                    strokeWidth={2}
                                  />
                                  {/* Recovery Threshold Lines removed from Portfolio Value Over Time - only show in Interactive Timeline */}
                                  {/* Trajectory Projection Lines - Smooth lines starting from end of portfolio value */}
                                  {stressTestResults.scenarios.covid19.metrics.max_drawdown_data?.is_significant && 
                                   stressTestResults.scenarios.covid19.metrics.trajectory_projections?.trajectory_data &&
                                   stressTestResults.scenarios.covid19.metrics.trajectory_projections.trajectory_data.length > 0 && (
                                    <>
                                      {/* Optimistic Trajectory - Smooth line */}
                                      <Line 
                                        dataKey="optimistic"
                                        stroke={projection.optimistic}
                                        strokeDasharray="4 4"
                                        strokeWidth={1.5}
                                        dot={false}
                                        connectNulls={true}
                                        type="monotone"
                                        isAnimationActive={false}
                                        name="Optimistic"
                                      />
                                      {/* Realistic Trajectory - Smooth line */}
                                      <Line 
                                        dataKey="realistic"
                                        stroke={projection.realistic}
                                        strokeDasharray="4 4"
                                        strokeWidth={2}
                                        dot={false}
                                        connectNulls={true}
                                        type="monotone"
                                        isAnimationActive={false}
                                        name="Realistic"
                                      />
                                      {/* Pessimistic Trajectory - Smooth line */}
                                      <Line 
                                        dataKey="pessimistic"
                                        stroke={projection.pessimistic}
                                        strokeDasharray="4 4"
                                        strokeWidth={1.5}
                                        dot={false}
                                        connectNulls={true}
                                        type="monotone"
                                        isAnimationActive={false}
                                        name="Pessimistic"
                                      />
                                    </>
                                  )}
                                  {(() => {
                                    // Calculate both peak and trough values first to detect overlap
                                    const jan2020Value = stressTestResults.scenarios.covid19.monthly_performance.find((m: any) => m.month === '2020-01')?.value || 1.0;
                                    const normalizationFactor = 1.0 / jan2020Value;
                                    
                                    const peak = stressTestResults.scenarios.covid19.peaks_troughs?.peak;
                                    const trough = stressTestResults.scenarios.covid19.peaks_troughs?.trough;
                                    
                                    if (!peak && !trough) return null;
                                    
                                    let peakValue = 0;
                                    let troughValue = 0;
                                    let peakDate = '';
                                    let troughDate = '';
                                    
                                    if (peak) {
                                      const peakDateFull = peak.date || '';
                                      peakDate = peakDateFull.length >= 7 ? peakDateFull.substring(0, 7) : peakDateFull;
                                      const peakValueRaw = peak.value || 1.0;
                                      peakValue = (peakValueRaw * normalizationFactor) * 100;
                                    }
                                    
                                    if (trough) {
                                      const troughDateFull = trough.date || '';
                                      troughDate = troughDateFull.length >= 7 ? troughDateFull.substring(0, 7) : troughDateFull;
                                      troughValue = ((trough.value || 0) * normalizationFactor) * 100;
                                    }
                                    
                                    // Detect if peak and trough are visually close (within 5% on the chart)
                                    const valueDiff = Math.abs(peakValue - troughValue);
                                    const isOverlapping = valueDiff < 5.0;
                                    
                                    // Adjust label positions to avoid overlap
                                    const peakLabelPos = isOverlapping ? 'topRight' : 'top';
                                    const troughLabelPos = isOverlapping ? 'bottomLeft' : 'bottom';
                                    
                                    return (
                                      <>
                                        {peak && (
                                          <ReferenceDot 
                                            x={peakDate} 
                                            y={peakValue}
                                            r={7}
                                            fill={marker.peak}
                                            stroke="#fff"
                                            strokeWidth={2}
                                            label={{ value: `Peak (${peakValue.toFixed(1)}%)`, position: peakLabelPos, fill: marker.peak, fontSize: 11 }}
                                          />
                                        )}
                                        {trough && (
                                          <ReferenceDot 
                                            x={troughDate} 
                                            y={troughValue}
                                            r={7}
                                            fill={marker.trough}
                                            stroke="#fff"
                                            strokeWidth={2}
                                            label={{ value: `Trough (${troughValue.toFixed(1)}%)`, position: troughLabelPos, fill: marker.trough, fontSize: 11 }}
                                          />
                                        )}
                                      </>
                                    );
                                  })()}
                                  {stressTestResults.scenarios.covid19.peaks_troughs?.recovery_peak && (() => {
                                    // Normalize recovery peak value to match chart normalization
                                    const jan2020Value = stressTestResults.scenarios.covid19.monthly_performance.find((m: any) => m.month === '2020-01')?.value || 1.0;
                                    const normalizationFactor = 1.0 / jan2020Value;
                                    // Handle different date formats: YYYY-MM-DD or YYYY-MM
                                    const recoveryDateFull = stressTestResults.scenarios.covid19.peaks_troughs.recovery_peak.date || '';
                                    const recoveryDate = recoveryDateFull.length >= 7 ? recoveryDateFull.substring(0, 7) : recoveryDateFull;
                                    const recoveryValue = ((stressTestResults.scenarios.covid19.peaks_troughs.recovery_peak.value || 0) * normalizationFactor) * 100;
                                    
                                    // Always render recovery peak marker
                                    return (
                                      <ReferenceDot 
                                        x={recoveryDate} 
                                        y={recoveryValue}
                                        r={7}
                                        fill={marker.recovery}
                                        stroke="#fff"
                                        strokeWidth={2}
                                        label={{ value: `Recovery (${recoveryValue.toFixed(1)}%)`, position: 'top', fill: marker.recovery, fontSize: 11 }}
                                      />
                                    );
                                  })()}
                                </ComposedChart>
                              </ResponsiveContainer>
                            </div>
                            {stressTestResults.scenarios.covid19.peaks_troughs && (
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                {stressTestResults.scenarios.covid19.peaks_troughs.peak && (
                                  <div className="flex items-center gap-2">
                                    <SeriesMarker shape="circle" color={marker.peak} size={11} />
                                    <span>Peak ({stressTestResults.scenarios.covid19.peaks_troughs.peak.date?.substring(0, 7) || 'N/A'})</span>
                                  </div>
                                )}
                                {stressTestResults.scenarios.covid19.peaks_troughs.trough && (
                                  <div className="flex items-center gap-2">
                                    <SeriesMarker shape="circle" color={marker.trough} size={11} />
                                    <span>Trough ({stressTestResults.scenarios.covid19.peaks_troughs.trough.date?.substring(0, 7) || 'N/A'})</span>
                                  </div>
                                )}
                                {stressTestResults.scenarios.covid19.peaks_troughs.recovery_peak && (
                                  <div className="flex items-center gap-2">
                                    <SeriesMarker shape="circle" color={marker.recovery} size={11} />
                                    <span>Recovery Peak ({stressTestResults.scenarios.covid19.peaks_troughs.recovery_peak.date?.substring(0, 7) || 'N/A'})</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Sector Impact */}
                        {stressTestResults.scenarios.covid19.sector_impact && 
                         stressTestResults.scenarios.covid19.sector_impact.sector_returns &&
                         Object.keys(stressTestResults.scenarios.covid19.sector_impact.sector_returns).length > 0 && (
                          <div className="space-y-3 rounded-lg border p-4">
                            <div>
                              <h4 className="text-[15px] font-semibold text-foreground">Sector Performance During Crisis</h4>
                              <p className="text-[13px] text-muted-foreground">Return of each sector in your portfolio over the crisis period.</p>
                            </div>
                            <div role="img" aria-label="Sector returns during the COVID-19 crash" className="h-56 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={Object.entries(stressTestResults.scenarios.covid19.sector_impact.sector_returns).map(([sector, return_pct]: [string, any]) => ({
                                  sector: sector.length > 15 ? sector.substring(0, 15) + '...' : sector,
                                  return: return_pct * 100
                                }))}>
                                  <CartesianGrid {...chartDefaults.grid} />
                                  <XAxis 
                                    dataKey="sector" 
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    angle={-45}
                                    textAnchor="end"
                                    height={80}
                                  />
                                  <YAxis 
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    tickFormatter={(value) => `${value.toFixed(0)}%`}
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    formatter={(value: number) => [`${value.toFixed(1)}%`, 'Return']}
                                  />
                                  <Bar dataKey="return" radius={[3, 3, 0, 0]}>
                                    {Object.values(stressTestResults.scenarios['2008_crisis'].sector_impact.sector_returns).map((v: any, i: number) => (
                                      <Cell key={i} fill={v >= 0 ? direction.gain : direction.loss} />
                                    ))}
                                  </Bar>
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {/* 2008 Crisis Scenario Results */}
                  {selectedScenario === '2008_crisis' && stressTestResults.scenarios['2008_crisis'] && (
                <Card className="overflow-hidden border-t-[3px] border-t-warning shadow-card">
                  <CardHeader>
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Building2 className="h-5 w-5 text-warning" />
                      2008 Financial Crisis Analysis
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                      Period: {stressTestResults.scenarios['2008_crisis'].period.start} to {stressTestResults.scenarios['2008_crisis'].period.end}
                    </p>
                      </CardHeader>
                      <CardContent className="space-y-6">
                        {/* Key Metrics Grid */}
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                          <MetricChip
                            label="Total Return"
                            tone={stressTestResults.scenarios['2008_crisis'].metrics.total_return < 0 ? "loss" : "gain"}
                            tooltip={<>
                              Total return over the entire crisis period (from start to end date). Positive values indicate portfolio growth despite the crisis.
                            </>}
                            value={<>
                              {(stressTestResults.scenarios['2008_crisis'].metrics.total_return * 100).toFixed(1)}%
                            </>}
                          />
                          <MetricChip
                            label="Max Drawdown"
                            tone="loss"
                            tooltip={<>
                              Maximum decline from peak to trough during the crisis. Negative value indicates loss from the highest point.
                            </>}
                            value={<>
                              {(stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown * 100).toFixed(1)}%
                            </>}
                          />
                          <MetricChip
                            label="Recovery Time"
                            tone="default"
                            tooltip={<>
                              Time to recover to 95% of peak value after the trough. N/A means portfolio did not recover within the analyzed period.
                            </>}
                            value={<>
                              {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant 
                                ? (stressTestResults.scenarios['2008_crisis'].metrics.recovered
                                    ? `${stressTestResults.scenarios['2008_crisis'].metrics.recovery_months} months`
                                    : stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections?.realistic_months
                                      ? `${stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.realistic_months.toFixed(1)} months (projected)`
                                      : 'N/A')
                                : 'No Significant Drawdown'}
                              {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                               !stressTestResults.scenarios['2008_crisis'].metrics.recovered && 
                               !stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections?.realistic_months && (
                                <span className="block text-xs font-normal text-muted-foreground">
                                  (Cannot project recovery)
                                </span>
                              )}
                              {!stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && (
                                <span className="block text-xs font-normal text-muted-foreground">
                                  (Drawdown &lt; 3% threshold)
                                </span>
                              )}
                            </>}
                          />
                          <MetricChip
                            label="Recovery Pattern"
                            tone="default"
                            tooltip={<>
                              V-shaped: Quick recovery (&lt;6 months). U-shaped: Moderate recovery (6-12 months). L-shaped: Slow or no recovery (&gt;12 months).
                            </>}
                            value={<>
                              {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant
                                ? stressTestResults.scenarios['2008_crisis'].metrics.recovery_pattern
                                : 'No Significant Drawdown'}
                            </>}
                          />
                          {/* Recovery Needed Metric */}
                          {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                           stressTestResults.scenarios['2008_crisis'].metrics.recovery_needed_pct !== undefined && (
                            <MetricChip
                              label="Recovery Needed"
                              tone="warning"
                              tooltip={<>
                                <div className="font-semibold mb-1">Recovery Needed</div>
                                    <div className="mb-2">Percentage increase needed to restore portfolio to pre-crisis peak value.</div>
                                    <div className="mb-1"><strong>Calculation:</strong> ((Peak Value - Current Value) / Peak Value) × 100</div>
                                    <div className="mb-1"><strong>Peak:</strong> Portfolio value at crisis start</div>
                                    <div className="mb-1"><strong>Current:</strong> Latest portfolio value</div>
                                    <div className="text-warning mt-2">Only shown if drawdown exceeds 3% threshold</div>
                              </>}
                              value={<>
                                {stressTestResults.scenarios['2008_crisis'].metrics.recovery_needed_pct.toFixed(1)}%
                              </>}
                            />
                          )}
                          {/* Trajectory Projections - Only show if recovery is needed and projections are available */}
                          {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                           stressTestResults.scenarios['2008_crisis'].metrics.recovery_needed_pct > 0 &&
                           stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections && (
                            <div className="col-span-2 rounded-lg border bg-card p-3 md:col-span-4">
                              <div className="mb-2 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                Recovery Projections to Peak
                                <UITooltip>
                                  <TooltipTrigger asChild>
                                    <Info className="h-3.5 w-3.5 text-muted-foreground cursor-help" />
                                  </TooltipTrigger>
                                  <TooltipContent className="w-64 p-3 text-xs">
                                    <div className="font-semibold mb-1">Trajectory Projections</div>
                                    <div className="mb-2">Estimated months to reach peak value based on current trend analysis.</div>
                                    <div className="mb-1"><strong>Realistic:</strong> Mean projection based on linear regression</div>
                                    <div className="mb-1"><strong>Optimistic:</strong> Upper bound (faster recovery)</div>
                                    <div className="mb-1"><strong>Pessimistic:</strong> Lower bound (slower recovery)</div>
                                    <div className="text-warning mt-2">Based on last 6 months trend</div>
                                  </TooltipContent>
                                </UITooltip>
                              </div>
                              <div className="grid grid-cols-3 gap-2 text-xs">
                                <div className="text-center">
                                  <div className="flex items-center justify-center gap-1.5 font-medium text-muted-foreground"><SeriesMarker shape="dashed" color={projection.optimistic} size={14} />Optimistic</div>
                                  <div className="tabular text-lg font-semibold text-foreground">
                                    {stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.optimistic_months 
                                      ? `${stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.optimistic_months.toFixed(1)} mo`
                                      : 'N/A'}
                                  </div>
                                </div>
                                <div className="text-center">
                                  <div className="flex items-center justify-center gap-1.5 font-medium text-muted-foreground"><SeriesMarker shape="dashed" color={projection.realistic} size={14} />Realistic</div>
                                  <div className="tabular text-lg font-semibold text-foreground">
                                    {stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.realistic_months 
                                      ? `${stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.realistic_months.toFixed(1)} mo`
                                      : 'N/A'}
                                  </div>
                                </div>
                                <div className="text-center">
                                  <div className="flex items-center justify-center gap-1.5 font-medium text-muted-foreground"><SeriesMarker shape="dashed" color={projection.pessimistic} size={14} />Pessimistic</div>
                                  <div className="tabular text-lg font-semibold text-foreground">
                                    {stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.pessimistic_months 
                                      ? `${stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.pessimistic_months.toFixed(1)} mo`
                                      : 'N/A'}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                          {/* Show message when portfolio already recovered above peak */}
                          {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                           stressTestResults.scenarios['2008_crisis'].metrics.recovery_needed_pct <= 0 && (
                            <div className="col-span-2 rounded-lg border border-gain/30 bg-gain/5 p-3 md:col-span-4">
                              <div className="text-xs text-gain flex items-center gap-2">
                                <CheckCircle className="h-4 w-4" />
                                <span>Portfolio has already recovered above pre-crisis peak. Recovery projections are not applicable.</span>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Correlation Breakdown */}
                        {stressTestResults.scenarios['2008_crisis'].metrics.correlation_breakdown && (
                          <div className="space-y-3 rounded-lg border p-4">
                            <h4 className="text-[15px] font-semibold text-foreground">Correlation Breakdown</h4>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div className="rounded-lg border bg-card p-3">
                                <div className="text-xs text-muted-foreground mb-1">Crisis Correlation</div>
                                <div className="tabular text-xl font-semibold text-foreground">
                                  {stressTestResults.scenarios['2008_crisis'].metrics.correlation_breakdown.crisis_correlation.toFixed(2)}
                                </div>
                              </div>
                              <div className="rounded-lg border bg-card p-3">
                                <div className="text-xs text-muted-foreground mb-1">Normal Correlation</div>
                                <div className="tabular text-xl font-semibold text-foreground">
                                  {stressTestResults.scenarios['2008_crisis'].metrics.correlation_breakdown.normal_correlation.toFixed(2)}
                                </div>
                              </div>
                              <div className="rounded-lg border bg-card p-3">
                                <div className="text-xs text-muted-foreground mb-1">Diversification Effectiveness</div>
                                <div className="tabular text-xl font-semibold text-foreground">
                                  {stressTestResults.scenarios['2008_crisis'].metrics.correlation_breakdown.diversification_effectiveness.toFixed(0)}/100
                                </div>
                              </div>
                            </div>
                            <p className="text-[13px] text-muted-foreground">
                              Higher correlation during crisis ({stressTestResults.scenarios['2008_crisis'].metrics.correlation_breakdown.correlation_increase.toFixed(2)} increase) 
                              indicates diversification breakdown - assets moved together during crisis.
                            </p>
                          </div>
                        )}

                        {/* Portfolio Value Timeline Chart */}
                        {stressTestResults.scenarios['2008_crisis'].monthly_performance && 
                         stressTestResults.scenarios['2008_crisis'].monthly_performance.length > 0 && (
                          <div className="space-y-3 rounded-lg border p-4">
                            <div>
                              <h4 className="text-[15px] font-semibold text-foreground">Portfolio Value Over Time</h4>
                              <p className="text-[13px] text-muted-foreground">Monthly portfolio value with peak, trough and recovery markers; dashed lines show projected recovery paths.</p>
                            </div>
                            <div role="img" aria-label="Portfolio value over time during the 2008 financial crisis, with recovery thresholds and projections" className="h-72 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <ComposedChart 
                                  data={(() => {
                                    const baseData = stressTestResults.scenarios['2008_crisis'].monthly_performance.map((m: any) => ({
                                      date: m.month,
                                      value: (m.value || 0) * 100,
                                      return: (m.return || 0) * 100,
                                      optimistic: null,
                                      realistic: null,
                                      pessimistic: null
                                    }));
                                    
                                    // Ensure peak/trough dates exist in chart data for ReferenceDot rendering
                                    if (stressTestResults.scenarios['2008_crisis'].peaks_troughs?.peak) {
                                      const peakDateFull = stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak.date || '';
                                      const peakDate = peakDateFull.length >= 7 ? peakDateFull.substring(0, 7) : peakDateFull;
                                      if (peakDate && !baseData.find((d: any) => d.date === peakDate)) {
                                        const peakValue = (stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak.value || 0) * 100;
                                        baseData.push({ date: peakDate, value: peakValue, return: null, optimistic: null, realistic: null, pessimistic: null });
                                        baseData.sort((a: any, b: any) => a.date.localeCompare(b.date));
                                      }
                                    }
                                    
                                    if (stressTestResults.scenarios['2008_crisis'].peaks_troughs?.trough) {
                                      const troughDateFull = stressTestResults.scenarios['2008_crisis'].peaks_troughs.trough.date || '';
                                      const troughDate = troughDateFull.length >= 7 ? troughDateFull.substring(0, 7) : troughDateFull;
                                      if (troughDate && !baseData.find((d: any) => d.date === troughDate)) {
                                        const troughValue = (stressTestResults.scenarios['2008_crisis'].peaks_troughs.trough.value || 0) * 100;
                                        baseData.push({ date: troughDate, value: troughValue, return: null, optimistic: null, realistic: null, pessimistic: null });
                                        baseData.sort((a: any, b: any) => a.date.localeCompare(b.date));
                                      }
                                    }
                                    
                                    // Add trajectory data if available
                                    if (stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                                        stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections?.trajectory_data &&
                                        stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.trajectory_data.length > 0) {
                                      const lastDate = baseData[baseData.length - 1]?.date;
                                      if (lastDate) {
                                        const [year, month] = lastDate.split('-').map(Number);
                                        stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.trajectory_data.forEach((point: any, idx: number) => {
                                          const futureMonth = month + idx + 1;
                                          const futureYear = year + Math.floor((futureMonth - 1) / 12);
                                          const futureMonthNormalized = ((futureMonth - 1) % 12) + 1;
                                          const futureDate = `${futureYear}-${String(futureMonthNormalized).padStart(2, '0')}`;
                                          
                                          baseData.push({
                                            date: futureDate,
                                            value: null,
                                            return: null,
                                            optimistic: (point.optimistic || 0) * 100,
                                            realistic: (point.realistic || 0) * 100,
                                            pessimistic: (point.pessimistic || 0) * 100
                                          });
                                        });
                                      }
                                    }
                                    
                                    return baseData;
                                  })()}
                                  margin={{ left: 10, right: 92, top: 10, bottom: 10 }}
                                >
                                  <CartesianGrid {...chartDefaults.grid} />
                                  <XAxis 
                                    dataKey="date" 
                                    allowDuplicatedCategory={false}
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    label={{ value: 'Month', position: 'insideBottom', offset: -5, ...chartDefaults.axisLabel }}
                                  />
                                  <YAxis 
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    tickFormatter={(value) => `${value.toFixed(0)}%`}
                                    label={{ value: 'Portfolio Value (%)', angle: -90, position: 'left', offset: 0, style: { textAnchor: 'middle' }, ...chartDefaults.axisLabel }}
                                    domain={[(dataMin: number) => Math.floor(dataMin - 6), (dataMax: number) => Math.ceil(dataMax + 4)]}
                                    width={70}
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    formatter={(value: number) => [`${value.toFixed(1)}%`, 'Portfolio Value']}
                                    labelFormatter={(label) => `Month: ${label}`}
                                  />
                                  <Area 
                                    type="monotone" 
                                    dataKey="value" 
                                    stroke={direction.warning}
                                    fill={direction.warning}
                                    fillOpacity={0.12}
                                    strokeWidth={2}
                                  />
                                  {/* Recovery Threshold Lines - Only show if significant drawdown */}
                                  {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                                   stressTestResults.scenarios['2008_crisis'].peaks_troughs?.peak && (() => {
                                    const peakValue = (stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak.value || 0) * 100;
                                    const recoveryThresholds = stressTestResults.scenarios['2008_crisis'].metrics.recovery_thresholds || {};
                                    return (
                                      <>
                                        {/* 90% Recovery Threshold (10% below peak) */}
                                        {recoveryThresholds['90'] && (
                                          <ReferenceLine 
                                            y={peakValue * 0.90}
                                            stroke={threshold.t90}
                                            strokeDasharray="3 3"
                                            strokeWidth={1.5}
                                            label={{ value: '90% Recovery', position: 'right', fill: threshold.t90, fontSize: 11 }}
                                          />
                                        )}
                                        {/* 95% Recovery Threshold (5% below peak - standard) */}
                                        {recoveryThresholds['95'] && (
                                          <ReferenceLine 
                                            y={peakValue * 0.95}
                                            stroke={threshold.t95}
                                            strokeDasharray="3 3"
                                            strokeWidth={2}
                                            label={{ value: '95% Recovery', position: 'right', fill: threshold.t95, fontSize: 11, fontWeight: 'bold' }}
                                          />
                                        )}
                                        {/* 100% Recovery Threshold (Peak - Full Recovery Target) */}
                                        {recoveryThresholds['100'] && (
                                          <ReferenceLine 
                                            y={peakValue}
                                            stroke={threshold.t100}
                                            strokeDasharray="5 5"
                                            strokeWidth={2.5}
                                            label={{ value: 'Peak (100%)', position: 'right', fill: threshold.t100, fontSize: 11, fontWeight: 'bold' }}
                                          />
                                        )}
                                      </>
                                    );
                                  })()}
                                  {/* Trajectory Projection Lines */}
                                  {stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown_data?.is_significant && 
                                   stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections?.trajectory_data &&
                                   stressTestResults.scenarios['2008_crisis'].metrics.trajectory_projections.trajectory_data.length > 0 && (
                                    <>
                                      {/* Optimistic Trajectory */}
                                      <Line 
                                        dataKey="optimistic"
                                        stroke={projection.optimistic}
                                        strokeDasharray="4 4"
                                        strokeWidth={1.5}
                                        dot={false}
                                        connectNulls={false}
                                        isAnimationActive={false}
                                        name="Optimistic"
                                      />
                                      {/* Realistic Trajectory */}
                                      <Line 
                                        dataKey="realistic"
                                        stroke={projection.realistic}
                                        strokeDasharray="4 4"
                                        strokeWidth={2}
                                        dot={false}
                                        connectNulls={false}
                                        isAnimationActive={false}
                                        name="Realistic"
                                      />
                                      {/* Pessimistic Trajectory */}
                                      <Line 
                                        dataKey="pessimistic"
                                        stroke={projection.pessimistic}
                                        strokeDasharray="4 4"
                                        strokeWidth={1.5}
                                        dot={false}
                                        connectNulls={false}
                                        isAnimationActive={false}
                                        name="Pessimistic"
                                      />
                                    </>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'].peaks_troughs?.peak && (() => {
                                    // Handle different date formats: YYYY-MM-DD or YYYY-MM
                                    const peakDateFull = stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak.date || '';
                                    const peakDate = peakDateFull.length >= 7 ? peakDateFull.substring(0, 7) : peakDateFull;
                                    const peakValue = (stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak.value || 0) * 100;
                                    
                                    // Always render peak marker
                                    return (
                                      <ReferenceDot 
                                        x={peakDate} 
                                        y={peakValue}
                                        r={7}
                                        fill={marker.peak}
                                        stroke="#fff"
                                        strokeWidth={2}
                                        label={{ value: `Peak (${peakValue.toFixed(1)}%)`, position: 'top', fill: marker.peak, fontSize: 11 }}
                                      />
                                    );
                                  })()}
                                  {stressTestResults.scenarios['2008_crisis'].peaks_troughs?.trough && (() => {
                                    // Handle different date formats: YYYY-MM-DD or YYYY-MM
                                    const troughDateFull = stressTestResults.scenarios['2008_crisis'].peaks_troughs.trough.date || '';
                                    const troughDate = troughDateFull.length >= 7 ? troughDateFull.substring(0, 7) : troughDateFull;
                                    const troughValue = (stressTestResults.scenarios['2008_crisis'].peaks_troughs.trough.value || 0) * 100;
                                    
                                    // Always render trough marker
                                    return (
                                      <ReferenceDot 
                                        x={troughDate} 
                                        y={troughValue}
                                        r={7}
                                        fill={marker.trough}
                                        stroke="#fff"
                                        strokeWidth={2}
                                        label={{ value: `Trough (${troughValue.toFixed(1)}%)`, position: 'bottom', fill: marker.trough, fontSize: 11 }}
                                      />
                                    );
                                  })()}
                                  {stressTestResults.scenarios['2008_crisis'].peaks_troughs?.recovery_peak && (() => {
                                    // Handle different date formats: YYYY-MM-DD or YYYY-MM
                                    const recoveryDateFull = stressTestResults.scenarios['2008_crisis'].peaks_troughs.recovery_peak.date || '';
                                    const recoveryDate = recoveryDateFull.length >= 7 ? recoveryDateFull.substring(0, 7) : recoveryDateFull;
                                    const recoveryValue = (stressTestResults.scenarios['2008_crisis'].peaks_troughs.recovery_peak.value || 0) * 100;
                                    
                                    // Always render recovery peak marker
                                    return (
                                      <ReferenceDot 
                                        x={recoveryDate} 
                                        y={recoveryValue}
                                        r={7}
                                        fill={marker.recovery}
                                        stroke="#fff"
                                        strokeWidth={2}
                                        label={{ value: `Recovery (${recoveryValue.toFixed(1)}%)`, position: 'top', fill: marker.recovery, fontSize: 11 }}
                                      />
                                    );
                                  })()}
                                </ComposedChart>
                              </ResponsiveContainer>
                            </div>
                            {stressTestResults.scenarios['2008_crisis'].peaks_troughs && (
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                {stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak && (
                                  <div className="flex items-center gap-2">
                                    <SeriesMarker shape="circle" color={marker.peak} size={11} />
                                    <span>Peak ({stressTestResults.scenarios['2008_crisis'].peaks_troughs.peak.date?.substring(0, 7) || 'N/A'})</span>
                                  </div>
                                )}
                                {stressTestResults.scenarios['2008_crisis'].peaks_troughs.trough && (
                                  <div className="flex items-center gap-2">
                                    <SeriesMarker shape="circle" color={marker.trough} size={11} />
                                    <span>Trough ({stressTestResults.scenarios['2008_crisis'].peaks_troughs.trough.date?.substring(0, 7) || 'N/A'})</span>
                                  </div>
                                )}
                                {stressTestResults.scenarios['2008_crisis'].peaks_troughs.recovery_peak && (
                                  <div className="flex items-center gap-2">
                                    <SeriesMarker shape="circle" color={marker.recovery} size={11} />
                                    <span>Recovery Peak ({stressTestResults.scenarios['2008_crisis'].peaks_troughs.recovery_peak.date?.substring(0, 7) || 'N/A'})</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Sector Impact */}
                        {stressTestResults.scenarios['2008_crisis'].sector_impact && 
                         stressTestResults.scenarios['2008_crisis'].sector_impact.sector_returns &&
                         Object.keys(stressTestResults.scenarios['2008_crisis'].sector_impact.sector_returns).length > 0 && (
                          <div className="space-y-3 rounded-lg border p-4">
                            <div>
                              <h4 className="text-[15px] font-semibold text-foreground">Sector Performance During Crisis</h4>
                              <p className="text-[13px] text-muted-foreground">Return of each sector in your portfolio over the crisis period.</p>
                            </div>
                            <div role="img" aria-label="Sector returns during the 2008 financial crisis" className="h-56 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={Object.entries(stressTestResults.scenarios['2008_crisis'].sector_impact.sector_returns).map(([sector, return_pct]: [string, any]) => ({
                                  sector: sector.length > 15 ? sector.substring(0, 15) + '...' : sector,
                                  return: return_pct * 100
                                }))}>
                                  <CartesianGrid {...chartDefaults.grid} />
                                  <XAxis 
                                    dataKey="sector" 
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    angle={-45}
                                    textAnchor="end"
                                    height={80}
                                  />
                                  <YAxis 
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    tickFormatter={(value) => `${value.toFixed(0)}%`}
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    formatter={(value: number) => [`${value.toFixed(1)}%`, 'Return']}
                                  />
                                  <Bar dataKey="return" radius={[3, 3, 0, 0]}>
                                    {Object.values(stressTestResults.scenarios.covid19.sector_impact.sector_returns).map((v: any, i: number) => (
                                      <Cell key={i} fill={v >= 0 ? direction.gain : direction.loss} />
                                    ))}
                                  </Bar>
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        )}

                        {/* Detailed Metrics Table */}
                        <div className="space-y-3">
                          <h4 className="text-[15px] font-semibold text-foreground">Detailed Metrics</h4>
                          <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-[13px] border-collapse">
                              <thead>
                                <tr className="border-b bg-muted/40">
                                  <th className="text-left py-2.5 px-3 text-xs font-medium text-muted-foreground">Metric</th>
                                  <th className="text-right py-2.5 px-3 text-xs font-medium text-muted-foreground">Value</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr className="border-b">
                                  <td className="py-2.5 px-3 text-foreground">Worst Month Return</td>
                                  <td className="tabular text-right py-2.5 px-3 text-loss font-semibold">
                                    {((stressTestResults.scenarios['2008_crisis'].metrics.worst_month_return || 0) * 100).toFixed(1)}%
                                  </td>
                                </tr>
                                <tr className="border-b">
                                  <td className="py-2.5 px-3 text-foreground">Volatility During Crisis</td>
                                  <td className="tabular text-right py-2.5 px-3 font-semibold text-foreground">
                                    {((stressTestResults.scenarios['2008_crisis'].metrics.volatility_during_crisis || 0) * 100).toFixed(1)}%
                                  </td>
                                </tr>
                                <tr className="border-b">
                                  <td className="py-2.5 px-3 text-foreground">Volatility Ratio (vs Normal)</td>
                                  <td className="tabular text-right py-2.5 px-3 font-semibold text-foreground">
                                    {(stressTestResults.scenarios['2008_crisis'].metrics.volatility_ratio || 1.0).toFixed(2)}x
                                  </td>
                                </tr>
                                <tr>
                                  <td className="py-2.5 px-3 text-foreground">Recovery Date</td>
                                  <td className="tabular text-right py-2.5 px-3 font-semibold text-foreground">
                                    {stressTestResults.scenarios['2008_crisis'].metrics.recovery_date || 'Not recovered'}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                  
                  {/* Advanced Risk Metrics */}
                  {stressTestResults.scenarios[selectedScenario || 'covid19']?.metrics?.advanced_risk && (
                    <section className="rounded-lg border bg-card p-4 shadow-card sm:p-5">
                      <SectionHeader icon={<Activity />} title="Advanced Risk Metrics" description="Tail-risk and sensitivity measures for the selected scenario." />
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                        <StatCard
                          label={<span className="flex items-center gap-1">VaR (95%)<InfoTip title="VaR (95%)">Value at Risk: The maximum expected loss at 95% confidence level. Represents the 5% worst-case scenario return.</InfoTip></span>}
                          value={`${(stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.var_95 * 100).toFixed(1)}%`}
                          caption="5% worst case"
                          tone={stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.var_95 < 0 ? 'loss' : 'default'}
                        />
                        <StatCard
                          label={<span className="flex items-center gap-1">CVaR (95%)<InfoTip title="CVaR (95%)">Conditional Value at Risk: Expected loss beyond VaR threshold. Average of losses in the worst 5% of scenarios.</InfoTip></span>}
                          value={`${(stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.cvar_95 * 100).toFixed(1)}%`}
                          caption="Expected tail loss"
                          tone={stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.cvar_95 < 0 ? 'loss' : 'default'}
                        />
                        <StatCard
                          label={<span className="flex items-center gap-1">Beta<InfoTip title="Beta">Beta measures portfolio sensitivity to market movements. 1.0 = moves with market, &gt;1.0 = more volatile, &lt;1.0 = less volatile.</InfoTip></span>}
                          value={stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.beta.toFixed(2)}
                          caption="Market correlation"
                        />
                        <StatCard
                          label={<span className="flex items-center gap-1">Tail Risk<InfoTip title="Tail Risk">Probability of extreme losses beyond 2 standard deviations. Higher percentage indicates greater risk of severe losses.</InfoTip></span>}
                          value={`${stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.tail_risk.toFixed(1)}%`}
                          caption="Extreme loss prob"
                        />
                        <StatCard
                          label={<span className="flex items-center gap-1">Downside Dev<InfoTip title="Downside Dev">Downside Deviation: Standard deviation of negative returns only. Measures volatility of losses, ignoring gains.</InfoTip></span>}
                          value={`${(stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.advanced_risk.downside_deviation * 100).toFixed(1)}%`}
                          caption="Negative volatility"
                        />
                      </div>
                    </section>
                  )}
                </TabsContent>
                
                {/* Comparison Tab */}
                <TabsContent value="comparison" className="space-y-6 mt-6">
                  {showComparison && Object.keys(stressTestResults.scenarios).length >= 2 && (
                    <div className="space-y-6">
                      {/* Side-by-Side Comparison Table */}
                      <section className="rounded-lg border bg-card p-4 shadow-card sm:p-5">
                        <SectionHeader icon={<GitCompare />} title="Scenario Comparison" description="The same portfolio under both historical crises." />
                          <div className="overflow-x-auto rounded-md border">
                            <table className="w-full min-w-[420px] text-[13px] border-collapse">
                              <thead>
                                <tr className="border-b bg-muted/40">
                                  <th className="sticky left-0 z-10 bg-muted text-left py-2.5 px-3 text-xs font-medium text-muted-foreground">Metric</th>
                                  {stressTestResults.scenarios.covid19 && (
                                    <th className="text-right py-2.5 px-3 text-xs font-medium text-foreground"><span className="inline-flex items-center gap-1.5"><SeriesMarker shape="square" color={area.value} size={10} />COVID-19</span></th>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'] && (
                                    <th className="text-right py-2.5 px-3 text-xs font-medium text-foreground"><span className="inline-flex items-center gap-1.5"><SeriesMarker shape="square" color={direction.warning} size={10} />2008 Crisis</span></th>
                                  )}
                                </tr>
                              </thead>
                              <tbody>
                                <tr className="border-b">
                                  <td className="sticky left-0 z-10 bg-card py-2.5 px-3 font-medium text-foreground">Total Return</td>
                                  {stressTestResults.scenarios.covid19 && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className={`font-semibold ${stressTestResults.scenarios.covid19.metrics.total_return >= 0 ? 'text-gain' : 'text-loss'}`}>
                                        {(stressTestResults.scenarios.covid19.metrics.total_return * 100).toFixed(1)}%
                                      </span>
                                    </td>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'] && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className={`font-semibold ${stressTestResults.scenarios['2008_crisis'].metrics.total_return >= 0 ? 'text-gain' : 'text-loss'}`}>
                                        {(stressTestResults.scenarios['2008_crisis'].metrics.total_return * 100).toFixed(1)}%
                                      </span>
                                    </td>
                                  )}
                                </tr>
                                <tr className="border-b">
                                  <td className="sticky left-0 z-10 bg-card py-2.5 px-3 font-medium text-foreground">Max Drawdown</td>
                                  {stressTestResults.scenarios.covid19 && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className="font-semibold text-loss">
                                        {(stressTestResults.scenarios.covid19.metrics.max_drawdown * 100).toFixed(1)}%
                                      </span>
                                    </td>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'] && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className="font-semibold text-loss">
                                        {(stressTestResults.scenarios['2008_crisis'].metrics.max_drawdown * 100).toFixed(1)}%
                                      </span>
                                    </td>
                                  )}
                                </tr>
                                <tr className="border-b">
                                  <td className="sticky left-0 z-10 bg-card py-2.5 px-3 font-medium text-foreground">Recovery Time</td>
                                  {stressTestResults.scenarios.covid19 && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className="font-semibold text-foreground">
                                        {stressTestResults.scenarios.covid19.metrics.recovery_months || 'N/A'} {stressTestResults.scenarios.covid19.metrics.recovery_months ? 'months' : ''}
                                      </span>
                                    </td>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'] && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className="font-semibold text-foreground">
                                        {stressTestResults.scenarios['2008_crisis'].metrics.recovery_months || 'N/A'} {stressTestResults.scenarios['2008_crisis'].metrics.recovery_months ? 'months' : ''}
                                      </span>
                                    </td>
                                  )}
                                </tr>
                                <tr className="border-b">
                                  <td className="sticky left-0 z-10 bg-card py-2.5 px-3 font-medium text-foreground">Recovery Pattern</td>
                                  {stressTestResults.scenarios.covid19 && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <Badge variant="outline">{stressTestResults.scenarios.covid19.metrics.recovery_pattern}</Badge>
                                    </td>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'] && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <Badge variant="outline">{stressTestResults.scenarios['2008_crisis'].metrics.recovery_pattern}</Badge>
                                    </td>
                                  )}
                                </tr>
                                <tr>
                                  <td className="sticky left-0 z-10 bg-card py-2.5 px-3 font-medium text-foreground">Volatility Ratio</td>
                                  {stressTestResults.scenarios.covid19 && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className="font-semibold text-foreground">
                                        {stressTestResults.scenarios.covid19.metrics.volatility_ratio.toFixed(2)}x
                                      </span>
                                    </td>
                                  )}
                                  {stressTestResults.scenarios['2008_crisis'] && (
                                    <td className="tabular text-right py-2.5 px-3">
                                      <span className="font-semibold text-foreground">
                                        {stressTestResults.scenarios['2008_crisis'].metrics.volatility_ratio.toFixed(2)}x
                                      </span>
                                    </td>
                                  )}
                                </tr>
                              </tbody>
                            </table>
                          </div>
                      </section>
                      
                      {/* Side-by-Side Charts */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {stressTestResults.scenarios.covid19 && stressTestResults.scenarios.covid19.monthly_performance && stressTestResults.scenarios.covid19.monthly_performance.length > 0 && (
                          <section className="rounded-lg border bg-card p-4 shadow-card">
                            <h4 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold text-foreground"><SeriesMarker shape="square" color={area.value} size={10} />COVID-19 Portfolio Value</h4>
                              <div role="img" aria-label="COVID-19 portfolio value over time" className="h-64 w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                  <AreaChart data={stressTestResults.scenarios.covid19.monthly_performance.map((m: any) => ({
                                    date: m.month,
                                    value: (m.value || 0) * 100
                                  }))}>
                                    <CartesianGrid {...chartDefaults.grid} />
                                    <XAxis dataKey="date" tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} />
                                    <YAxis tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} tickFormatter={(v) => `${v.toFixed(0)}%`} />
                                    <Tooltip {...chartDefaults.tooltip} formatter={(v: number) => [`${v.toFixed(1)}%`, 'Value']} />
                                    <Area type="monotone" dataKey="value" stroke={area.value} fill={area.valueFill} fillOpacity={0.12} strokeWidth={2} />
                                  </AreaChart>
                                </ResponsiveContainer>
                              </div>
                          </section>
                        )}
                        {stressTestResults.scenarios['2008_crisis'] && stressTestResults.scenarios['2008_crisis'].monthly_performance && stressTestResults.scenarios['2008_crisis'].monthly_performance.length > 0 && (
                          <section className="rounded-lg border bg-card p-4 shadow-card">
                            <h4 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold text-foreground"><SeriesMarker shape="square" color={direction.warning} size={10} />2008 Crisis Portfolio Value</h4>
                              <div role="img" aria-label="2008 crisis portfolio value over time" className="h-64 w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                  <AreaChart data={stressTestResults.scenarios['2008_crisis'].monthly_performance.map((m: any) => ({
                                    date: m.month,
                                    value: (m.value || 0) * 100
                                  }))}>
                                    <CartesianGrid {...chartDefaults.grid} />
                                    <XAxis dataKey="date" tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} />
                                    <YAxis tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} tickFormatter={(v) => `${v.toFixed(0)}%`} />
                                    <Tooltip {...chartDefaults.tooltip} formatter={(v: number) => [`${v.toFixed(1)}%`, 'Value']} />
                                    <Area type="monotone" dataKey="value" stroke={direction.warning} fill={direction.warning} fillOpacity={0.12} strokeWidth={2} />
                                  </AreaChart>
                                </ResponsiveContainer>
                              </div>
                          </section>
                        )}
                      </div>
                    </div>
                  )}
                  {(!showComparison || Object.keys(stressTestResults.scenarios).length < 2) && (
                    <InlineAlert tone="info" title="Enable comparison mode and run both scenarios to see side-by-side comparison." />
                  )}
                </TabsContent>
                
                {/* Monte Carlo Tab */}
                <TabsContent value="monte-carlo" className="space-y-6 mt-6">
                  {stressTestResults.scenarios[selectedScenario || 'covid19']?.monte_carlo ? (
                    <section className="space-y-5 rounded-lg border bg-card p-4 shadow-card sm:p-5">
                      <SectionHeader
                        icon={<BarChart3 />}
                        title="Monte Carlo Simulation Results"
                        description="Probabilistic analysis showing range of possible outcomes (10,000 simulations)"
                        className="mb-0"
                      />
                        {/* Histogram */}
                        {stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.histogram_data &&
                         stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.histogram_data.length > 0 && (
                          <div className="rounded-lg border p-4">
                            <h4 className="text-[15px] font-semibold text-foreground">Return Distribution</h4>
                            <p className="mb-2 text-[13px] text-muted-foreground">Share of simulations ending at each return.</p>
                            <div role="img" aria-label="Histogram of simulated returns for the selected scenario" className="h-64 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.histogram_data.map((h: any) => ({
                                  return: h.return_pct,
                                  frequency: h.frequency
                                }))} margin={{ top: 8, right: 12, bottom: 16, left: 4 }}>
                                  <CartesianGrid {...chartDefaults.grid} vertical={false} />
                                  <XAxis
                                    dataKey="return"
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                                    label={{ value: 'Return (%)', position: 'insideBottom', offset: -5, ...chartDefaults.axisLabel }}
                                  />
                                  <YAxis
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    tickFormatter={(value) => `${value.toFixed(1)}%`}
                                    label={{ value: 'Frequency (%)', angle: -90, position: 'insideLeft', ...chartDefaults.axisLabel }}
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    formatter={(value: number) => [`${value.toFixed(1)}%`, 'Frequency']}
                                    labelFormatter={(label) => `Return: ${label}%`}
                                  />
                                  <Bar dataKey="frequency" fill={area.distribution} fillOpacity={0.75} radius={[2, 2, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        )}

                        {/* Percentiles */}
                        {stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.percentiles && (
                          <div className="space-y-2">
                            <h4 className="text-sm font-semibold text-foreground">Percentiles</h4>
                            <PercentileStrip
                              ariaLabel="Return percentiles"
                              points={[
                                { key: 'p5', label: '5th Percentile', value: stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.percentiles.p5 * 100 },
                                { key: 'p25', label: '25th Percentile', value: stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.percentiles.p25 * 100 },
                                { key: 'p50', label: 'Median (50th)', value: stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.percentiles.p50 * 100 },
                                { key: 'p75', label: '75th Percentile', value: stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.percentiles.p75 * 100 },
                                { key: 'p95', label: '95th Percentile', value: stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.percentiles.p95 * 100 },
                              ].map(pt => ({ ...pt, display: <span className={pt.value < 0 ? 'text-loss' : undefined}>{pt.value.toFixed(1)}%</span> }))}
                            />
                          </div>
                        )}

                        {/* Probability Statements */}
                        {stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.probability_statements && (
                          <InlineAlert tone="info" title="Key Insights">
                            <ul className="space-y-1 text-foreground">
                              {stressTestResults.scenarios[selectedScenario || 'covid19'].monte_carlo.probability_statements.map((stmt: string, idx: number) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <CheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-info" aria-hidden="true" />
                                  <span>{stmt}</span>
                                </li>
                              ))}
                            </ul>
                          </InlineAlert>
                        )}
                    </section>
                  ) : (
                    <InlineAlert tone="info" title="Monte Carlo simulation results are not available for the selected scenario. Run a stress test to generate probabilistic analysis." />
                  )}
                </TabsContent>

                {/* What-If Tab */}
                <TabsContent value="what-if" className="space-y-6 mt-6">
                  <section className="space-y-5 rounded-lg border bg-card p-4 shadow-card sm:p-5">
                    <SectionHeader
                      icon={<Zap />}
                      title="What-If Scenario Simulator"
                      description="Test custom scenarios by adjusting market parameters"
                      className="mb-0"
                    />
                      {/* Parameter Controls */}
                      <div className="grid grid-cols-1 gap-4 rounded-lg border bg-muted/30 p-4 md:grid-cols-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="whatif-vol" className="text-sm font-medium text-foreground">Volatility Multiplier</Label>
                          <div className="relative">
                            <Input
                              id="whatif-vol"
                              type="number"
                              min="0.5"
                              max="5"
                              step="0.1"
                              value={whatIfParams.volatility_multiplier}
                              onChange={(e) => setWhatIfParams({...whatIfParams, volatility_multiplier: parseFloat(e.target.value) || 2.0})}
                              className="tabular pr-8"
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {whatIfParams.volatility_multiplier}x normal volatility
                          </p>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="whatif-ret" className="text-sm font-medium text-foreground">Return Adjustment (%)</Label>
                          <div className="relative">
                            <Input
                              id="whatif-ret"
                              type="number"
                              min="-50"
                              max="50"
                              step="1"
                              value={whatIfParams.return_adjustment * 100}
                              onChange={(e) => setWhatIfParams({...whatIfParams, return_adjustment: (parseFloat(e.target.value) || 0) / 100})}
                              className="tabular pr-8"
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {whatIfParams.return_adjustment >= 0 ? '+' : ''}{(whatIfParams.return_adjustment * 100).toFixed(1)}% annual return
                          </p>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="whatif-horizon" className="text-sm font-medium text-foreground">Time Horizon (months)</Label>
                          <div className="relative">
                            <Input
                              id="whatif-horizon"
                              type="number"
                              min="1"
                              max="60"
                              step="1"
                              value={whatIfParams.time_horizon_months}
                              onChange={(e) => setWhatIfParams({...whatIfParams, time_horizon_months: parseInt(e.target.value) || 12})}
                              className="tabular pr-10"
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">mo</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {whatIfParams.time_horizon_months} month{whatIfParams.time_horizon_months !== 1 ? 's' : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex justify-end">
                      <Button
                        onClick={async () => {
                          if (!selectedPortfolio) {
                            setError('Please select a portfolio first');
                            return;
                          }
                          setWhatIfLoading(true);
                          setError(null);
                          try {
                            const response = await fetch('/api/portfolio/what-if-scenario', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                tickers: selectedPortfolio.tickers,
                                weights: selectedPortfolio.weights,
                                volatility_multiplier: whatIfParams.volatility_multiplier,
                                return_adjustment: whatIfParams.return_adjustment,
                                time_horizon_months: whatIfParams.time_horizon_months,
                                capital: capital
                              })
                            });
                            if (!response.ok) {
                              const errorData = await response.json();
                              throw new Error(errorData.detail || 'Failed to run What-If scenario');
                            }
                            const data = await response.json();
                            setWhatIfResults(data);
                          } catch (err: any) {
                            setError(err.message || 'Failed to run What-If scenario');
                          } finally {
                            setWhatIfLoading(false);
                          }
                        }}
                        disabled={whatIfLoading || !selectedPortfolio}
                        className="w-full sm:w-auto"
                      >
                        {whatIfLoading ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Running Simulation...
                          </>
                        ) : (
                          <>
                            <Zap className="h-4 w-4" />
                            Run What-If Simulation
                          </>
                        )}
                      </Button>
                      </div>

                      {/* Results */}
                      {whatIfResults && (
                        <div className="space-y-5 border-t pt-5">
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <StatCard
                              label="Adjusted Expected Return"
                              value={`${(whatIfResults.metrics.expected_return * 100).toFixed(1)}%`}
                              caption={`Baseline: ${(whatIfResults.metrics.baseline_expected_return * 100).toFixed(1)}%`}
                              tone={whatIfResults.metrics.expected_return < 0 ? 'loss' : 'default'}
                            />
                            <StatCard
                              label="Adjusted Volatility"
                              value={`${(whatIfResults.metrics.volatility * 100).toFixed(1)}%`}
                              caption={`Baseline: ${(whatIfResults.metrics.baseline_volatility * 100).toFixed(1)}%`}
                            />
                          </div>

                          {/* Monte Carlo Histogram */}
                          {whatIfResults.monte_carlo && whatIfResults.monte_carlo.histogram_data && (
                          <div className="rounded-lg border p-4">
                            <h4 className="text-[15px] font-semibold text-foreground">Return Distribution</h4>
                            <p className="mb-2 text-[13px] text-muted-foreground">Simulated outcomes under your adjusted parameters.</p>
                            <div role="img" aria-label="Histogram of simulated returns under the what-if parameters" className="h-64 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={whatIfResults.monte_carlo.histogram_data.map((h: any) => ({
                                  return: h.return_pct,
                                  frequency: h.frequency
                                }))} margin={{ top: 8, right: 12, bottom: 16, left: 4 }}>
                                  <CartesianGrid {...chartDefaults.grid} vertical={false} />
                                  <XAxis
                                    dataKey="return"
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                                    label={{ value: 'Return (%)', position: 'insideBottom', offset: -5, ...chartDefaults.axisLabel }}
                                  />
                                  <YAxis
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    tickFormatter={(value) => `${value.toFixed(1)}%`}
                                    label={{ value: 'Frequency (%)', angle: -90, position: 'insideLeft', ...chartDefaults.axisLabel }}
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    formatter={(value: number) => [`${value.toFixed(1)}%`, 'Frequency']}
                                    labelFormatter={(label) => `Return: ${label}%`}
                                  />
                                  <Bar dataKey="frequency" fill={direction.warning} fillOpacity={0.75} radius={[2, 2, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                          )}

                          {/* Percentiles */}
                          {whatIfResults.monte_carlo && whatIfResults.monte_carlo.percentiles && (
                          <div className="space-y-2">
                            <h4 className="text-sm font-semibold text-foreground">Percentiles</h4>
                            <PercentileStrip
                              ariaLabel="Return percentiles"
                              points={[
                                { key: 'p5', label: '5th Percentile', value: whatIfResults.monte_carlo.percentiles.p5 * 100 },
                                { key: 'p25', label: '25th Percentile', value: whatIfResults.monte_carlo.percentiles.p25 * 100 },
                                { key: 'p50', label: 'Median (50th)', value: whatIfResults.monte_carlo.percentiles.p50 * 100 },
                                { key: 'p75', label: '75th Percentile', value: whatIfResults.monte_carlo.percentiles.p75 * 100 },
                                { key: 'p95', label: '95th Percentile', value: whatIfResults.monte_carlo.percentiles.p95 * 100 },
                              ].map(pt => ({ ...pt, display: <span className={pt.value < 0 ? 'text-loss' : undefined}>{pt.value.toFixed(1)}%</span> }))}
                            />
                          </div>
                          )}

                          {/* Probability Statements */}
                          {whatIfResults.monte_carlo && (
                            <div className="space-y-2">
                              <h4 className="text-sm font-semibold text-foreground">Probability Analysis</h4>
                              {(() => {
                                // Note: probability_positive is already a percentage (0-100) from backend
                                const pp = whatIfResults.metrics.probability_positive;
                                // Same rule as probability_positive: the backend may already send 0-100
                                const asPct = (v: number) => (typeof v === 'number' ? (v > 1 ? v : v * 100) : 0);
                                const ppPct = typeof pp === 'number' ? (pp > 1 ? pp : pp * 100) : null;
                                return (
                                  <ProbabilityList
                                    items={[
                                      {
                                        label: 'Probability of Positive Return',
                                        value: typeof pp === 'number'
                                          ? (pp > 1 ? pp.toFixed(1) : (pp * 100).toFixed(1)) + '%'
                                          : 'N/A',
                                        tone: 'gain',
                                        percent: ppPct ?? undefined,
                                      },
                                      {
                                        label: <>Probability of &gt;10% Loss</>,
                                        value: `${asPct(whatIfResults.metrics.probability_loss_10pct).toFixed(1)}%`,
                                        tone: 'warning',
                                        percent: asPct(whatIfResults.metrics.probability_loss_10pct),
                                      },
                                      {
                                        label: <>Probability of &gt;20% Loss</>,
                                        value: `${asPct(whatIfResults.metrics.probability_loss_20pct).toFixed(1)}%`,
                                        tone: 'loss',
                                        percent: asPct(whatIfResults.metrics.probability_loss_20pct),
                                      },
                                    ]}
                                  />
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      )}
                  </section>
                </TabsContent>

                {/* Interactive Timeline Tab */}
                <TabsContent value="timeline" className="space-y-6 mt-6">
                  <section className="space-y-5 rounded-lg border bg-card p-4 shadow-card sm:p-5">
                    <SectionHeader
                      icon={<Calendar />}
                      title="Interactive Crisis Timeline"
                      description="Key market events and their impact on your portfolio. Use the chips to show or hide event types and recovery thresholds."
                      className="mb-0"
                    />
                      {/* Timeline Visualization */}
                      {stressTestResults.scenarios[selectedScenario || 'covid19']?.monthly_performance && (
                        <div className="space-y-4">
                          <div role="img" aria-label="Crisis timeline: portfolio value with market event markers" className="h-72 w-full rounded-lg border px-2 pb-2 pt-3">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart 
                                data={(() => {
                                  // Normalize to match Portfolio Value Over Time graph (January 2020 = 100%)
                                  const jan2020Value = stressTestResults.scenarios[selectedScenario || 'covid19'].monthly_performance.find((m: any) => m.month === '2020-01')?.value || 
                                                       stressTestResults.scenarios[selectedScenario || 'covid19'].monthly_performance[0]?.value || 1.0;
                                  const normalizationFactor = 1.0 / jan2020Value;
                                  
                                  return stressTestResults.scenarios[selectedScenario || 'covid19'].monthly_performance.map((m: any) => ({
                                    date: m.month,
                                    value: ((m.value || 0) * normalizationFactor) * 100,
                                    return: (m.return || 0) * 100
                                  }));
                                })()}
                                margin={{ left: 10, right: 92, top: 40, bottom: 10 }}
                              >
                                <CartesianGrid {...chartDefaults.grid} />
                                <XAxis dataKey="date" tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} />
                                <YAxis
                                  tick={chartDefaults.axis.tick}
                                  stroke={chartDefaults.axis.stroke}
                                  tickLine={false}
                                  tickFormatter={(value) => `${value.toFixed(0)}%`}
                                  label={{ value: 'Portfolio Value (%)', angle: -90, position: 'left', offset: 0, style: { textAnchor: 'middle' }, ...chartDefaults.axisLabel }}
                                  domain={[(dataMin: number) => Math.floor(dataMin - 6), (dataMax: number) => Math.ceil(dataMax + 4)]}
                                  width={70}
                                />
                                <Tooltip
                                  {...chartDefaults.tooltip}
                                  formatter={(value: number) => [`${value.toFixed(1)}%`, 'Value']}
                                  labelFormatter={(label) => `Month: ${label}`}
                                />
                                <Area 
                                  type="monotone" 
                                  dataKey="value" 
                                  stroke={area.value}
                                  fill={area.valueFill}
                                  fillOpacity={0.12}
                                  strokeWidth={2}
                                />
                                {/* Recovery Threshold Lines - Only show if significant drawdown and toggle is on */}
                                {showRecoveryThresholds &&
                                 stressTestResults.scenarios[selectedScenario || 'covid19']?.metrics?.max_drawdown_data?.is_significant && 
                                 stressTestResults.scenarios[selectedScenario || 'covid19']?.peaks_troughs?.peak && (() => {
                                  // Normalize peak value to match chart normalization (peak = 100%)
                                  const jan2020Value = stressTestResults.scenarios[selectedScenario || 'covid19'].monthly_performance.find((m: any) => m.month === '2020-01')?.value || 
                                                       stressTestResults.scenarios[selectedScenario || 'covid19'].monthly_performance[0]?.value || 1.0;
                                  const normalizationFactor = 1.0 / jan2020Value;
                                  const peakValue = 100.0; // Peak is always at 100% (normalized starting value)
                                  const recoveryThresholds = stressTestResults.scenarios[selectedScenario || 'covid19']?.metrics?.recovery_thresholds || {};
                                  return (
                                    <>
                                      {/* 90% Recovery Threshold (10% below peak) */}
                                      {recoveryThresholds['90'] && (
                                        <ReferenceLine 
                                          y={peakValue * 0.90}
                                          stroke={threshold.t90}
                                          strokeDasharray="3 3"
                                          strokeWidth={1.5}
                                          label={{ value: '90% Recovery', position: 'right', fill: threshold.t90, fontSize: 11 }}
                                        />
                                      )}
                                      {/* 95% Recovery Threshold (5% below peak - standard) */}
                                      {recoveryThresholds['95'] && (
                                        <ReferenceLine 
                                          y={peakValue * 0.95}
                                          stroke={threshold.t95}
                                          strokeDasharray="3 3"
                                          strokeWidth={2}
                                          label={{ value: '95% Recovery', position: 'right', fill: threshold.t95, fontSize: 11, fontWeight: 'bold' }}
                                        />
                                      )}
                                      {/* 98% Recovery Threshold (2% below peak - near full) */}
                                      {recoveryThresholds['98'] && (
                                        <ReferenceLine 
                                          y={peakValue * 0.98}
                                          stroke={threshold.t98}
                                          strokeDasharray="3 3"
                                          strokeWidth={1.5}
                                          label={{ value: '98% Recovery', position: 'right', fill: threshold.t98, fontSize: 11 }}
                                        />
                                      )}
                                    </>
                                  );
                                })()}
                                {/* Event markers - Only show if event type is visible */}
                                {crisisEvents[selectedScenario as keyof typeof crisisEvents]?.map((event, idx) => {
                                  const isSelected = selectedTimelineEvent === event;
                                  const isVisible = 
                                    (event.type === 'crisis' && visibleEventTypes.crisis) ||
                                    (event.type === 'policy' && visibleEventTypes.policy) ||
                                    (event.type === 'recovery' && visibleEventTypes.recovery) ||
                                    ((event.type === 'warning' || event.type === 'bottom') && visibleEventTypes.warning);
                                  
                                  if (!isVisible) return null;
                                  
                                  return (
                                    <ReferenceLine 
                                      key={idx}
                                      x={event.date}
                                      stroke={eventColor(event.type)}
                                      strokeDasharray={isSelected ? "3 3" : "5 5"}
                                      strokeWidth={isSelected ? 3 : 2}
                                      label={{ 
                                        value: event.event.substring(0, 20) + (event.event.length > 20 ? '...' : ''), 
                                        position: 'top', 
                                        offset: 5,
                                        fill: eventColor(event.type),  
                                        fontSize: isSelected ? 11 : 10,
                                        fontWeight: isSelected ? 'bold' : 'normal',
                                        angle: 0
                                      }}
                                    />
                                  );
                                })}
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                          
                          {/* Interactive Legends */}
                          <div className="space-y-4">
                            {/* Recovery Thresholds Legend - Only show if significant drawdown */}
                            {stressTestResults.scenarios[selectedScenario || 'covid19']?.metrics?.max_drawdown_data?.is_significant && 
                             stressTestResults.scenarios[selectedScenario || 'covid19']?.metrics?.recovery_thresholds && (
                              <div className="rounded-lg border p-3">
                                <div className="text-sm font-semibold text-foreground mb-2 flex items-center justify-between">
                                  <div className="flex items-center gap-1">
                                    Recovery Thresholds
                                    <UITooltip>
                                      <TooltipTrigger asChild>
                                        <Info className="h-3.5 w-3.5 text-muted-foreground cursor-help" />
                                      </TooltipTrigger>
                                      <TooltipContent className="w-64 p-3 text-xs">
                                        <div className="font-semibold mb-1">Recovery Thresholds</div>
                                        <div className="mb-2">Horizontal lines showing where portfolio needs to reach for different recovery levels.</div>
                                        <div className="mb-1"><strong>90%:</strong> 10% below peak (partial recovery)</div>
                                        <div className="mb-1"><strong>95%:</strong> 5% below peak (standard recovery)</div>
                                        <div className="mb-1"><strong>98%:</strong> 2% below peak (near full recovery)</div>
                                        <div className="text-warning mt-2">Only shown if drawdown exceeds 3% threshold</div>
                                      </TooltipContent>
                                    </UITooltip>
                                  </div>
                                  <button
                                    onClick={() => setShowRecoveryThresholds(!showRecoveryThresholds)}
                                    aria-pressed={showRecoveryThresholds}
                                    className="rounded-md border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    {showRecoveryThresholds ? 'Hide' : 'Show'}
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                                  {['90', '95', '98'].map((threshold) => {
                                    const thresholdData = stressTestResults.scenarios[selectedScenario || 'covid19'].metrics.recovery_thresholds[threshold];
                                    const colors = { '90': thresholdRoles.t90, '95': thresholdRoles.t95, '98': thresholdRoles.t98 };
                                    const color = colors[threshold as keyof typeof colors];
                                    
                                    return (
                                      <div 
                                        key={threshold}
                                        className={`flex items-center gap-2 rounded-md border bg-card p-2 transition-opacity ${
                                          showRecoveryThresholds ? 'opacity-100' : 'opacity-50'
                                        }`}
                                        title={thresholdData?.recovered ? `Recovered in ${thresholdData.months} months` : `Not recovered (${thresholdData?.progress_pct?.toFixed(1) || 0}% progress)`}
                                      >
                                        <SeriesMarker shape="dashed" color={color} size={16} />
                                        <div className="flex-1">
                                          <div className="font-medium text-foreground">
                                            {threshold}% Recovery
                                          </div>
                                          <div className="text-muted-foreground text-xs">
                                            {thresholdData?.recovered 
                                              ? `${thresholdData.months} months`
                                              : thresholdData?.progress_pct 
                                                ? `${thresholdData.progress_pct.toFixed(1)}% progress`
                                                : 'N/A'}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            
                            {/* Event Type Legend */}
                            <div className="rounded-lg border p-3">
                              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                <div className="text-sm font-semibold text-foreground">Key Events Timeline</div>
                                <ChartLegend
                                  ariaLabel="Show or hide event types"
                                  items={[
                                    { key: 'crisis', label: 'Crisis Event', color: eventColors.crisis, shape: 'line', active: visibleEventTypes.crisis, onToggle: () => setVisibleEventTypes({...visibleEventTypes, crisis: !visibleEventTypes.crisis}) },
                                    { key: 'policy', label: 'Policy Action', color: eventColors.policy, shape: 'line', active: visibleEventTypes.policy, onToggle: () => setVisibleEventTypes({...visibleEventTypes, policy: !visibleEventTypes.policy}) },
                                    { key: 'recovery', label: 'Recovery', color: eventColors.recovery, shape: 'line', active: visibleEventTypes.recovery, onToggle: () => setVisibleEventTypes({...visibleEventTypes, recovery: !visibleEventTypes.recovery}) },
                                    { key: 'warning', label: 'Warning', color: eventColors.warning, shape: 'line', active: visibleEventTypes.warning, onToggle: () => setVisibleEventTypes({...visibleEventTypes, warning: !visibleEventTypes.warning}) },
                                  ]}
                                />
                              </div>
                              <ol className="relative space-y-2 border-l pl-4">
                                {crisisEvents[selectedScenario as keyof typeof crisisEvents]?.map((event, idx) => (
                                  <div 
                                    key={idx} role="button" tabIndex={0} onKeyDown={activateOnKey}
                                    className={`relative cursor-pointer rounded-lg border bg-card p-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                      selectedTimelineEvent === event ? 'border-primary ring-2 ring-primary/20' : ''
                                    }`}
                                    onClick={() => setSelectedTimelineEvent(event)}
                                  >
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-3">
                                        <span className="absolute -left-[22px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-card" style={{ background: eventColor(event.type) }} aria-hidden="true" />
                                        <span className="text-sm font-medium text-foreground">{event.event}</span>
                                        <span className="rounded-full border px-2 py-0.5 text-[11px] capitalize text-muted-foreground">{event.type}</span>
                                      </div>
                                      <span className="tabular shrink-0 text-xs text-muted-foreground">{event.date}</span>
                                    </div>
                                    {selectedTimelineEvent === event && (
                                      <div className="mt-2 pt-2 border-t border-border text-xs text-muted-foreground">
                                        Click to view details on chart
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </ol>
                            </div>
                          </div>
                          
                          {/* Peak/Trough Summary */}
                          {stressTestResults.scenarios[selectedScenario || 'covid19']?.peaks_troughs && (
                            <div className="grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-3">
                              {stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.peak && (
                                <StatCard
                                  label={<span className="flex items-center gap-1.5"><SeriesMarker shape="circle" color={marker.peak} size={10} />Peak</span>}
                                  value={`${(stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.peak.value * 100).toFixed(1)}%`}
                                  caption={stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.peak.date?.substring(0, 7)}
                                />
                              )}
                              {stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.trough && (
                                <StatCard
                                  label={<span className="flex items-center gap-1.5"><SeriesMarker shape="circle" color={marker.trough} size={10} />Trough</span>}
                                  value={`${(stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.trough.value * 100).toFixed(1)}%`}
                                  caption={stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.trough.date?.substring(0, 7)}
                                  tone="loss"
                                />
                              )}
                              {stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.recovery_peak && (
                                <StatCard
                                  label={<span className="flex items-center gap-1.5"><SeriesMarker shape="circle" color={marker.recovery} size={10} />Recovery Peak</span>}
                                  value={`${(stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.recovery_peak.value * 100).toFixed(1)}%`}
                                  caption={stressTestResults.scenarios[selectedScenario || 'covid19'].peaks_troughs.recovery_peak.date?.substring(0, 7)}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                  </section>
                </TabsContent>
                
                {/* Hypothetical Scenarios Tab */}
                <TabsContent value="hypothetical" className="space-y-6 mt-6">
                  <section className="space-y-5 rounded-lg border bg-card p-4 shadow-card sm:p-5">
                    <SectionHeader
                      icon={<AlertTriangle />}
                      title="Forward-Looking Stress Scenarios"
                      description="Test your portfolio against hypothetical market scenarios"
                      className="mb-0"
                    />
                      {/* Predefined Scenarios */}
                      <div className="space-y-3">
                        <h4 className="text-sm font-semibold text-foreground">Select Hypothetical Scenario</h4>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div role="button" tabIndex={0} onKeyDown={activateOnKey} aria-pressed={hypotheticalParams.scenario_type === 'tech_crash'}
                            className={`cursor-pointer rounded-lg border bg-card p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              hypotheticalParams.scenario_type === 'tech_crash'
                                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                : 'hover:border-primary/40 hover:bg-muted/40'
                            }`}
                            onClick={() => setHypotheticalParams({...hypotheticalParams, scenario_type: 'tech_crash', market_decline: -40, sector_impact: 'technology'})}
                          >
                            <div className="mb-1.5 flex items-center gap-2">
                              <AlertCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                              <span className="font-medium text-foreground">Tech Bubble Burst</span>
                            </div>
                            <p className="text-xs text-muted-foreground">40% tech sector crash with spillover to broader market</p>
                            <p className="tabular mt-2 text-xs font-medium text-foreground">-40% market · technology</p>
                          </div>
                          <div role="button" tabIndex={0} onKeyDown={activateOnKey} aria-pressed={hypotheticalParams.scenario_type === 'inflation'}
                            className={`cursor-pointer rounded-lg border bg-card p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              hypotheticalParams.scenario_type === 'inflation'
                                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                : 'hover:border-primary/40 hover:bg-muted/40'
                            }`}
                            onClick={() => setHypotheticalParams({...hypotheticalParams, scenario_type: 'inflation', market_decline: -25, sector_impact: 'bonds'})}
                          >
                            <div className="mb-1.5 flex items-center gap-2">
                              <TrendingUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                              <span className="font-medium text-foreground">Inflation Shock</span>
                            </div>
                            <p className="text-xs text-muted-foreground">Sharp rate hikes causing bond crash and equity correction</p>
                            <p className="tabular mt-2 text-xs font-medium text-foreground">-25% market · bonds</p>
                          </div>
                          <div role="button" tabIndex={0} onKeyDown={activateOnKey} aria-pressed={hypotheticalParams.scenario_type === 'geopolitical'}
                            className={`cursor-pointer rounded-lg border bg-card p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              hypotheticalParams.scenario_type === 'geopolitical'
                                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                : 'hover:border-primary/40 hover:bg-muted/40'
                            }`}
                            onClick={() => setHypotheticalParams({...hypotheticalParams, scenario_type: 'geopolitical', market_decline: -35, sector_impact: 'energy'})}
                          >
                            <div className="mb-1.5 flex items-center gap-2">
                              <Shield className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                              <span className="font-medium text-foreground">Geopolitical Crisis</span>
                            </div>
                            <p className="text-xs text-muted-foreground">Major conflict causing oil spike and global market selloff</p>
                            <p className="tabular mt-2 text-xs font-medium text-foreground">-35% market · energy</p>
                          </div>
                          <div role="button" tabIndex={0} onKeyDown={activateOnKey} aria-pressed={hypotheticalParams.scenario_type === 'recession'}
                            className={`cursor-pointer rounded-lg border bg-card p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              hypotheticalParams.scenario_type === 'recession'
                                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                : 'hover:border-primary/40 hover:bg-muted/40'
                            }`}
                            onClick={() => setHypotheticalParams({...hypotheticalParams, scenario_type: 'recession', market_decline: -30, sector_impact: 'cyclical'})}
                          >
                            <div className="mb-1.5 flex items-center gap-2">
                              <TrendingDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                              <span className="font-medium text-foreground">Deep Recession</span>
                            </div>
                            <p className="text-xs text-muted-foreground">Prolonged economic contraction with high unemployment</p>
                            <p className="tabular mt-2 text-xs font-medium text-foreground">-30% market · cyclical</p>
                          </div>
                        </div>
                      </div>

                      {/* Custom Parameters */}
                      <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                        <h4 className="text-sm font-semibold text-foreground">Adjust Scenario Parameters</h4>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <div className="space-y-1.5">
                            <Label htmlFor="hypo-decline" className="text-sm font-medium text-foreground">Market Decline (%)</Label>
                            <div className="relative">
                              <Input
                                id="hypo-decline"
                                type="number"
                                min="-80"
                                max="0"
                                value={hypotheticalParams.market_decline}
                                onChange={(e) => setHypotheticalParams({...hypotheticalParams, market_decline: parseInt(e.target.value) || -30})}
                                className="tabular pr-8"
                              />
                              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="hypo-duration" className="text-sm font-medium text-foreground">Duration (months)</Label>
                            <div className="relative">
                              <Input
                                id="hypo-duration"
                                type="number"
                                min="1"
                                max="36"
                                value={hypotheticalParams.duration_months}
                                onChange={(e) => setHypotheticalParams({...hypotheticalParams, duration_months: parseInt(e.target.value) || 6})}
                                className="tabular pr-10"
                              />
                              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">mo</span>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="hypo-recovery" className="text-sm font-medium text-foreground">Recovery Rate</Label>
                            <select
                              id="hypo-recovery"
                              value={hypotheticalParams.recovery_rate}
                              onChange={(e) => setHypotheticalParams({...hypotheticalParams, recovery_rate: e.target.value})}
                              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <option value="slow">Slow (L-shaped)</option>
                              <option value="moderate">Moderate (U-shaped)</option>
                              <option value="fast">Fast (V-shaped)</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Run Simulation Button */}
                      <div className="flex justify-end">
                      <Button
                        onClick={async () => {
                          if (!selectedPortfolio) {
                            setError('Please select a portfolio first');
                            return;
                          }
                          setHypotheticalLoading(true);
                          setError(null);
                          try {
                            // Use what-if endpoint with scenario_type for backward compatibility
                            const response = await fetch('/api/portfolio/what-if-scenario', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                tickers: selectedPortfolio.tickers,
                                weights: selectedPortfolio.weights,
                                scenario_type: hypotheticalParams.scenario_type,
                                market_decline: hypotheticalParams.market_decline / 100,
                                duration_months: hypotheticalParams.duration_months,
                                recovery_rate: hypotheticalParams.recovery_rate,
                                capital: capital
                              })
                            });
                            if (!response.ok) {
                              const errorData = await response.json();
                              throw new Error(errorData.detail || 'Failed to run hypothetical scenario');
                            }
                            const data = await response.json();
                            setHypotheticalResults(data);
                          } catch (err: any) {
                            setError(err.message || 'Failed to run hypothetical scenario');
                          } finally {
                            setHypotheticalLoading(false);
                          }
                        }}
                        disabled={hypotheticalLoading || !selectedPortfolio}
                        className="w-full sm:w-auto"
                      >
                        {hypotheticalLoading ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Running Scenario...
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-4 w-4" />
                            Run Hypothetical Scenario
                          </>
                        )}
                      </Button>
                      </div>

                      {/* Results */}
                      {hypotheticalResults && (
                        <div className="space-y-5 border-t pt-5">
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <StatCard
                              label="Estimated Loss"
                              value={`${(hypotheticalResults.estimated_loss * 100).toFixed(1)}%`}
                              tone={hypotheticalResults.estimated_loss < 0 ? 'loss' : 'default'}
                            />
                            <StatCard
                              label="Portfolio Impact"
                              value={hypotheticalResults.capital_at_risk ? formatSEK(hypotheticalResults.capital_at_risk) : 'N/A SEK'}
                            />
                            <StatCard
                              label="Recovery Estimate"
                              value={`${hypotheticalResults.estimated_recovery_months || 'N/A'} months`}
                            />
                          </div>

                          {/* Monte Carlo Distribution */}
                          {hypotheticalResults.monte_carlo && hypotheticalResults.monte_carlo.histogram_data && (
                          <div className="rounded-lg border p-4">
                            <h4 className="text-[15px] font-semibold text-foreground">Outcome Distribution</h4>
                            <p className="mb-2 text-[13px] text-muted-foreground">Simulated outcomes for this scenario.</p>
                            <div role="img" aria-label="Histogram of simulated outcomes for the hypothetical scenario" className="h-56 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={hypotheticalResults.monte_carlo.histogram_data.map((h: any) => ({
                                  return: h.return_pct,
                                  frequency: h.frequency
                                }))} margin={{ top: 8, right: 12, bottom: 16, left: 4 }}>
                                  <CartesianGrid {...chartDefaults.grid} vertical={false} />
                                  <XAxis
                                    dataKey="return"
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false} tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                                    
                                  />
                                  <YAxis
                                    tick={chartDefaults.axis.tick} stroke={chartDefaults.axis.stroke} tickLine={false}
                                    
                                    
                                  />
                                  <Tooltip
                                    {...chartDefaults.tooltip}
                                    
                                  />
                                  <Bar dataKey="frequency" fill={direction.warning} fillOpacity={0.75} radius={[2, 2, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                          )}

                          {/* Sector Impact Analysis */}
                          {hypotheticalResults.sector_impact && (
                            <div className="space-y-2">
                              <h4 className="text-sm font-semibold text-foreground">Sector Impact Analysis</h4>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {Object.entries(hypotheticalResults.sector_impact).map(([sector, impact]: [string, any]) => (
                                  <div key={sector} className="rounded-lg border bg-card p-3">
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-sm font-medium text-foreground">{sector}</span>
                                      <span className={`tabular text-sm font-semibold ${impact < 0 ? 'text-loss' : 'text-gain'}`}>
                                        {(impact * 100).toFixed(1)}%
                                      </span>
                                    </div>
                                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                      <div className={`h-full rounded-full ${impact < 0 ? 'bg-loss' : 'bg-gain'}`} style={{ width: `${Math.min(100, Math.abs(impact * 100))}%` }} />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                  </section>
                </TabsContent>
              </Tabs>
            </div>
          )}
    </StepShell>
  );
};
