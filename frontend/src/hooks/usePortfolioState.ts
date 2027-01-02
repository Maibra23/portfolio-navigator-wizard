import { useState, useEffect, useCallback } from 'react';
import { TAX_YEARS, defaultTaxYear } from '@/lib/swedishTax';

export interface PortfolioAllocation {
  symbol: string;
  allocation: number;
  name?: string;
  sector?: string;
  assetType?: 'stock' | 'bond' | 'etf';
}

export interface TaxSettings {
  accountType: 'ISK' | 'KF' | 'AF' | null;
  taxYear: number;
  courtagClass: string | null;
}

export interface TabCompletion {
  builder: boolean;
  optimize: boolean;
  analysis: boolean;
  taxCost: boolean;
}

export interface PortfolioState {
  constructedPortfolio: PortfolioAllocation[];
  /** The portfolio from the earlier steps that the final step started from */
  startedFrom: { key: string; holdings: number } | null;
  optimizedPortfolio: any | null;
  stressTestResults: any | null;
  taxSettings: TaxSettings;
  tabCompletion: TabCompletion;
  lastSaved: string;
}

// v2: state saved by the first version could hold invented figures and is not restored
export const STORAGE_KEY = 'finalize_portfolio_state_v2';

/**
 * How many holdings the final step accepts. A person builds with 3 or 4, but a
 * portfolio that the app itself optimized can hold more or fewer.
 */
export const holdingLimits = ({ startedFrom }: Pick<PortfolioState, 'startedFrom'>) => ({
  min: Math.min(3, startedFrom?.holdings ?? 3),
  max: Math.max(4, startedFrom?.holdings ?? 4)
});

const defaultState: PortfolioState = {
  constructedPortfolio: [],
  startedFrom: null,
  optimizedPortfolio: null,
  stressTestResults: null,
  taxSettings: {
    accountType: null,
    taxYear: defaultTaxYear(),
    courtagClass: null
  },
  tabCompletion: {
    builder: false,
    optimize: false,
    analysis: false,
    taxCost: false
  },
  lastSaved: new Date().toISOString()
};

function loadInitialState(): PortfolioState {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<PortfolioState>;
      // Restore full state so refresh preserves builder and optimization progress.
      // taxSettings and tabCompletion always merge; constructedPortfolio and
      // optimizedPortfolio restore from saved when present and valid.
      const constructedPortfolio = Array.isArray(parsed.constructedPortfolio)
        ? parsed.constructedPortfolio
        : defaultState.constructedPortfolio;
      const taxSettings = { ...defaultState.taxSettings, ...parsed.taxSettings };
      if (!TAX_YEARS.includes(taxSettings.taxYear)) taxSettings.taxYear = defaultState.taxSettings.taxYear;
      return {
        ...defaultState,
        taxSettings,
        tabCompletion: { ...defaultState.tabCompletion, ...parsed.tabCompletion },
        lastSaved: parsed.lastSaved ?? defaultState.lastSaved,
        constructedPortfolio,
        startedFrom: parsed.startedFrom ?? null,
        optimizedPortfolio: parsed.optimizedPortfolio ?? defaultState.optimizedPortfolio,
        stressTestResults: parsed.stressTestResults ?? defaultState.stressTestResults,
      };
    }
  } catch (error) {
    console.error('Error loading portfolio state:', error);
  }
  return defaultState;
}

export const usePortfolioState = () => {
  const [state, setState] = useState<PortfolioState>(loadInitialState);
  const [isLoaded, setIsLoaded] = useState(true);

  // Auto-save to localStorage whenever state changes
  useEffect(() => {
    if (isLoaded) {
      try {
        const stateToSave = {
          ...state,
          lastSaved: new Date().toISOString()
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
      } catch (error) {
        console.error('Error saving portfolio state:', error);
      }
    }
  }, [state, isLoaded]);

  // Update state function
  const updateState = useCallback((updates: Partial<PortfolioState>) => {
    setState(prev => ({
      ...prev,
      ...updates
    }));
  }, []);

  // Update constructed portfolio. One that the app itself optimized sets the limits for the number of holdings.
  const updateConstructedPortfolio = useCallback((portfolio: PortfolioAllocation[], optimizedByApp = false) => {
    const totalAllocation = portfolio.reduce((sum, s) => sum + (s.allocation || 0), 0);
    const isValidAllocation = Math.abs(totalAllocation - 100) < 0.1;

    setState(prev => {
      const startedFrom = optimizedByApp
        ? { key: prev.startedFrom?.key ?? '', holdings: portfolio.length }
        : prev.startedFrom;
      const { min, max } = holdingLimits({ startedFrom });
      return {
        ...prev,
        startedFrom,
        constructedPortfolio: portfolio,
        tabCompletion: {
          ...prev.tabCompletion,
          builder: portfolio.length >= min && portfolio.length <= max && isValidAllocation
        }
      };
    });
  }, []);

  // Start the final step from the portfolio of the earlier steps. Results for an earlier portfolio are dropped.
  const startFrom = useCallback((key: string, portfolio: PortfolioAllocation[]) => {
    setState(prev => ({
      ...prev,
      startedFrom: { key, holdings: portfolio.length },
      constructedPortfolio: portfolio,
      optimizedPortfolio: null,
      stressTestResults: null,
      tabCompletion: { ...prev.tabCompletion, builder: true, optimize: false, analysis: false }
    }));
  }, []);

  // Update optimized portfolio
  const updateOptimizedPortfolio = useCallback((portfolio: any) => {
    setState(prev => ({
      ...prev,
      optimizedPortfolio: portfolio,
      tabCompletion: {
        ...prev.tabCompletion,
        optimize: portfolio !== null
      }
    }));
  }, []);

  // Update stress test results
  const updateStressTestResults = useCallback((results: any) => {
    setState(prev => ({
      ...prev,
      stressTestResults: results
    }));
  }, []);

  // Update tax settings
  const updateTaxSettings = useCallback((settings: Partial<TaxSettings>) => {
    setState(prev => ({
      ...prev,
      taxSettings: {
        ...prev.taxSettings,
        ...settings
      },
      tabCompletion: {
        ...prev.tabCompletion,
        taxCost: settings.accountType !== null && settings.accountType !== undefined
      }
    }));
  }, []);

  // Mark tab as complete
  const markTabComplete = useCallback((tab: keyof TabCompletion) => {
    setState(prev => ({
      ...prev,
      tabCompletion: {
        ...prev.tabCompletion,
        [tab]: true
      }
    }));
  }, []);

  // Clear all state
  const clearState = useCallback(() => {
    setState(defaultState);
    localStorage.removeItem(STORAGE_KEY);
  }, []);

  return {
    state,
    isLoaded,
    updateState,
    updateConstructedPortfolio,
    startFrom,
    updateOptimizedPortfolio,
    updateStressTestResults,
    updateTaxSettings,
    markTabComplete,
    clearState
  };
};
