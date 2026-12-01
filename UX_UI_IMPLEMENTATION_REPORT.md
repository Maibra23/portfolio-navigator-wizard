# UX/UI Implementation Report — Portfolio Navigator Wizard

**Branch:** `ux-modernization-impl` (from `ux-modernization`) · **Date:** 2026-12-01 · **Plan:** `UX_UI_MODERNIZATION_PLAN.md`

Executed in one day with a reduced test budget (see "Testing performed"). One commit per task, each pushed.

## Completed changes

| Task | Summary | Commit |
|---|---|---|
| T1 | Token palette v2 (neutral surfaces, single blue accent, `gain`/`loss`/`warning`/`info`, `risk-1..5`, chart tokens), Inter font, `.tabular` numerals, gradient/glow tokens removed, Lovable meta removed | `b91f3e6a` |
| T2 | `lib/format.ts` (SEK/USD/percent/ratio), `lib/chartTheme.ts`; vitest `@` alias + jsdom shims so the suite runs | `06f630c3` |
| T3 | Shared components: StatCard, SectionHeader, LoadingState, ErrorPanel, MetricChip, ProvenanceBadge, InlineAlert | `04fc926d` |
| T4 | AppShell header on wizard, Ticker Info and 404 (absolute-positioned nav and gradient page background removed) | `e5a90422` |
| T5 | WizardStepper (completed steps clickable to go back, forward gated, collapses on mobile), StepShell with sticky nav, per-step widths, shell console.logs removed | `cc2db8f0` |
| T6 | sessionStorage persistence (`pnw:wizard:v1`, shape-guarded) + confirmed "Start over" | `bd4925e4` |
| — | **Render-loop fix** found during verification (see below) | `a75bb920` |
| T7 | Welcome + Capital restyle (404 done in T4) | `8b78e1aa` |
| T8 | RiskProfiler: bordered radio rows, storyline options as real buttons, risk tokens instead of hex | `1fefe458` |
| T9 | StockSelection: StepShell + chips, visible "Advanced" tab (same gating), PortfolioCard, AllocationStatus, StatCard, live/fallback provenance badge, destination-labeled Continue | `27d73cfb` |
| T10 | Mini-lesson + strategy tab restyle, accessible strategy selector, no raw palette classes left | `1843f52d` |
| T11 | PortfolioOptimization: shared chartTheme, StepShell, locked-tab hints, StatCard overview, ErrorPanel, `/health` → `/api/portfolio/health` | `e2a7e5ec` |
| T12 | Comparison table scroll + sticky metric column; "Choose your portfolio" radio row; all classes tokenized | `da3a19cf`, `482678c7` |
| T13/T14 | StressTest restyle across all tabs, honest progress, accessible cards, responsive 6-tab bar (**ScenarioResultPanel extraction deferred**, see below) | `767df5fd` |
| T15 | Ticker Info restyle, currency labeling, sparkline, suggestions fix | `4dd0303c` |
| T16 | 3-part visualization uses chartTheme; 53 debug console.logs removed | `ad71f956` |
| T18 | Steps 4–6 lazy-loaded (separate ~124/115/91 KB chunks) | `6bfa4d11` |
| T17/T19 | Footer/toolbar wrapping (no horizontal scroll at 390 px), aria-labels on icon-only zoom buttons | `a0d76cae` |
| Fix | Monte Carlo return distribution: hover dots/tooltip now line up at the same return for all three portfolios (shared, interpolated return axis) | `664f3873` |
| B2 | Stress-test metric chips use the shared MetricChip in both scenarios (each keeps its own labels, tooltips and values); Total Return tone follows its sign | see log |

## Behavior changes (all intentional, all flagged)

1. **Random allocation copy** is chosen once per allocation state instead of on every render (plan A10).
2. **Health pre-check** targets `/api/portfolio/health`. In dev the old `/health` hit Vite's SPA fallback, not the backend. Warn-and-continue is unchanged.
3. **Strategy generation** is reachable from a visible "Advanced" tab with the same `hasSelectedPortfolio` guard. The old "Advanced Options" button is kept.
4. **Sharpe in step 4**: no change was needed, because step 4 already had no Sharpe tile.
5. **Render loop fixed** (not in the plan). StockSelection's effect depends on `onMetricsUpdate`, and the wizard passed a new inline arrow each render, which caused "Maximum update depth exceeded". The original code had the same loop. All wizard callbacks are now `useCallback`.
6. **Ticker Info currency (deviation from plan).** The plan said to label prices USD, but the ticker universe includes `.ST`, `.AS`, `.PA` and `.L` listings. For example, BONEX.ST returns 340.6, which is SEK, and the old UI showed "$340.60". Prices are now labeled with the listing currency inferred from the exchange suffix (USD when there is no suffix). Nothing is converted, and the page says so.
7. **Ticker suggestions now work.** The endpoint returns `{ results: [...] }`, but the component only accepted a bare array, so suggestions never showed.
8. **Stress-test progress** no longer shows a fake percentage. The staged messages stay, with an indeterminate bar.

## Preserved functionality

Request payloads, timeouts, scoring, question pools, add/remove/restore/normalize allocation logic, debounces, abort controllers, cache warming, generation limits, tab-gating conditions, `SelectedPortfolioData` construction, chart zoom/toggle logic, the CSV export, and what-if/hypothetical parameters and endpoints are all unchanged. No backend files were changed and no dependencies were added; Inter is loaded via a font link.

## Testing performed (reduced budget)

- **Each task:** `tsc --noEmit` error count compared against the baseline, which stayed at **23 pre-existing errors** with none added.
- **End of run:** `vitest` 5/5 passing (the existing App smoke test was fixed to run, plus a small formatter test) and `vite build` clean.
- **Browser (Playwright, real backend):**
  - Full journey at 1440 px: risk assessment → capital → recommendation select/customize → visual charts → optimize → choose portfolio → recommendations → COVID stress test → CSV export.
  - Refresh restores the step; the Advanced tab is locked after a portfolio is selected; Recommendations stays locked until a portfolio is chosen.
  - Keyboard selection of a scenario card works.
  - Ticker Info tested with AAPL (USD) and BONEX.ST (SEK), including suggestions.
  - The full journey was repeated at 390 px with a horizontal-overflow check on every screen; it was zero after the T17 fixes.
- **Not run:** the axe scan, a tablet (768 px) pass, and the under-19 storyline flow (restyled, logic untouched).

## Deferred items

- **ScenarioResultPanel extraction (T13): closed by decision.** The owner chose to keep the two scenarios different. The COVID and 2008 blocks are not near-duplicates. They differ in logic: Jan-2020 normalization only for COVID, different projection-line joining, threshold reference lines and correlation breakdown only for 2008, and conflicting tooltip definitions (recovery to 100% vs 95% of peak). Merging them requires a product decision on which version is correct. Both blocks are restyled in place.
- Axe audit, tablet pass, and a dark-mode toggle (tokens exist but nothing activates them).

## Known issues observed (pre-existing, not addressed)

- **Local backend data.** Mini-lesson assets come back empty, so the lesson shows its "Unable to load" state. The 2008 scenario fails ("No portfolio data available") for the test tickers.
- **Ticker Info annualized return.** BONEX.ST shows "+4903%", which suggests the backend already sends a percent and the UI multiplies by 100 again. The math was left untouched.
- **Stress-test risk-profile chip** shows the raw id (`moderate`).
- The 23 pre-existing TypeScript errors remain, mostly in recharts typings and the narrow `selectedPortfolio` union.
- The unreferenced components (RecommendationsTabReview, EfficientFrontierChart, RiskReturnChart, SectorDistributionChart) are untouched per the plan.
- The main JS chunk is still about 800 KB (recharts plus the Ticker route).
