# UX/UI Modernization Plan: Portfolio Navigator Wizard (deployed version)

**Scope:** the deployed application, `origin/main` @ `70471c5c` (Fly.io app `portfolio-navigator-wizard`).
**Branch:** `ux-modernization-v2`
**Status:** APPROVED, Track B (2026-12-03). Defaults applied: `50 000 SEK`, D1–D3 carried over.
**Reference work:** branch `ux-modernization-impl` contains a completed modernization (Phase 1 + Phase 2) of an *older* version of this app. Its shared components, tokens, formatting and chart utilities are reused here. Its per-screen edits are not, because the deployed files have diverged too far (see A2).

> **Stack note.** The prompt's Streamlit-specific items (`st.columns`, `session_state`, custom CSS injection) do not apply. This is **React 18 + Vite + TypeScript, Tailwind + shadcn/ui (Radix), Recharts**, with a FastAPI + Redis backend. Each Streamlit concept is mapped to its React equivalent: layout → Tailwind grid / shared layout components; state → `useWizardState` / `usePortfolioState` (localStorage); theming → CSS-variable tokens in `index.css` plus the existing `.theme-dark` class.

---

## Can this be completed in 1 day?

**Not the full scope. The core can be done in one long day.**

| | Old branch (done) | Deployed version (this plan) |
|---|---|---|
| `PortfolioOptimization.tsx` | 5,306 lines | **8,634** |
| `StressTest.tsx` | 2,902 | **4,985** |
| `StockSelection.tsx` | 2,951 | **3,796** |
| `RiskProfiler.tsx` | 1,036 | **2,537** |
| `EfficientFrontierChart.tsx` | 158 | **1,587** |
| Finalize Portfolio (Builder / Optimize / Final Analysis / Tax & Summary) + Complete | did not exist | **~6,400 lines across 11 files** |
| Dark theme | none | **exists; must keep working** |

The old branch took about 10 hours of active implementation for a codebase roughly half this size. Reusing its foundations saves about 3–4 hours: tokens, 22 shared components, format, chart theme and series colors are ready and tested. The per-screen work is larger here, and two areas are new: the Finalize/Tax screens and dark-theme parity.

- **Track A, "1-day" (≈ 9–10 h):** P0 + the mechanical token sweep + Tax/Finalize semantics.
  - Delivers: a consistent modern look on **every** screen in **both** themes, all correctness/accessibility bugs fixed, a new header and stepper, and unified number formatting.
  - Does not deliver: structural re-layouts of the big screens (Optimization, Stress Test, Stock Selection). They get the new tokens, typography and components, but their internal arrangement stays.
- **Track B, full (≈ 17–19 h, i.e. 2 working days):** Track A plus structural per-screen redesign (V4–V9) equivalent to what the old branch received.

Recommendation: **approve Track B, executed in Track A order**. After day 1 the app is already shippable and modernized everywhere. Day 2 adds the structural improvements screen by screen, each one independently committable and revertible.

---

# PART A: UX/UI MODERNIZATION PROPOSAL

## A1. Executive Summary

### Current product assessment
The engine is strong. The app runs a risk questionnaire with a two-dimension (analytical/emotional) result, live recommendations, mean-variance and market-wide optimization with CML, a multi-factor quality score, a triple Monte Carlo comparison, two historical crisis replays, a crisis timeline, hypothetical scenarios, a full Swedish tax layer (ISK/KF/AF, courtage classes, tax-free level, tax-drag projection), and PDF/CSV export.

The presentation does not match that rigor:
- It has no app header or brand.
- The 8-step progress is shown only as 1.5 px dots.
- About 1,400 raw Tailwind palette classes produce a different color dialect per screen.
- Number formats are mixed (`50,000 SEK` / `50 000 SEK` / `0,00 SEK` / `4,639.5 SEK`).
- Red and green are used decoratively, so "0 SEK tax" and "+80 % gain" both appear in red.
- The dark theme breaks down on data screens because only about 40 % of the palette classes have `dark:` variants.

### Modernization objectives
1. One visual language across all 8 steps, the Finalize tabs, Glossary and 404, in both themes.
2. Make progress and navigation visible: a header, a labelled stepper, and a clear next action.
3. Make financial meaning unambiguous: semantic gain/loss/warning colors, consistent SEK/% formatting, tabular numerals.
4. Fix the interaction bugs found in the audit (A2, "Main usability problems").
5. **Preserve 100 % of functionality** (A10).

### Expected improvements
- A first impression of a credible financial tool rather than a generated prototype.
- Fewer dead-ends (toast blocking Continue, hidden Complete button, duplicate CTAs).
- WCAG-AA contrast in both themes.
- A single component/token system that makes future screens cheaper to build.

## A2. Existing Application Assessment

### Architecture
- `App.tsx`: routes `/` (wizard), `/glossary`, `*` (404). It also hosts the `Toaster` + `Sonner` toasters and the `ThemeProvider`.
- `PortfolioWizard.tsx` (445 lines) drives 8 steps:
  - Steps: `welcome → risk → capital → stocks → optimization → stress-test → finalize → thank-you`.
  - State: `useWizardState` (localStorage `wizard_flow_state`, auto-saved) and `usePortfolioState` (`finalize_portfolio_state`).
  - Validation: `wizardValidation.ts` (redirect + toast when prerequisites are missing) and `wizardInvalidation.ts` (downstream data cleared when upstream inputs change).
  - Behavior: a welcome-back prompt, keyboard and swipe navigation on simple steps, `WizardStepErrorBoundary`, and `StepHelpButton` (a sheet with per-step help that links to `/glossary`).
- `FinalizePortfolio.tsx` (2,347 lines) holds 4 visible tabs gated by `tabValidation.ts`: Portfolio Builder → Optimize → Final Analysis → Tax & Summary. A hidden `stress-test` tab content also exists.
- Theming:
  - `ThemeContext` + `ThemeSelector`, with "Classic" (`:root`) and "Dark" (`.theme-dark`, Linear-style monochrome) themes, stored in `portfolio-wizard-theme`.
  - Partial theme utilities: `utils/chartThemes.ts` and `utils/semanticColors.ts`, used by 12 files.
- Motion: framer-motion, gsap, canvas-confetti (ThankYou), and `useReducedMotion`.
- Quality baseline, measured on 2026-12-03:
  - `vite build` ✅
  - `vitest` **232/232** ✅
  - `tsc --noEmit` has **49 pre-existing errors**: 20 in tests/stories, 29 in app files. The gate is **no new errors**.

### Current navigation
- **Header:** a step title plus "Step N of 8" and a percentage, a progress bar, and 8 tiny dots. Completed dots are clickable, but they carry no labels.
- **Floating controls:** the theme toggle floats at the top-right of the viewport, detached from the header. The help "?" floats at the bottom-right inside the sticky nav.
- **Sticky bottom nav:** Previous / Continue (the label varies: "Skip Stress Test", "Complete & Proceed", "Complete").
- **Glossary:** reachable only through the help sheet.
- **"Start over":** exists on the Welcome-back prompt and on the Complete step. **There is no Start-over control in the header, and this plan does not add one.**

### Current visual identity
- Light theme: an old Lovable palette (blue primary `214 84% 56%`, green accent `142 76% 36%`), gradient tokens, `shadow-elegant`/glow, centered titles, and pastel tinted metric cards (green/amber/violet with decorative corner circles).
- Dark theme: near-black and gray, with the primary as light gray.
- No product font (system stack).

### Measured styling debt (app components, excluding `components/ui`)
| Metric | Count | Worst files |
|---|---|---|
| Raw palette classes (`text-green-600`, `bg-blue-50`, …) | **1,399** | PortfolioOptimization 388, StressTest 258, StockSelection 178, FinalAnalysisComponents 174 |
| `dark:` variants | 534 | → about 60 % of colored surfaces do not adapt to dark |
| Hard-coded hex colors | 248 | PortfolioOptimization 80, StressTest 53, FinalAnalysisComponents 30, EfficientFrontierChart 21 |
| `text-xs` / `text-[10–11px]` | 589 | StressTest 108, PortfolioOptimization 105, StockSelection 77 |
| Inline `style={{}}` | 339 | PortfolioOptimization 147, EfficientFrontierChart 54, Portfolio3PartVisualization 52 |
| Emoji used as icons | 90 | RiskProfiler 63 |
| `console.log` | 50 | StockSelection 20 |

### Existing component patterns
- shadcn Card/Tabs/Badge/Select/Sheet/Tooltip.
- `StepCardHeader`, `StepHeaderIcon`, `DataSourceAttribution`, skeletons, `FinanceTooltip` (glossary-backed), `sticky-nav`, `animated-number`.
- Each large screen re-implements metric tiles, comparison tables and chart frames locally.

### Existing interaction patterns
- Tab-based sub-flows inside steps, with gating (disabled tabs).
- Toasts for validation and progress ("Risk profile complete! You're 25 % done.").
- Expandable "Understanding this chart" / "How to read this" blocks.
- Zoomable frontier chart, legend toggles, percentile buttons on Monte Carlo.

### Main usability problems (ranked; all observed in the live walkthrough)
| # | Problem | Where | Severity |
|---|---|---|---|
| U1 | **The error toast covers the sticky Continue button** (bottom-right) and intercepts clicks until it times out. Hovering pauses the timer, so the user can be stuck. | `App.tsx` Sonner position vs `sticky-nav` | High |
| U2 | **The Tax & Summary tab has no Complete button** until the account type *and* courtage class are chosen, and nothing tells the user why | `FinalizePortfolio.tsx` | High |
| U3 | **Two identical "Continue to Final Analysis" buttons** are on screen at the same time | `FinalizePortfolio.tsx:1341` and `:1634` | Medium |
| U4 | Screen-reader names "Go to Continue" / "Go to Previous" / "Go to Skip Stress Test" | `ui/sticky-nav.tsx:100,112` | Medium (a11y) |
| U5 | **Monte Carlo "all portfolios" hover:** the three series use separate datasets, so hover dots do not align with the browsed point. This is the same defect fixed on the old branch. | `FinalAnalysisComponents.tsx:1088–1116` (shared by Optimization > Recommendations and Finalize > Final Analysis) | Medium |
| U6 | Sector bars lose their gain/loss colors: `Bar fill={fn}` is ignored by Recharts | `StressTest.tsx:1850, 3161` | Medium |
| U7 | Stress Test results show a tab bar with a single "Overview" tab until "Show detailed analysis" is clicked, which looks broken | `StressTest.tsx` | Low |
| U8 | Progress dots are 1.5 px and unlabelled. "Step 4 of 8" counts Welcome and Complete. | `PortfolioWizard.tsx` | Medium |
| U9 | Red used for non-losses: "0 SEK" tax in red, the "25th percentile +80 %" card in red, the AF bar in red | Tax tab, `FiveYearProjectionChart`, `TaxComparisonChart` | Medium |
| U10 | Mixed number formats (`50,000` / `50 000` / `0,00` / `4,639.5 SEK`) and "kr" prefix + "(SEK)" label duplication | Capital, Stock Selection, Optimization, Finalize | Medium |
| U11 | Dark theme: pastel `bg-*-50` cards, raw hex chart colors, and the frontier canvas render poorly or with low contrast | Optimization, Stress Test, Finalize | Medium |
| U12 | Risk result: unequal card widths, duplicated spectrum, truncated "Very…" labels, emoji icons | `RiskProfiler.tsx`, `RiskSpectrum.tsx`, `CategoryCard.tsx` | Low–Medium |
| U13 | Recommendation card: "Selected" and "Top Pick" badges stack in the corner; a single card sits left-aligned in an empty grid | `StockSelection.tsx` | Low |
| U14 | The Welcome feature tiles omit Finalize/Tax & Export, the product's most distinctive feature | `WelcomeStep.tsx` | Low |
| U15 | Optimization error copy ("only 1/4 tickers have data … ensure you have selected at least 2 tickers") blames the user for a data gap | `PortfolioOptimization.tsx` | Low |

*Out of scope:* local backend data gaps (mini-lesson "Unable to load financial data", tickers without prices). These are data-environment issues, not UI issues, as agreed earlier.

## A3. Feature and Functionality Inventory

| Area | Features (all must survive) |
|---|---|
| **Shell** | 8-step wizard; step title, "Step N of 8", %, progress bar, clickable completed steps; auto-save indicator; theme toggle (Classic/Dark, persisted); help sheet per step with glossary link; sticky Previous/Continue with context labels; keyboard (←/→) and swipe nav on simple steps; error boundary per step; welcome-back prompt (Continue / Start fresh); validation redirect + toast; downstream invalidation; progress toasts; landscape hint on mobile; reduced-motion support |
| **Welcome** | Hero, feature tiles, Start building CTA, welcome-back prompt |
| **Risk Profile** | Screening questions (age band and contradiction handling, temporal anchoring prompt), 12-question questionnaire with "What does this mean?" help, flag alerts, results page: category card, risk spectrum, score + range bar, analytical vs emotional 2-D map, Review answers / Continue |
| **Capital** | SEK input with validation, presets/formatting, progress toast |
| **Stock Selection** | Mini-Lesson tab (two-asset chart, lesson content); Recommendations tab (SmartRecommendations, cards with return/risk/diversification/allocations, Use This Portfolio / Selected, Top Pick); Show advanced options; Customize Your Portfolio (EnhancedStockSearch, allocation editing, AllocationSummaryCard); "Your Portfolio Performance" metrics; Portfolio3PartVisualization; sector distribution |
| **Optimization** | Overview tab; Optimization tab (stock universe scatter with zoom/navigation, Refresh, "Why run Optimize?" expander, Optimize); Analysis tab (efficient frontier with zoom/reset, 7 toggleable series, risk-profile constraint banner, "Understanding this chart", comparison table Current/Weights-Opt/Market-Opt with deltas, tickers, top weights, key strengths, Select buttons, optimized allocations list); Recommendations tab (performance summary, risk-profile compliance, multi-factor quality score and factor breakdown with glossary tooltips, quality comparison, triple Monte Carlo with percentile buttons, table, "How to read this", portfolio toggles); data-source attribution; `RecommendationsTabReview` |
| **Stress Test** | Scenario selector (COVID-19, 2008); Run; Skip; results Overview (portfolio summary with provenance, resilience score gauge, crisis analysis metric chips with tooltips, value-over-time chart with peak/trough markers + projection, "Understanding this section", advanced risk metrics VaR/CVaR/Beta/Tail/Downside); Show detailed analysis → Timeline (event-marker chart, key events list, peak/trough), Monte Carlo, Scenarios (hypothetical scenarios, WhatIfCalculator); Complete & Proceed |
| **Finalize** | Portfolio Builder (search ~1,432 tickers, quick picks, "Not sure where to start?", 3–4 stock limit, allocation edit, Confirm Portfolio); Optimize (current summary, Run Optimization, comparison, Continue); Final Analysis (performance summary, quality, Monte Carlo, Stress Testing section with Run Stress Test); Tax & Summary (TaxEducationPanel "Learn: Swedish Investment Taxation", account type / tax year / courtage selects, ISK/KF/AF comparison tiles + chart, tax-free note, "Compare tax by capital and year", Costs & Tax-Free Level (TotalCostsCard, TaxFreeVisualization), 5-Year Projection with stress-scenario select, percentile cards, probabilities, band chart, Export: portfolio name, PDF, CSV ZIP); tab gating; "Back to Tax & Summary" deep-link from Complete |
| **Complete** | Thank-you, confetti, Back to summary, Start over |
| **Glossary** | Back to wizard, term list (`finance-glossary.ts`) |
| **404** | Message + Return to Home |
| **Backend contracts** | Not touched by this plan |

## A4. Proposed Design Direction

**"Quiet precision"**, carried over from the old branch and extended to two themes. Numbers are the interface. Surfaces are neutral, there is one accent for actions and the current selection, semantic color is reserved for financial meaning, and gradients, glow and decorative circles are removed.

Principles:
1. **Tokens or nothing.** Every color comes from `index.css`; charts read the same tokens through `chartTheme.ts`. This is also what makes the dark theme work: tokens are redefined once under `.theme-dark` instead of 1,400 `dark:` variants.
2. **Direction needs two channels.** A delta is always shown with a sign/arrow plus color; red only means loss or danger, and green only means gain or OK.
3. **One card, three densities** (default / compact / stat).
4. **Visible map.** All 8 steps are labelled; every step shows where Continue goes.
5. **Density is a feature.** No information is removed; alignment, grouping and tabular numerals are improved instead.
6. **Label the data's origin** (live / cached / estimated / projected), using the existing `ProvenanceBadge`.

Reference quality (not to copy): Linear/Stripe for hierarchy, Mercury/Ramp for financial figures, Wise for the stepper. The dark theme keeps its current Linear-style monochrome identity; only semantic and chart tokens are added for it.

Carried-over decisions from the old branch (approved earlier):
- **D1:** portfolio identity colors are Current = slate, Weights-Opt = blue, Market-Opt = violet.
- **D2:** `text-xs` = 13 px plus a `caption` size.
- **D3:** long explanatory blocks become "Learn more" expanders.

## A5. Proposed Information Architecture

- **No steps, tabs or routes are added or removed.** Finalize keeps its 4 tabs and gating; the hidden stress-test tab is untouched.
- **Header (new `AppShell`)**:
  - Brand on the left.
  - Labelled `WizardStepper` in the center/below. It uses the same 8 steps and clickable completed steps, and collapses on mobile to "4/8 · Stock Selection" plus a bar.
  - Auto-save status, Help and Theme toggle on the right. These are the same components moved out of floating positions.
  - The Glossary is added to the Help sheet header and the footer.
  - No "Start over" (as confirmed).
- **Toasts** move to top-center, so they never overlap the sticky nav (fixes U1).
- **Stress Test results:** "Show detailed analysis" stays, but the tab bar is hidden until detail is shown, and then appears with all 4 tabs (fixes U7). Behavior is otherwise identical.
- **Finalize Tax tab:** "Complete" is always visible but disabled, with the reason "Choose account type and courtage class to finish" (fixes U2). The gating logic is unchanged.
- **Finalize Optimize:** one "Continue to Final Analysis" (fixes U3).

## A6. Page-by-Page Redesign Specification

Each item lists **Keep** (features), **Change** (presentation) and the **Track** (A = 1-day sweep, B = structural).

0. **Shell** (`App.tsx`, `PortfolioWizard.tsx`, `ui/sticky-nav.tsx`, `ThemeSelector`, `StepHelpButton`)
   - Change (A): `AppShell` + `WizardStepper` (ported); Sonner to top-center; sticky-nav aria-labels become "Previous step: Capital Input" / "Next step: Optimization" using the step titles; Inter; tokens v2 for both themes.
   - Keep: every shell feature in A3.
1. **Welcome**
   - A: tokens and type.
   - B: left-aligned hero, 7 tiles including "Finalize, tax & export", and a secondary Glossary link.
2. **Risk Profile**
   - A: tokens, emoji → lucide icons (a mapping table is in the prompt), equal-width result cards.
   - B: result page as a 2-column layout. The left column holds category + score range, and the right column holds the 2-D map. The spectrum is shown once, with abbreviations and full labels in tooltips.
3. **Capital**
   - A: single "SEK" suffix (drop the "kr" prefix), `formatSEK`.
4. **Stock Selection**
   - A: tokens, `MetricChip`/`StatCard` for performance metrics, badges moved into the header row.
   - B: `PortfolioCard` grid (1–3 columns, centered when a single card is shown), `AllocationStatus` in Customize, "Learn more" in the mini-lesson.
5. **Optimization**
   - A: tokens, chart colors via `seriesColors` (D1), `DataTable` look for the comparison table, `formatSEK/Pct`, friendlier data-gap copy (U15).
   - B: Phase-2-style layout per tab: `ChartPanel` frames, `ChartLegend` toggles, allocation list as `DataTable`, quality factors as a `KeyValueList` with bars, Monte Carlo with `PercentileStrip` + the merged-dataset hover fix (U5, which is **A** because it is a bug).
6. **Stress Test**
   - A: tokens, `MetricChip` for crisis metrics, `Gauge` for resilience, `<Cell>` bar colors (U6), hide the single-tab bar (U7).
   - B: `ChartPanel` for every chart, `eventColor` for timeline events, `ProbabilityList` for Monte Carlo/Scenarios.
7. **Finalize**
   - Builder: A tokens; B `AllocationStatus`.
   - Optimize: A one CTA (U3).
   - Final Analysis: inherits the FinalAnalysisComponents fixes.
   - Tax & Summary:
     - A: semantic colors (0 SEK tax = neutral/gain, AF tax = warning, never red).
     - A: percentile cards: 25th/75th/median use the identity scale, not red/green, and their deltas use a sign + gain/loss.
     - A: `TaxComparisonChart` bars via `<Cell>` with a visible zero-height baseline label.
     - A: disabled Complete with a reason (U2).
     - B: settings as one compact form row; Export as a final summary card.
8. **Complete**
   - A: tokens.
   - B: summary chips (risk profile, capital, holdings, account type) above Back to summary / Start over. Confetti is kept and respects reduced motion.
9. **Glossary / 404**
   - A: tokens, readable max-width, alphabetical anchors (B).

## A7. Component and Design System Changes

**Tokens (`index.css`).** These are ported from the old branch, with a new dark counterpart:

| Token | Classic (light) | Dark (`.theme-dark`) | Use |
|---|---|---|---|
| `--background` / `--card` | `220 20% 98%` / `0 0% 100%` | keep current `222 10% 5%` / `222 10% 8%` | canvas, cards |
| `--foreground` / `--muted-foreground` | `222 32% 12%` / `220 10% 42%` | keep / `220 8% 62%` | text |
| `--primary` | `221 70% 46%` | keep `0 0% 85%` (monochrome identity) | actions |
| `--gain` / `--loss` | `152 60% 32%` / `0 68% 46%` | `152 55% 52%` / `0 75% 63%` | financial direction only |
| `--warning` / `--info` | `38 90% 44%` / `210 80% 46%` | `38 90% 58%` / `210 85% 65%` | caution / info |
| `--risk-1…5` | blue→slate→teal→amber→red | lightened +15 L | risk categories |
| `--series-current/weights/market` | slate / blue / violet (D1) | lightened for contrast on near-black | portfolio identity |
| `--chart-canvas/grid/axis/text` | old-branch values | `222 10% 8%` / `220 8% 20%` / `220 8% 45%` / `220 8% 80%` | Recharts |

- `--accent` stops being green. Gradient and glow utilities are kept as no-op aliases, so no class reference breaks.
- **Typography:** Inter via Google Fonts, a `.tabular` numerals utility, `text-xs` = 13 px, `caption` = 12 px (D2).
- **Shared components** (ported from `ux-modernization-impl:frontend/src/components/app/`, ≈ 1,500 lines, already built and used):
  - StatCard, MetricChip, SectionHeader, LoadingState, ErrorPanel, InlineAlert, ProvenanceBadge
  - AppShell, WizardStepper, StepShell
  - PortfolioCard, AllocationStatus, DataTable, KeyValueList
  - ChartPanel, ChartLegend, ChartTooltip, SeriesMarker, Gauge, PercentileStrip, ProbabilityList
  - Expandable, InfoTip, tones
  - Plus `lib/format.ts`, `lib/chartTheme.ts`, `lib/seriesColors.ts`.
  - On porting, each component is checked for dark-theme tokens. They already use tokens only, so this is a verification step, not a rewrite.
- **Existing `utils/chartThemes.ts` and `utils/semanticColors.ts`:** these are re-pointed to read from the new tokens/`seriesColors`. Their exports are kept, so the 12 consumers keep compiling.
- **Rules:** no new raw palette classes or hex values in app components. Numbers go through `format.ts`. Red and green are for direction only.

## A8. Industry-Specific Improvements
- Swedish conventions:
  - SEK is shown as `50 000 SEK` (sv-SE grouping, no decimals for whole kronor) everywhere; percentages as `25.2 %`.
  - One format per value type, applied through `formatSEK` / `formatPct`.
  - *Decision point:* SEK with sv-SE grouping, or `kr`. Default: **SEK**, because the app already labels everything SEK.
- Provenance: projected vs historical vs simulated values are labelled ("(proj)" already exists; `ProvenanceBadge` is used consistently).
- Risk communication: percentiles are never colored as "bad" when positive; downside metrics (VaR/CVaR/drawdown) use `loss`, upside uses `gain`.
- Educational content stays (help sheet, glossary, mini-lesson, tax education), behind consistent "Learn more" expanders.

## A9. Performance and Technical Improvements (redesign-relevant only)
- The cosmetic sweep has no logic changes. Large files are edited by targeted scripts, not rewritten.
- `console.log` (50) is left untouched, because it is outside the UX scope. It can be removed later as a separate hygiene task if wanted.
- No new dependencies except the Inter font link. framer-motion/gsap stay where they are used.
- The JS bundle is unchanged apart from ≈ 1,500 lines of shared components, which also *replace* duplicated local markup.

## A10. Feature Preservation Matrix

| Feature | Current location | After modernization | Verified by |
|---|---|---|---|
| 8 steps + clickable completed steps | `PortfolioWizard` dots | `WizardStepper` (same handler `goToStep`) | parity: step titles + click |
| Auto-save + welcome-back | `useWizardState`, Welcome | unchanged logic; indicator in header | reload test |
| Theme toggle (persisted) | floating `ThemeSelector` | same component inside header | toggle + reload |
| Help sheet + glossary link | floating `StepHelpButton` | same component inside header | open sheet |
| Keyboard / swipe nav | `useKeyboardNavigation` / `useSwipeNavigation` | unchanged | ←/→ on Capital |
| Validation redirects + toasts | `wizardValidation` | unchanged; toasts top-center | Continue without selection |
| Invalidation on upstream change | `wizardInvalidation` | unchanged | unit tests |
| Risk questionnaire, flags, contradiction, temporal prompt | `RiskProfiler` & co. | same components restyled | parity: result score/category |
| Risk result 2-D map + spectrum + score range | `ResultsPage`, `TwoDimensionalMap`, `RiskSpectrum` | same, re-laid-out (B) | screenshot + values |
| Capital input + validation | `CapitalInput` | same | parity: value |
| Mini-lesson, recommendations, Use/Selected, customize, search, advanced options | `StockSelection` & co. | same controls | parity: controls list |
| Stock universe scatter (zoom/nav/refresh), Optimize | `PortfolioOptimization` | same | parity |
| Frontier (zoom/reset, 7 series toggles), comparison, Select ×3, allocations | `EfficientFrontierChart`, `PortfolioComparisonTable` | same | parity: numbers |
| Quality score, factors, glossary tooltips, triple Monte Carlo, percentiles | `FinalAnalysisComponents` | same + hover fix | parity: numbers |
| Stress scenarios, run, skip, all 4 result tabs, what-if, hypotheticals | `StressTest` & co. | same | parity: numbers |
| Finalize 4 tabs + gating, builder, optimize, analysis, stress section | `FinalizePortfolio`, `tabValidation` | same; one CTA instead of two | parity |
| Tax settings, comparison, tax-free, costs, 5-yr projection + stress select, probabilities | Tax components, `FiveYearProjectionChart` | same values, semantic colors | parity: numbers |
| PDF / CSV export, portfolio name | `FinalizePortfolio` | unchanged handlers | click → download event |
| Complete: Back to summary (deep-link to tax tab), Start over, confetti | `ThankYouStep` | same | click both |
| Glossary, 404 | pages | same | visit |
| Reduced motion, print styles, landscape hint | `index.css`, hooks | unchanged | — |

## A11. Expected Outcomes
- A consistent, professional appearance on 100 % of screens in both themes.
- 7 interaction/a11y bugs fixed (U1–U7).
- Raw palette classes go from 1,399 to < 100. The rest are inside charts, where tokens are mapped through `chartTheme`.
- One number format per value type.
- Zero features removed (A10), with numbers verified identical by the parity harness.

---

# PART B: STEP-BY-STEP IMPLEMENTATION ROADMAP

## B1. Implementation Principles
1. **Port, don't rewrite.** Copy the shared kit from `ux-modernization-impl` and apply screen changes via targeted, anchored edits.
2. **Presentation only.** No changes to API calls, state shape, validation, gating or calculations, except the explicit bug fixes U1–U7.
3. **One task = one commit = push** (standing instruction), with the message prefix `V<n>:`.
4. **Minimal sufficient testing** (standing instruction). Per task:
   - `tsc` with **no new errors** (≤ 49)
   - `vitest` 232 passing
   - `vite build`
   - At each phase end: the parity harness (recorded API replay comparing visible numbers, control lists and 390 px overflow at the checkpoints) plus light and dark screenshots of touched screens.
5. **Time limiter.** Each task has a hard cap of **1.5× its estimate**, logged with start/end times in `.ux-baseline/timelog.txt`. Every shell/browser command carries an explicit timeout. When a task passes its estimate, the slowness is **investigated before continuing**: was it the build/test commands, the browser harness, file size (anchoring edits in 5–9k-line files), backend latency, or rework? The cause is recorded in the timelog and the report. When the cap is hit, the completed, gate-passing part is committed, the remainder goes under "Follow-ups" in the implementation report, and work moves on. Work runs inline and in sequence (no parallel agents) to avoid duplicated context and file conflicts.
6. **Both themes are always checked.** A change is not done until it looks right in Classic and Dark.

## B2. Prioritized Task Breakdown

| ID | Pri | Track | Task | Files | Depends | Est. | Risk |
|---|---|---|---|---|---|---|---|
| V0 | P0 | A | Parity harness for the deployed flow (record API once against the local backend, 16 checkpoints incl. 4 Finalize tabs + Complete, both themes) | `.ux-baseline/` (git-excluded) | — | 0.75 h | Low |
| V1 | P0 | A | Foundations: tokens v2 (Classic + Dark), Inter, type scale, port `components/app/*`, `format.ts`, `chartTheme.ts`, `seriesColors.ts`; re-point `chartThemes.ts`/`semanticColors.ts` | `index.css`, `tailwind.config.ts`, `index.html`, `src/components/app/*`, `src/lib/*`, `src/utils/chartThemes.ts`, `semanticColors.ts` | V0 | 1.5 h | Med (global look) |
| V2 | P0 | A | Bug/a11y fixes U1–U7 | `App.tsx`/`ui/sonner.tsx`, `ui/sticky-nav.tsx`, `FinalizePortfolio.tsx`, `FinalAnalysisComponents.tsx`, `StressTest.tsx` | V1 | 1.25 h | Low |
| V3 | P0 | A | App shell: `AppShell` + `WizardStepper`, header hosts auto-save, Help, Theme; glossary link | `PortfolioWizard.tsx`, `StepHelpButton.tsx`, `ThemeSelector.tsx` | V1 | 1 h | Med (nav) |
| V4 | P1 | A | **Token sweep**: scripted mapping of raw palette classes and hex values to tokens across all app components (mapping table in the prompt), then manual review of each file diff in both themes | all `components/wizard/*`, `pages/*` | V1 | 2.25 h | Med (visual) |
| V5 | P1 | A | Formatting: `formatSEK`/`formatPct` everywhere money/% is displayed; Capital suffix fix (U10) | Capital, StockSelection, PortfolioOptimization, Finalize, Tax*, FiveYear*, StressTest | V1 | 1 h | Low |
| V6 | P1 | A | Finalize & Tax semantics (U9), emoji → icons in Risk (U12 part), recommendation badge row (U13), data-gap copy (U15) | Tax*, `FiveYearProjectionChart`, `RiskProfiler` & co., `StockSelection`, `PortfolioOptimization` | V4 | 1 h | Low |
| **Track A total** | | | | | | **≈ 8.75 h + 1 h verification ≈ 1 long day** | |
| V7 | P1 | B | Welcome + Risk result + Capital structural (A6 §1–3) | `WelcomeStep`, `ResultsPage`, `CategoryCard`, `RiskSpectrum`, `CapitalInput` | V4 | 1.25 h | Low |
| V8 | P1 | B | Stock Selection structural (A6 §4) | `StockSelection`, `SmartRecommendations`, `AllocationSummaryCard`, `Portfolio3PartVisualization` | V4 | 1.5 h | Med |
| V9 | P1 | B | Optimization structural, 4 tabs (A6 §5) | `PortfolioOptimization`, `EfficientFrontierChart`, `PortfolioComparisonTable`, `FinalAnalysisComponents` | V4 | 2.5 h | Med–High (largest file) |
| V10 | P1 | B | Stress Test structural (A6 §6) | `StressTest`, `ResilienceScore`, `ScenarioSelector`, `WhatIfCalculator`, `TimelineScrollReveal` | V4 | 2 h | Med |
| V11 | P2 | B | Finalize structural: Builder, Optimize, Tax & Summary layout, Export card (A6 §7) | `FinalizePortfolio`, `PortfolioBuilder`, Tax*, `TotalCostsCard` | V4 | 1.75 h | Med |
| V12 | P2 | B | Complete, Glossary, 404 (A6 §8–9) | `ThankYouStep`, `pages/*` | V4 | 0.5 h | Low |
| V13 | P3 | A/B | Final parity run (both themes, 1440 + 390), implementation report, PR | `UX_UI_IMPLEMENTATION_REPORT.md` | all | 0.75 h | Low |
| **Track B total** | | | | | | **≈ 17–19 h (2 days)** | |

**Acceptance criteria (all tasks):** parity harness numbers identical to the baseline, the same control names (except the intentional renames in U3/U4), and no horizontal overflow at 390 px. Task-specific criteria are in each prompt (B4).

## B3. Schedule
- **Day 1 (Track A):** V0 → V1 → V2 → V3 → V4 → V5 → V6 → checkpoint. *The app is modernized and consistent everywhere and can be deployed.*
- **Day 2 (Track B):** V7 → V8 → V9 → V10 → V11 → V12 → V13.
- Each task is committed and pushed separately, so you can stop after any task with a working app.

## B4. Implementation Prompts (self-contained)

Shared context for every prompt:
- Repo worktree `pnw-deployed`, branch `ux-modernization-v2`.
- Stack: React 18 / Vite / TS / Tailwind / shadcn / Recharts.
- Presentation-only unless stated. Preserve every feature in A10.
- Gates: `npx tsc --noEmit -p tsconfig.app.json` (no more than 49 errors), `npx vitest run --environment jsdom` (232 pass), `npx vite build`.
- Commit `V<n>: <summary>` and push.

**V0: Parity harness.**
"Copy `.ux-baseline/ux-parity.cjs` from the main repo dir (branch `ux-modernization-impl`) into `pnw-deployed/.ux-baseline/` and add the directory to `.git/info/exclude`.
- Adapt the checkpoints to the deployed flow:
  - welcome, risk-result, capital, stocks-recs
  - optimization tabs ×4
  - stress overview, then timeline/monte-carlo/scenarios
  - finalize builder/optimize/analysis/tax (after choosing ISK + Start)
  - complete, glossary
- Navigate with `aria-label` names ("Go to Continue" today; accept both the old and the new V2 names).
- Seed state via localStorage `wizard_flow_state` with tickers that have local price data (`ALLFG.AS, ACS.MC, AKAM`, moderate, 50 000).
- Dismiss toasts by moving the mouse away before clicks.
- Record mode saves `api.json`; replay mode serves it. Capture visible numbers, button/tab names and `scrollWidth` at 1440 and 390, in both themes (set `portfolio-wizard-theme`).
- Produce `baseline/` now. Done when two consecutive replay runs produce identical output."

**V1: Foundations.**
"From branch `ux-modernization-impl` (main repo), copy `frontend/src/components/app/*`, `frontend/src/lib/format.ts`, `chartTheme.ts` and `seriesColors.ts` into `pnw-deployed/frontend/src/`.
- In `index.css` `:root`, replace the color tokens with the old branch's token block (see A7). Keep every existing variable name (gradient/shadow vars become neutral aliases), so no class breaks.
- In `.theme-dark`, keep the existing background/foreground/primary values and **add** dark values for gain/loss/warning/info/risk-1..5/series-*/chart-* per A7.
- `tailwind.config.ts`: add `gain`, `loss`, `warning`, `info`, `risk`, `series` colors; fontSize `xs: 13px`, `caption: 12px`; Inter font family. `index.html`: Inter from Google Fonts.
- Rewrite `utils/chartThemes.ts` and `utils/semanticColors.ts` so that their **existing exports keep the same names and shapes** but return values derived from `chartTheme`/`seriesColors`. They must read CSS variables at call time so that the dark theme applies.
- Verify each ported component uses tokens only.
- Accept: gates pass; light and dark screenshots of Welcome and Optimization > Analysis show no broken colors; the parity numbers are unchanged."

**V2: Bug and a11y fixes U1–U7.**
"(U1) Sonner `position="top-center"`, and check that the shadcn `Toaster` viewport doesn't overlap the sticky nav.
(U4) In `ui/sticky-nav.tsx`, change the aria-labels to `Previous step: ${prevLabel}` / `Next: ${nextLabel}`, and update the tests that assert the old names.
(U3) In `FinalizePortfolio.tsx`, keep a single 'Continue to Final Analysis' (the one at ~1634) and remove the one at ~1341 only if both render in the same state. Read the conditions first; if they are mutually exclusive, leave both and report back.
(U2) On the Tax & Summary tab, render the Complete action always. Disable it with helper text 'Choose an account type and courtage class to finish' until the existing condition is met. Do not change the condition.
(U5) In `FinalAnalysisComponents.tsx` (triple Monte Carlo, ~1080–1130), merge the three `histogram_data` arrays into one dataset keyed by bin (the `mergeHistograms` pattern from the old branch's `PortfolioOptimization.tsx`), and give each `Area` its own `dataKey`.
(U6) In `StressTest.tsx` ~1850 and ~3161, replace `Bar fill={fn}` with per-entry `<Cell fill=…>` using `seriesColors.direction`.
(U7) Hide the results `TabsList` while only the Overview tab is available.
- Accept: gates pass; manual check of each fix; parity is unchanged except the renamed aria labels and the single CTA."

**V3: App shell.**
"Wrap the wizard in `AppShell`:
- Left: brand 'Portfolio Navigator'.
- Right: auto-save status, `StepHelpButton` (refactored to accept `variant="header"` while keeping the floating behaviour for the old call sites, if any), and `ThemeSelector`.
- Replace the dots with `WizardStepper`, wired to the existing `steps`, `currentStep`, completed state and `goToStep`. Clickability rules must be identical.
- Mobile: a compact 'N/8 · Title' with a bar.
- Keep the progress %, the 'Step N of 8' text in the stepper's accessible name, keyboard/swipe, the error boundary and the welcome-back prompt.
- Add a Glossary link in the Help sheet header.
- Accept: gates pass; clicking a completed step works; theme toggle and help open from the header; no overflow at 390 px."

**V4: Token sweep.**
"Write `scratchpad/sweep.py`. It applies a mapping to `components/wizard/*.tsx` and `pages/*.tsx` (excluding `components/ui`, tests and stories):
- `text-(green|emerald)-(5|6|7|8)00` → `text-gain`; `bg-(green|emerald)-50` → `bg-gain/10`; `border-(green|emerald)-(2|3)00` → `border-gain/30`
- the same for `red|rose` → `loss`, `amber|yellow|orange` → `warning`, `blue|sky|indigo` → `info` (or `primary` when on a button/active state)
- `purple|violet` → `series-market`
- `gray|slate|zinc-(50|100)` → `bg-muted`, `-(200|300)` → `border`, `-(500|600)` → `text-muted-foreground`, `-(700|800|900)` → `text-foreground`
- Drop paired `dark:` variants that the token now covers.
- Hex values in charts: replace with `chartTheme`/`seriesColors` references where the hex appears in a JSX prop; leave hex inside data constants that are already semantic, and report them.
- Emit a per-file count report.
- Then review the diff file by file and take light and dark screenshots of each step (harness).
- Accept: raw palette classes are below 100; gates pass; parity numbers are identical; no unreadable text in the dark theme (spot-check contrast on metric chips, tables and badges)."

**V5: Number formatting.**
"Replace ad-hoc `toLocaleString`/`toFixed` money and percent rendering with `formatSEK`/`formatPct` from `lib/format.ts` in the listed files. **Do not change calculation code; change only display expressions.**
- CapitalInput: remove the 'kr' prefix and keep the 'SEK' label.
- Accept: values are equal numerically to the baseline (the harness normalises the grouping separator); one format per type across the app."

**V6: Semantic fixes.**
- Tax tiles and chart: ISK/KF '0 SEK' in `text-foreground` with a `gain` 'Tax-free' badge; AF in `warning`. `TaxComparisonChart` bars use `<Cell>` with the `warning` color and a 0-value label.
- `FiveYearProjectionChart` percentile cards: use the identity/neutral scale and show the delta with a sign plus gain/loss.
- RiskProfiler/QuestionDisplay/FlagAlerts emoji → lucide icons (map each emoji to the nearest icon; keep text intact).
- StockSelection: put the recommendation badges in one row ('Top Pick' then 'Selected').
- Optimization data-gap copy: 'Price history is missing for 3 of 4 holdings, so optimization needs at least 2 with data. Try different holdings or Refresh.'
- Accept: gates and parity pass."

**V7–V12: structural per-screen work.** Each prompt follows this template:
"Apply A6 §N to <files> using the shared components listed there.
- Keep every control and value listed in A10 for that screen.
- Re-layout only: grid/sections/headers/chart frames.
- Accept: parity identical, light and dark screenshots reviewed, 390 px with no overflow."

Per-screen specifics:
- **V7:** the ResultsPage 2-column layout and spectrum once, Welcome tile #7, Capital.
- **V8:** the PortfolioCard grid, AllocationStatus, mini-lesson Learn more.
- **V9:**
  - ChartPanel/ChartLegend for the universe and frontier charts.
  - Comparison as DataTable with D1 identity headers.
  - Allocations as DataTable.
  - Quality factors as a KeyValueList with bars.
  - Monte Carlo with PercentileStrip.
  - Edit `PortfolioOptimization.tsx` only via anchored replacements (8.6k lines).
- **V10:** ChartPanel for all charts, `eventColor` for the timeline, ProbabilityList.
- **V11:** a compact settings row, a Costs/Tax-free summary using StatCard, and an Export card. The builder uses AllocationStatus.
- **V12:**
  - ThankYou summary chips.
  - The Glossary gets alphabetical anchors and a max-width prose layout.
  - The 404 uses the AppShell.

**V13: Close-out.**
"Run the harness in both themes at 1440 and 390, and fix any diffs. Write `UX_UI_IMPLEMENTATION_REPORT.md` with these sections: what changed per task, the preservation matrix with verification results, before/after metrics and known follow-ups. Open a PR to `main` (do not merge or deploy)."

## B5. Testing and Regression Checklist (minimal, sufficient)
- [ ] `tsc` errors ≤ 49 (baseline), `vitest` 232/232, `vite build` OK: after every task
- [ ] Parity harness: all checkpoints have identical numbers and the same controls (minus intentional renames): after V1, V4, V6 and each of V7–V12
- [ ] Both themes: screenshots of every step plus the 4 Finalize tabs: after V4 and V13
- [ ] 390 px: no horizontal overflow at any checkpoint
- [ ] Manual one-pass: welcome-back resume, theme persistence, help sheet → glossary, export PDF + CSV download, Complete → Back to summary lands on the Tax tab, Start over clears state
- [ ] Toast never covers the sticky nav; Complete disabled-with-reason on the Tax tab

## B6. Rollback Strategy
- Each task is a separate pushed commit on `ux-modernization-v2`, so any task can be reverted with `git revert <sha>`. The V1 aliases keep old class names valid, so later tasks don't depend on reverting in order, except that V4–V12 need V1.
- `main` and the Fly.io deployment are untouched until you merge the PR. Rolling back production means not merging, or redeploying the previous image (`fly deploy --image <previous>`).
- The parity baseline is kept, so any regression is attributable to a specific task.

---

## Stage 4: Internal Review (self-check)
- **Scope:** every route (3), step (8), Finalize tab (4), Stress tab (4) and Optimization tab (4) is covered in A6, and every feature in A3 appears in A10. ✔
- **No feature loss:** the only removals are a duplicated CTA (U3, kept if the conditions turn out to differ) and floating placements of controls that move into the header. ✔
- **No rewrite:** all work is token/class/markup-level plus 7 bounded bug fixes. Calculations, API calls, state and gating are untouched. ✔
- **Dark theme:** handled at token level in V1; verified in V4/V13. ✔
- **Old-branch items intentionally *not* ported:** the TickerInfo page (removed in the deployed version), the header "Start over" (not in the deployed version, per your confirmation), and the Visual Charts tab layout (the deployed Stock Selection has a different tab structure).
- **Open decisions for you:** (1) Track A or B. (2) The SEK format (`50 000 SEK`, default). (3) Whether D1–D3 carry over unchanged (assumed yes).
