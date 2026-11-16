# UX/UI MODERNIZATION PLAN — Portfolio Navigator Wizard

**Branch:** `ux-modernization` · **Date:** 2026-11-16 · **Status:** AWAITING APPROVAL — no source files have been modified.

> **Important stack correction:** The project brief assumed Streamlit. The codebase is **not Streamlit**. It is a **React 18 + Vite + TypeScript** frontend (Tailwind CSS + shadcn/ui/Radix + Recharts + React Router + Lucide icons, originally scaffolded by Lovable) talking to a **FastAPI + Redis** backend. All Streamlit-specific requirements in the brief are therefore replaced by their React equivalents. Everything else in the brief (audit → plan → approval → controlled implementation) applies unchanged.

---

# PART A — UX/UI MODERNIZATION PROPOSAL

## A1. Executive Summary

### Current product assessment
Portfolio Navigator Wizard is a six-step guided workflow (Welcome → Risk Profile → Capital → Stock Selection → Optimization → Stress Test) that takes a retail investor from risk profiling to a stress-tested, MVO-optimized portfolio. The financial engine is genuinely sophisticated: adaptive risk questionnaires (MPT/Prospect-Theory mix, gamified under-19 flow), live two-asset diversification lessons, Redis-backed recommendations, triple optimization (current / weights-optimized / market-optimized) with efficient frontier + CML visualization, Monte Carlo simulation, quality scoring, and historical crisis stress testing with recovery-trajectory projections.

The UI, however, has grown by accretion over ~a year and reads as a prototype, not a financial product:

- **No design system in practice.** `index.css` defines proper HSL design tokens, but the five big components mostly bypass them with hardcoded Tailwind palette classes (`blue-600`, `emerald-50`, `slate-800`, …) and two separate inline `visualizationTheme` objects duplicated across files.
- **Generic AI-dashboard aesthetic** — exactly what the brief prohibits: gradient page background, gradient metric cards with decorative blurred circles, mixed emoji/icon systems, `shadow-elegant`/glow effects, and three different card idioms on a single screen.
- **Monolithic components**: `PortfolioOptimization.tsx` (5,215 lines), `StressTest.tsx` (2,876), `StockSelection.tsx` (2,841) with heavy copy-pasted markup (e.g., the COVID-19 and 2008 scenario result blocks are near-duplicates of ~500 lines each).
- **Navigation & orientation problems**: the wizard shell shows only a thin progress bar; three of the six steps contain their own internal tab systems with non-obvious sequencing (in Stock Selection the "Continue" button advances *tabs* before advancing *steps*); state is lost on page refresh.
- **Trust and clarity gaps**: fallback/hardcoded metrics are shown with the same visual weight as live calculations; Sharpe ratio is deliberately zeroed in step 4 but shown prominently in steps 5–6; success messages are chosen by `Math.random()` *inside render* (text changes on every re-render); SEK and USD formats are mixed.

### Modernization objectives
1. A single, centralized design system (tokens + reusable components) that every screen actually uses.
2. A professional, restrained visual identity appropriate for a financial product (neutral surfaces, one accent color, semantic gain/loss colors, tabular numerals).
3. Clear wizard navigation: visible step map, consistent step shell, consistent in-step sub-navigation, persisted state.
4. Consistent financial data presentation (currency, percent, signs, color + symbol redundancy).
5. Honest states: labeled data provenance (live vs. fallback), consistent loading/empty/error states.
6. Reduced duplication so the UI stays maintainable — without rewriting business logic.

### Expected improvements
Faster orientation (users always know which step and sub-view they are in), higher trust in the numbers, coherent branding across all six steps and the Ticker Info page, usable mobile/tablet layouts, and a codebase where a style change is a one-file edit instead of a 40-file grep.

---

## A2. Existing Application Assessment

### Architecture
```
frontend/ (React 18 + Vite + TS)
  src/App.tsx                 → Router: "/" (wizard), "/ticker-info", "*" (404)
  src/components/PortfolioWizard.tsx   → step state machine (useState), 6 steps
  src/components/wizard/*     → one monolith per step + chart components
  src/components/ui/*         → full shadcn/ui kit (35+ primitives, mostly stock)
  src/config/api.ts           → API endpoint map (relative URLs via Vite proxy)
  src/index.css               → HSL token definitions (partially unused)
  tailwind.config.ts          → token-mapped Tailwind theme + animations
backend/ (FastAPI + Redis)
  routers/portfolio.py (10,107 lines), strategy_buckets.py; utils for MVO,
  stress testing, Redis-first data service, auto-regeneration
```

### Current navigation
- Top bar: app title (centered) + one absolutely-positioned "Ticker Info" link (`absolute right-6` — overlaps the centered title at narrow widths).
- Wizard: numbered circle, step title, "Step N of 6", percent complete, 1.5-px progress bar. **No visible list of steps, no way to see what's ahead, no clickable step navigation, no per-step URLs.**
- In-step tabs: Stock Selection (Mini-Lesson / Recommendations / Visual Charts + a *hidden* fourth "dynamic-generation" tab reachable only via an "Advanced Options" button), Optimization (Overview / Optimization / Analysis / Recommendations with gated tab enabling), Stress Test (seven-column `grid-cols-7` tab bar: Overview / Timeline / Compare / Monte Carlo / What-If / Scenarios).
- All wizard state lives in React `useState` — a refresh or accidental navigation loses everything after up to 15 minutes of work.

### Current visual identity
- Page background: `bg-gradient-to-br from-blue-50 to-indigo-100` (wizard) vs. flat `bg-gray-100` (404) vs. plain white (Ticker Info).
- Metric "stat cards": gradient fills (`from-emerald-50 to-emerald-100`) with decorative translucent circles — repeated with copy-paste variations in at least 5 places.
- Charts: a third, separate aesthetic — cream canvas `#FAFAF4`, 18px radius, its own text/axis color palette — defined twice as `visualizationTheme` objects in `PortfolioOptimization.tsx` and `Portfolio3PartVisualization.tsx`.
- Icon circles (`w-16 h-16 bg-gradient-primary rounded-full`) head most steps; the risk profiler uses emoji instead for the under-19 flow and hex color codes (`#00008B`…) for risk categories that ignore the token system.
- Typography: default system font stack; headings range arbitrarily from `text-xs font-medium` section labels to `text-3xl`; dense screens overuse `text-xs`.

### Existing component patterns
- shadcn/ui primitives are used correctly (Card, Tabs, Button, Slider, RadioGroup, Alert, Progress, Tooltip, Badge, Switch, Table, Input).
- But **no app-level composite components exist**: every stat card, portfolio recommendation card, loading spinner, error panel, section header, and chart legend is hand-written inline, duplicated per usage.
- Loading states: at least four idioms — `Loader2` spin, hand-rolled `animate-spin rounded-full border-b-2` divs, inline SVG spinners, an indeterminate `<Progress value={undefined}>`, and a **simulated** progress bar (stress test fakes percent with `setInterval`).

### Existing interaction patterns
- Navigation buttons (`Previous` / `Continue`) are consistent in placement but inconsistent in behavior: in Stock Selection "Continue" advances internal tabs twice before leaving the step; the button label switches to "Need 3+ Stocks".
- Clickable `<div>`s (storyline options, strategy selector cards, scenario cards) that are not keyboard-accessible buttons.
- Charts: sophisticated box-zoom + legend-toggle interactions in Optimization; simpler hover interactions elsewhere; interaction affordances are not explained consistently.

### Main usability problems (ranked)
1. **Orientation**: no step map; hidden tab-sequencing logic; mixed container widths (`max-w-4xl` shell constraining `max-w-6xl` steps).
2. **State loss on refresh** of a long workflow.
3. **Trust**: unlabeled fallback metrics; Sharpe=0 in one step vs. real Sharpe later; `Math.random()` message selection in render; USD formatting on the SEK-denominated Ticker Info page.
4. **Density/hierarchy**: everything is `text-xs`; competing card styles; decorative gradients reduce scannability of numbers.
5. **Mobile**: 7-column tab bar, absolute header nav, wide comparison tables without an overflow strategy, chart interactions unusable on touch.
6. **Accessibility**: div-buttons, color-only gain/loss signaling in several tables, no chart text alternatives, unverified contrast of light-gray `text-xs` on tinted backgrounds.
7. **Console noise**: dozens of `console.log` calls fire on every render of the wizard shell and steps.

---

## A3. Feature and Functionality Inventory

Classification: **C** = Core, **S** = Supporting, **A** = Advanced, **AD** = Administrative, **E** = Experimental/optional. *All features must be preserved unless marked otherwise.*

| # | Feature | Class | Location | Interaction | Dependencies | UX/UI issues | Modify? |
|---|---------|-------|----------|-------------|--------------|--------------|---------|
| 1 | Wizard shell: 6-step sequence, progress, step state | C | `PortfolioWizard.tsx` | Next/Prev callbacks | all steps | No step map; state lost on refresh; console spam | Visual + add persistence (behavior preserved) |
| 2 | Welcome step: feature grid, "What you'll learn", CTA | S | `WelcomeStep.tsx` | Start button | — | Gradient hero circle; generic look | Visual only |
| 3 | Risk screening (age / experience / knowledge) | C | `RiskProfiler.tsx` (step='screening') | 3 radio groups | determines question mix | Fine structurally; styling only | Visual only |
| 4 | Adaptive questionnaire (12 Q mix MPT/Prospect) | C | `RiskProfiler.tsx` (step='questions') | Radio per question, back/next | scoring → profile | Shuffled options OK; progress bar OK | Visual only |
| 5 | Gamified under-19 storyline (5 chapters, auto-advance feedback) | S | `RiskProfiler.tsx` | Click option cards | same scoring | Emoji-heavy; div-buttons not keyboard accessible | Visual + a11y (keep emoji tone — it's intentional for minors) |
| 6 | Risk result card (category, scores, characteristics, retake) | C | `RiskProfiler.tsx` (step='result') | Retake / Continue | hex color map | Hardcoded hex colors outside token system | Visual only |
| 7 | Capital input (SEK, min 1 000, sv-SE formatting, guidelines) | C | `CapitalInput.tsx` | Number input | validation | Odd inline styles (`fontWeight: 'normal'` ×4); "kr" prefix + "SEK" suffix duplication | Visual only |
| 8 | Mini-lesson: two-asset diversification lab (pair cards, refresh pairs, weight slider, presets, metrics, chart) | S | `StockSelection.tsx` mini-lesson tab + `TwoAssetChart.tsx` | Pair select, slider, preset buttons | `/two-asset-analysis`, `/mini-lesson/assets`, localStorage cache | Dense tooltip-on-card pattern; loading spinner idiom; fine otherwise | Visual only |
| 9 | Portfolio recommendations (3 cards per risk profile, live from backend w/ static fallback) | C | `StockSelection.tsx` recommendations tab | Card click to select | `/recommendations/{profile}`, ticker warming | Fallback data indistinguishable from live; duplicated card markup | Visual + provenance label |
| 10 | Portfolio customization: search/add (max 10), remove w/ restore logic, weight editor, auto-normalize, validation, allocation coaching messages | C | `StockSelection.tsx` | Search, add/remove, numeric weights, switch | `/search-tickers`, `/calculate-metrics` (debounced, aborted) | `Math.random()` messages re-roll each render; warning blocks are 5 hand-built variants | Visual + fix random-in-render (pick once per threshold change) |
| 11 | Real-time portfolio metrics (return/risk/diversification; Sharpe intentionally 0 here) | C | `StockSelection.tsx` | automatic | `/calculate-metrics` | Gradient stat cards; "Sharpe 0" inconsistency with later steps (explain, don't change math) | Visual only |
| 12 | Pure strategy generation (diversification/risk/return; 2-generation limit per strategy with limit messaging) | A | `StockSelection.tsx` hidden `dynamic-generation` tab | Strategy cards, generate button | `/recommendations/strategy-pure` | Hidden tab reachable only pre-selection; inline SVG spinner; duplicated portfolio cards | Visual + make entry point consistent (keep gating logic) |
| 13 | 3-part visualization: risk-return scatter w/ cluster hulls, sector allocation pie, benchmark comparison | A | `Portfolio3PartVisualization.tsx` via Visual Charts tab | Hover sector cross-highlight, zoom/brush, refresh | viz endpoints, error boundary | Separate inline theme; console.log in render path | Visual (theme unification) only |
| 14 | Optimization overview tab (holdings list + current metrics) | S | `PortfolioOptimization.tsx` | read-only | `/calculate-metrics` | Gradient stat trio duplicated | Visual only |
| 15 | Stock Universe scatter (~700 eligible tickers, box zoom, zoom buttons, jitter, portfolio highlighting) | A | `PortfolioOptimization.tsx` optimization tab | Drag-zoom, buttons, hover | `/optimization/eligible-tickers`, `/optimization/ticker-metrics` | Chart theme inline; zoom plumbing duplicated per chart | Visual only (no logic changes) |
| 16 | Triple optimization run (max_sharpe, frontier, CML, random portfolios, 60s timeout, rich error guidance) | C | `runOptimization()` | "Optimize" button → auto-switch to Analysis | `/optimization/triple` | Multiline error strings in generic alert; dead `/health` pre-check (proxy only forwards `/api`) | Visual + fix health-check path (tiny, behavior-preserving) |
| 17 | Efficient frontier chart (frontier, inefficient branch, CML + Rf dot, random cloud, 3 portfolio markers, series toggles, box zoom, rich tooltips w/ Δ vs current) | C | `PortfolioOptimization.tsx` analysis tab | Toggles, zoom, hover | optimization results | Inline theme; legend hand-built | Visual only |
| 18 | Portfolio comparison table (Current/Weights-Opt/Market-Opt: return, risk, Sharpe, tickers, top-3 weights, strengths, Recommended flags) + **portfolio selection buttons** | C | analysis tab | Select Current/Weights/Market | gates Recommendations tab + Continue payload | Wide table overflow on mobile; selection buttons buried in table footer | Visual + overflow strategy (keep all columns/data) |
| 19 | Recommendations tab: performance summary, Monte Carlo distribution + probability stats, composite Quality Score with factor breakdown, risk assessment, pre-optimization tips per profile | A | `PortfolioOptimization.tsx` recommendations tab | Scenario visibility toggles | MC + quality data from backend | Long; duplicated stat idioms | Visual only |
| 20 | Legacy dual-optimization fallback UI (Sharpe insight box, data-quality warnings, interpretation guide) | S | analysis tab fallback branch | read-only | `dualOptimizationResults` | Keep — it is the backward-compat path | Visual only |
| 21 | Stress test scenario selection (COVID-19 / 2008 cards) + step indicator (Select → Run → Review) | C | `StressTest.tsx` | Card select, Run button | selected portfolio from step 5 | Simulated progress %; fine otherwise | Visual only (keep simulated progress but label as indeterminate steps) |
| 22 | Stress results overview: portfolio summary w/ source badge, resilience donut (SVG), scenario analysis (metric chips w/ deep tooltips, value timeline w/ peak/trough/recovery dots + 3 projection lines, sector impact bars, correlation breakdown, detailed metrics) | C | `StressTest.tsx` overview tab | Hover tooltips, threshold toggles | `/stress-test` | COVID and 2008 blocks are ~500-line near-duplicates; chip rows wrap awkwardly | Visual + extract shared ScenarioResult component (same rendering, one source) |
| 23 | Interactive crisis timeline (event markers by type w/ legend toggles, event detail on click, key-events list) | A | timeline tab | Legend toggles, event click | `crisisEvents` data | Dense; fine conceptually | Visual only |
| 24 | Scenario comparison view (side-by-side COVID vs 2008) | A | comparison tab | Toggle via "Show Comparison" | needs 2 scenario results | Gated button + tab double-gating is confusing | Visual; clarify gating copy |
| 25 | Monte Carlo tab (distribution histogram, percentiles, probability statements) | A | monte-carlo tab | read-only | MC results | Fine | Visual only |
| 26 | What-If simulator (volatility ×, return adj., horizon → MC histogram + probability analysis) | A | what-if tab | Param inputs + run | `/stress-test/what-if` (backend) | Raw number inputs; fine | Visual only |
| 27 | Hypothetical scenarios (tech crash / inflation / geopolitical / recession presets + custom params) | A | hypothetical tab | Preset cards + inputs + run | backend endpoint | Preset cards are div-buttons | Visual + a11y |
| 28 | Export stress results to CSV | S | results action bar | Download button | Blob download | Fine | Keep as-is |
| 29 | Ticker Info page (search w/ debounced suggestions, alias map, company overview, price info, risk metrics, cached/live badge, data summary) | S | `TickerInfo.tsx` (+ page + header link) | Search, suggestion list | `/ticker-info/{t}`, `/search-tickers` | **USD formatting** on SEK product; raw-data "chart" card has no chart; suggestion list styling ad hoc | Visual + currency display fix (display only; underlying USD data labeled as USD is also acceptable — see A10) |
| 30 | 404 page | S | `NotFound.tsx` | Link home | — | Off-brand gray | Visual only |
| 31 | Ticker cache warming (fire-and-forget on selection/portfolio changes) | AD | StockSelection, StressTest | automatic | `/warm-tickers` | Invisible (correct) | Keep |
| 32 | **Unreferenced components**: `RecommendationsTabReview.tsx`, `EfficientFrontierChart.tsx`, `RiskReturnChart.tsx`, `SectorDistributionChart.tsx` (verified: zero imports anywhere; only self-references) | E | `components/wizard/` | none | none | Dead weight; README still documents EfficientFrontierChart | **Propose: leave in place, untouched, this cycle** (no deletion risk); flag for later cleanup |
| 33 | TanStack Query (provider configured, zero `useQuery` usage) | E | `App.tsx` | — | — | Unused dependency in practice | Leave as-is (harmless; out of scope) |

**Non-negotiable baseline:** features 1–31 must remain accessible and behaviorally identical after the redesign, except the four explicitly-flagged micro-fixes in A10 (random-in-render, `/health` path, currency labeling, a11y element semantics), each of which preserves intended behavior.

---

## A4. Proposed Design Direction

### Visual identity: "Quiet precision"
A restrained, light-first interface where **numbers are the interface**. Neutral warm-gray surfaces, a single deep-blue accent for primary actions and "current selection", semantic green/red reserved exclusively for financial direction (gain/loss, improvement/deterioration), amber for caution states. No gradients on surfaces, no decorative circles, no glow shadows.

### Design principles
1. **Tokens or nothing** — every color, radius, shadow, and spacing value comes from `index.css` tokens; raw Tailwind palette classes are banned in app components (charts consume the same tokens via a single shared `chartTheme.ts`).
2. **One card, three densities** — a single Card treatment (1px border, subtle shadow, 8px radius) with `default` / `compact` / `stat` densities replaces the current gradient-card zoo.
3. **Direction needs two channels** — financial deltas always pair color with a sign/arrow/icon, never color alone.
4. **Label the data's origin** — live, cached, estimated, and fallback values are visibly distinguished (small provenance badge, consistent wording).
5. **Density is a feature** — comparison tables and metric chips keep their information; we improve alignment, numeric font features, and grouping instead of deleting data.
6. **Progressive disclosure, visible map** — the wizard always shows all six steps; in-step sub-views always show where "Continue" will take you next.

### Industry suitability & reference products
Hierarchy and restraint from **Linear/Stripe** (neutral surfaces, one accent, crisp tables); financial-data presentation from **Mercury/Ramp** (tabular numerals, right-aligned money, muted labels above strong values); wizard/stepper patterns from onboarding flows in **Wise**. These are quality references, not targets to copy; the product keeps its educational, guided character (including the deliberately playful under-19 storyline).

### Design rationale
The engine already produces institutional-grade output (CML, Sortino-based quality scores, trajectory projections). The UI should stop signaling "generated prototype" and start signaling the same rigor the math has. Every proposed change is subtractive (remove gradient noise, unify idioms) or structural (make navigation visible), not additive decoration.

---

## A5. Proposed Information Architecture

### Navigation changes
- **App header (new shared `AppShell`)**: left — product wordmark "Portfolio Navigator" (text, no emoji); right — "Ticker Info" as a quiet secondary nav link (not a primary blue button). Static flex layout, no absolute positioning; collapses gracefully at narrow widths.
- **Wizard stepper (replaces bare progress bar)**: horizontal 6-step stepper with number/check, label, and connector line; current step accented; completed steps show a check and are **clickable to navigate back** (forward navigation stays gated exactly as today — clicking ahead is disabled). On mobile it collapses to "Step 3 of 6 · Stock Selection" + progress bar.
- **In-step sub-navigation**: keep Tabs, but standardize the pattern: tab list is always visible (no hidden tabs — the strategy-generation view becomes a visible fourth tab labeled "Advanced", disabled-with-tooltip after a portfolio is selected, mirroring today's reachability rules exactly), and the step's primary Continue button always states its destination ("Continue to Visual Charts", "Continue to Optimization").
- **State persistence**: wizard data + current step mirrored to `sessionStorage` (survives refresh, clears on tab close). No routing/URL changes this cycle (bigger blast radius than its value in 5 days).

### Page organization & content hierarchy
Every step adopts one **StepShell** layout: step header row (title, one-line purpose, context chips for Risk Profile + Capital), content area at a single width (`max-w-6xl` for data-heavy steps 4–6, `max-w-2xl` for forms 2–3), and a sticky-bottom navigation bar (Previous left, Continue right with destination label) so navigation never scrolls out of reach on long screens.

### User journey improvements
- Context chips (risk profile, capital, holdings count) persist across steps 4–6 so users never lose track of their inputs.
- The Optimization step's three-portfolio choice is elevated from table-footer buttons to a clear "Choose your portfolio" selection row (same three options, same gating, same payload).
- Stress test keeps its Select → Run → Review indicator, restyled to match the global stepper language.

---

## A6. Page-by-Page Redesign Specification

### 0. App shell (`App.tsx`, `PortfolioWizard.tsx` outer markup)
- **Current**: gradient page background; centered title + absolute nav; thin progress header; content `max-w-4xl` (narrower than its own children).
- **Problems**: overlap at narrow widths; inconsistent widths; no step visibility; console.log in every render.
- **Proposed**: flat `bg-background`; new `AppShell` header; new `WizardStepper`; content width per step type; remove shell console.logs; mirror state to `sessionStorage`.
- **Unchanged**: step order, gating, `WizardData` shape, all step props/callbacks.

### 1. Welcome (`WelcomeStep.tsx`)
- **Current**: gradient icon circle, 6 feature tiles, accent "What you'll learn" box, gradient CTA.
- **Proposed**: restyle with tokens — plain icon in a muted square, feature tiles as compact cards with consistent icon treatment, CTA as standard primary button; keep all copy, all six tiles, the learning list, and the duration note.

### 2. Risk Profile (`RiskProfiler.tsx`)
- **Current**: three sub-screens; emoji storyline; hex-coded result colors.
- **Proposed**: token-styled radio rows (larger touch targets, visible focus ring); storyline option cards become real `<button>`s (keyboard + screen-reader accessible) keeping emoji/tone; result screen keeps raw/normalized scores and characteristics but maps the five risk categories to **new semantic tokens** (`--risk-1`…`--risk-5`) used consistently here and anywhere else profiles are colored. Retake + Continue unchanged.
- **Must not change**: question pools, shuffling, scoring thresholds, under-19 branching, 3-second feedback auto-advance.

### 3. Capital Input (`CapitalInput.tsx`)
- **Current**: works; styling quirks (four inline `fontWeight` styles, kr-prefix + SEK-suffix duplication).
- **Proposed**: single currency input pattern — "SEK" as a right-side input adornment, formatted preview line using the shared `formatSEK()` util, validation message via shared `InlineAlert`; guidelines box as a compact muted card. Min-1,000 validation and sv-SE formatting unchanged.

### 4. Stock Selection (`StockSelection.tsx`)
- **Current**: 4 tabs (one hidden), gradient info banners, three different portfolio-card markups, 5 hand-built allocation warning variants with `Math.random()` copy, gradient metric cards.
- **Proposed layout**:
  - Tab list shows all four tabs (Mini-Lesson · Recommendations · Advanced · Visual Charts), preserving today's reachability: "Advanced" disabled (with tooltip) once a portfolio is selected, exactly like the current `!hasSelectedPortfolio` guard.
  - **New `PortfolioCard` component** renders recommendation cards, strategy cards, and (restyled) selected states from one implementation — identical data, selection behavior, and "Top Pick"/rank badges.
  - **New `StatCard` component** replaces all gradient metric tiles (used here and in steps 5–6): label, large tabular-numeral value, sub-caption, optional icon, semantic tone — flat background, no decorative circles.
  - **New `AllocationStatus` component** renders the allocation coaching states from one config (over / none / insufficient / strategic-cash / near-full / perfect). Encouraging copy is chosen **once per threshold crossing** (stored in state), fixing the re-render randomness while keeping the varied, friendly tone.
  - Weight editor rows aligned on a grid (symbol/name left, right-aligned numeric input, remove button); validation checklist restyled.
  - Mini-lesson: pair cards normalized to `PortfolioCard` compact variant; metrics via `StatCard`; educational notes into one muted footnote block.
- **Must not change**: add/remove/restore allocation logic (snapshot history, replacement weights, normalize), 10-stock max, 3-stock min, 85% floor, debounce timings, abort logic, warming, localStorage mini-lesson cache, generation limits (2/strategy), tab→tab Continue sequencing (but the button now *names* its destination).

### 5. Optimization (`PortfolioOptimization.tsx`)
- **Current**: 4 gated tabs; inline chart theme; selection buttons inside table footer; multiline error dumps; dead `/health` pre-check.
- **Proposed**:
  - Charts consume a new shared `src/lib/chartTheme.ts` (single source for canvas, grid, axis, text, series colors — replacing both inline `visualizationTheme` copies with identical current values as the starting point, then token-aligned).
  - Tab gating preserved exactly; disabled tabs get a tooltip explaining what unlocks them.
  - "Optimize" primary action gets a proper running state (spinner + "Optimizing… up to 60 s"); error output rendered in a structured `ErrorPanel` (summary line + collapsible detail + suggestion list) instead of a wall of text — same messages, better form.
  - Comparison table: keep **all** rows/columns; wrap in `overflow-x-auto` with sticky first column on narrow screens; move the three selection buttons out of the table into a visually distinct "Choose your portfolio" row directly below it (same three options/handlers).
  - Monte Carlo / Quality Score sections restyled with `StatCard` + consistent section headers; factor breakdown kept in full.
  - Micro-fix: health pre-check URL `/health` → `/api/portfolio/health` (the existing endpoint; current call can never succeed through the Vite proxy — behavior today is "warn and continue", which is preserved, it just stops always-failing).
- **Must not change**: request payloads, timeout, zoom/jitter/domain logic, series toggles, recommendation flags, selection gating of Continue, `SelectedPortfolioData` construction.

### 6. Stress Test (`StressTest.tsx`)
- **Current**: scenario cards, fake progress, 7-col tab bar, duplicated ~500-line scenario blocks, resilience donut, rich tooltips.
- **Proposed**:
  - Scenario cards via `PortfolioCard` selectable variant (keyboard accessible).
  - Progress: keep the staged messages but present as an indeterminate progress with step text (honest about being an estimate).
  - Tab bar: 6 items with icon+label that collapse to icon-only with tooltip under `md`; horizontal scroll fallback.
  - **Extract `ScenarioResultPanel`** rendering one scenario's full results (metric chips, timeline chart with peak/trough/recovery/projections, sector bars, correlation breakdown, detailed metrics) and render it for `covid19` and `2008_crisis` from the same code. This is a refactor of duplicated markup, not a redesign of its content — chart props and tooltip texts carried over verbatim.
  - Metric chips restyled as a consistent `MetricChip` (label, info tooltip, value with sign) in an aligned grid.
  - Resilience donut kept (it works) with token colors; export + comparison actions in a tidy toolbar.
- **Must not change**: scenario selection rules, API payloads, CSV export content, what-if/hypothetical parameters and endpoints, timeline event data, threshold toggles.

### 7. Ticker Info (`TickerInfo.tsx` + page)
- **Current**: ad-hoc suggestion dropdown, USD currency formatting, "chart data" card with no chart, inconsistent card headers.
- **Proposed**: wrap in `AppShell` (back link to wizard); suggestion list via the existing `Command`/popover pattern styled with tokens; metrics via `StatCard`; **currency displayed with explicit "USD" labeling** (prices are US-market data — labeling is the honest fix; converting is out of scope); the "Recent Price Data" card gains a small sparkline (Recharts `AreaChart` of the already-fetched `prices` array — data is already in hand, zero new API calls) while keeping the textual summary.
- **Must not change**: search/alias/resolution logic, debounce, cache, keyboard highlighting state.

### 8. 404 (`NotFound.tsx`)
- Token-styled empty state with the shared shell. Keep the console.error telemetry.

---

## A7. Component and Design System Changes

### Color palette (replaces the current token values; all HSL, defined once in `index.css`)
| Token | Light value (proposed) | Use |
|---|---|---|
| `--background` | `220 20% 98%` | app canvas |
| `--surface` / `--card` | `0 0% 100%` | cards, panels |
| `--border` | `220 14% 90%` | hairlines |
| `--foreground` | `222 32% 12%` | primary text |
| `--muted-foreground` | `220 10% 42%` | labels, captions (AA on white) |
| `--primary` | `221 70% 46%` | actions, active step, links |
| `--accent` → **removed as green**; green is reserved for finance | — | — |
| `--gain` | `152 60% 32%` | positive returns/deltas |
| `--loss` | `0 68% 46%` | negative returns/deltas, destructive |
| `--warning` | `38 90% 44%` | caution states |
| `--info` | `210 80% 46%` | informational |
| `--risk-1`…`--risk-5` | blue→slate→teal→amber→red ramp | risk categories (replaces hex map) |
| `--chart-*` series tokens | current `visualizationTheme` + `vividPalette` values, tokenized | all Recharts surfaces |

Dark-mode token block retained and updated for parity, but **dark mode is not activated this cycle** (no toggle exists today; activating it is listed as deferred).

### Typography
- **Inter** (self-hosted or Google Fonts) with `font-feature-settings: "tnum" 1` utility class `.tabular` for every numeric cell/stat.
- Scale: page title 24/semibold · section 18/semibold · card title 15/semibold · body 14 · label 12.5/medium/muted (uppercase labels dropped) · stat value 24–30/semibold tabular. Eliminates the current ad-hoc `text-xs` hierarchy by policy: `text-xs` only for captions/badges.

### Spacing & shape
4-px base scale; card padding 20px (compact 12px); section gap 24px; page gutter 16px mobile / 24px desktop. Radius: `--radius: 8px` globally (charts' 18px canvas radius becomes 12px via chartTheme). Shadows: one `shadow-sm`-equivalent token; `shadow-elegant`/glow removed.

### New shared components (in `src/components/app/`)
| Component | Replaces | Rules |
|---|---|---|
| `AppShell` | ad-hoc headers | all routed pages |
| `WizardStepper` | progress header | wizard only; back-nav clickable, forward gated |
| `StepShell` | per-step Card headers | title, purpose, context chips, sticky nav bar slot |
| `StatCard` | ~9 gradient metric tiles | label/value/caption/tone; tabular numerals |
| `MetricChip` | stress-test chip rows | label + info tooltip + signed value |
| `PortfolioCard` | 3 duplicated card markups | variants: recommendation / strategy / scenario; selectable, keyboard accessible |
| `AllocationStatus` | 5 inline warning blocks | config-driven; copy chosen per threshold change |
| `ErrorPanel` | multiline Alert dumps | summary + collapsible detail + suggestions |
| `LoadingState` | 4 spinner idioms | spinner/skeleton + message; indeterminate-honest |
| `SectionHeader` | ad-hoc h3/h4/h5 | consistent title + description row |
| `ProvenanceBadge` | (new) | "Live" / "Cached" / "Estimated" / "Fallback data" |
| `lib/format.ts` | scattered formatters | `formatSEK`, `formatUSD`, `formatPct` (signed option), `formatRatio` |
| `lib/chartTheme.ts` | 2 inline theme objects | single chart token source |

### Component usage rules
Buttons: primary = one per view (the step's main action); everything else outline/ghost. Tables: numeric columns right-aligned + tabular; first column sticky under overflow. Tooltips: `Info` icon pattern only (as stress test already does — promoted to standard). Badges: outline for metadata, filled only for status.

---

## A8. Industry-Specific Improvements

- **Currency**: all SEK amounts through `formatSEK()` (sv-SE grouping, "SEK" suffix, no decimals above 1,000); US-market prices explicitly labeled USD. No more mixed `kr`/`SEK`/`$` on one screen.
- **Percentages**: `formatPct(value, { signed })` — one decimal by default, two where precision matters (Sharpe stays as a 2–3-decimal ratio); deltas always signed (`+2.1%` / `−1.4%`).
- **Negative values**: sign + color together; parentheses avoided (retail audience); loss red never used for non-financial errors in data displays (errors use the destructive alert pattern, which is visually distinct by shape/icon).
- **Actual vs. estimated**: `ProvenanceBadge` on metrics computed from fallback paths (StockSelection fallback metrics, static recommendation templates, projected recovery times already say "(proj)" — standardized), satisfying the brief's "calculated vs. estimated vs. manually entered" requirement.
- **Explainability**: the stress-test deep-tooltip pattern (definition + calculation + caveats) becomes the standard for every headline metric (Expected Return, Risk, Sharpe, Diversification, Resilience) across steps 4–6 — content largely exists; it gets applied consistently.
- **Sharpe inconsistency**: step 4 keeps Sharpe suppressed (product decision in code comments); the metrics panel there simply doesn't render a Sharpe slot, and Sharpe first appears in Optimization where it's actually computed — removing the confusing "0.00".

---

## A9. Performance and Technical Improvements (redesign-relevant only)

1. Remove render-path `console.log`s (wizard shell + hot paths in big components) — they run on every keystroke/render.
2. Fix `Math.random()` in render (allocation copy, re-rolls constantly) → state-stored selection.
3. Fix dead `/health` pre-check path (always-failing fetch on every optimization run).
4. `React.lazy` the three giant step components so the first paint (Welcome) doesn't parse ~600 KB of step code (behavior-neutral; Suspense fallback = `LoadingState`).
5. Deduplicated markup (ScenarioResultPanel, PortfolioCard, StatCard) shrinks bundle and render cost.
6. `sessionStorage` persistence prevents expensive full-journey re-runs after accidental refresh (also a backend-load win: fewer repeat optimizations).

Explicitly **not** doing: state-management rewrites, adopting TanStack Query everywhere, splitting the monoliths into many files beyond the named extractions, backend changes, dependency swaps.

---

## A10. Feature Preservation Matrix

| Existing feature | Current implementation | Proposed change | Functionality preserved? | Risk |
|---|---|---|---|---|
| Wizard flow & gating | `PortfolioWizard` useState | Restyle shell; stepper; sessionStorage mirror | Yes (identical transitions) | Low |
| Risk assessment (all 3 modes) | `RiskProfiler` | Restyle; button semantics; risk tokens | Yes (scoring untouched) | Low |
| Capital validation | `CapitalInput` | Restyle; shared formatter | Yes | Low |
| Mini-lesson lab | StockSelection tab | Restyle only | Yes | Low |
| Recommendations & selection | StockSelection tab | `PortfolioCard`; provenance badge | Yes | Low–Med (card extraction touches selection handlers — covered by regression checklist) |
| Customization/weights/validation | StockSelection | Restyle; `AllocationStatus` | Yes | Med (most intricate state logic; extraction is markup-only, handlers untouched) |
| **Random encouragement copy** | `Math.random()` in render | Pick once per threshold crossing | Behavior improved (stable copy), tone preserved | Low — **flagged change** |
| Strategy generation + limits | hidden tab | Visible "Advanced" tab, same guards | Yes (reachability rules identical) | Low — **flagged change (discoverability only)** |
| 3-part visualization | `Portfolio3PartVisualization` | chartTheme consumption only | Yes | Low |
| Triple optimization + charts | `PortfolioOptimization` | Restyle; chartTheme; ErrorPanel | Yes (payloads/zoom/toggles untouched) | Med (file size makes review effort the risk, not logic) |
| **Health pre-check** | `fetch('/health')` (always fails) | → `/api/portfolio/health` | Intended behavior restored | Low — **flagged change** |
| Portfolio comparison & selection | table + footer buttons | Overflow handling; selection row below table | Yes (same options/handlers) | Low |
| MC / Quality Score / tips | recommendations tab | Restyle | Yes | Low |
| Stress test run + results | `StressTest` | `ScenarioResultPanel` extraction + restyle | Yes (both scenarios render from shared code with identical props) | Med (largest extraction; mitigated by side-by-side diff of rendered props) |
| Timeline / Compare / MC / What-If / Hypothetical | tabs | Restyle; a11y buttons | Yes | Low |
| CSV export | Blob download | Unchanged | Yes | None |
| Ticker Info | `TickerInfo` | Restyle; **USD labeling**; sparkline | Yes (+ sparkline uses existing data) | Low — **flagged change (labeling + additive sparkline)** |
| **Sharpe "0.00" in step 4** | rendered as 0 | Slot removed in step 4 only | Metric reappears in step 5 where real | Low — **flagged change** |
| Dead components (A3 #32) | unreferenced files | **No change** this cycle | N/A | None |
| 404 | `NotFound` | Restyle | Yes | None |

Default position everywhere else: behavior preserved byte-for-byte; only markup/classNames change.

## A11. Expected Outcomes

- **Usability**: visible step map + destination-labeled Continue buttons remove the two biggest sources of disorientation; sticky nav keeps actions reachable on dense screens.
- **Consistency**: one card, one stat tile, one chip, one loading idiom, one chart theme → every screen reads as the same product.
- **Trust**: provenance badges, stable messaging, honest progress, single currency language.
- **Accessibility**: real buttons, focus rings, color+sign redundancy, contrast-checked token palette.
- **Productivity/maintainability**: ~1,500+ lines of duplicated markup collapse into 12 shared components; styling changes become token edits; the next feature inherits the system for free.
- **Resilience**: session persistence protects 15 minutes of user work.

---

# PART B — STEP-BY-STEP IMPLEMENTATION ROADMAP

## B1. Implementation Principles

1. Preserve all existing functionality (A3 inventory is the contract; A10 lists the only four intended behavior adjustments).
2. One task = one commit on `ux-modernization`; app must build and run after every task.
3. Markup/className changes only inside existing components wherever possible; logic extractions limited to the named components (`ScenarioResultPanel`, `PortfolioCard`, `StatCard`, `AllocationStatus`) and done as move-not-modify.
4. No backend changes, no dependency additions except the Inter font (and nothing else), no routing changes, no business-logic edits.
5. After every task: `npm run build`, `npm run test`, and the task's manual verification list.
6. Anything that threatens the schedule gets deferred (B3 lists the pre-approved deferral order), never rushed.

## B2. Prioritized Task Breakdown

| ID | P | Task | Files | Depends on | Est. | Risk |
|----|---|------|-------|-----------|------|------|
| T1 | P0 | Design tokens v2 + typography (Inter, tabular numerals, risk/gain/loss/chart tokens, dark block parity) | `index.css`, `tailwind.config.ts`, `index.html` | — | 2.5 h | Low |
| T2 | P0 | `lib/format.ts` + `lib/chartTheme.ts` (values = current behavior; chartTheme initialized from existing inline themes) | new files | T1 | 1.5 h | Low |
| T3 | P0 | Shared components: `StatCard`, `SectionHeader`, `LoadingState`, `ErrorPanel`, `MetricChip`, `ProvenanceBadge`, `InlineAlert` | `components/app/*` | T1 | 3 h | Low |
| T4 | P0 | `AppShell` + header; apply to wizard, Ticker Info, 404 | `PortfolioWizard.tsx`, `TickerInfoPage.tsx`, `NotFound.tsx`, new `AppShell.tsx` | T1 | 2 h | Low |
| T5 | P0 | `WizardStepper` + `StepShell` + width policy + sticky nav + remove shell console.logs | `PortfolioWizard.tsx`, new components | T4 | 3 h | Med |
| T6 | P1 | sessionStorage persistence of `wizardData` + `currentStep` | `PortfolioWizard.tsx` | T5 | 1.5 h | Med |
| T7 | P1 | Welcome + Capital + 404 restyle | `WelcomeStep.tsx`, `CapitalInput.tsx`, `NotFound.tsx` | T3, T5 | 2 h | Low |
| T8 | P1 | RiskProfiler restyle (3 sub-screens, button semantics, risk tokens) | `RiskProfiler.tsx` | T3, T5 | 3 h | Med |
| T9 | P1 | `PortfolioCard` + `AllocationStatus`; StockSelection restyle pass 1 (tabs incl. visible Advanced, recommendations, customization, metrics, Sharpe-slot removal) | `StockSelection.tsx`, new components | T3, T5 | 5 h | Med-High |
| T10 | P1 | StockSelection pass 2: mini-lesson + strategy tab + random-copy fix | `StockSelection.tsx` | T9 | 3 h | Med |
| T11 | P1 | PortfolioOptimization: chartTheme adoption + Overview/Optimization tabs restyle + health-path fix + ErrorPanel | `PortfolioOptimization.tsx` | T2, T3, T5 | 4 h | Med |
| T12 | P1 | PortfolioOptimization: Analysis tab (comparison-table overflow + selection row) + Recommendations tab restyle | `PortfolioOptimization.tsx` | T11 | 4 h | Med |
| T13 | P1 | StressTest: `ScenarioResultPanel` extraction (move-not-modify) + overview restyle | `StressTest.tsx`, new `ScenarioResultPanel.tsx` | T3, T5 | 5 h | High (largest extraction) |
| T14 | P2 | StressTest remaining tabs (timeline, compare, MC, what-if, hypothetical) restyle + responsive tab bar | `StressTest.tsx` | T13 | 3 h | Med |
| T15 | P2 | Ticker Info restyle + USD labeling + sparkline | `TickerInfo.tsx` | T3, T4 | 2.5 h | Low |
| T16 | P2 | Portfolio3PartVisualization chartTheme adoption; remove render-path console noise in big components | `Portfolio3PartVisualization.tsx`, others | T2 | 2 h | Low |
| T17 | P2 | Responsive sweep (stepper collapse, tables, tab bars, 360–768 px pass) | shell + steps | T5–T14 | 3 h | Med |
| T18 | P2 | `React.lazy` for steps 4–6 + Suspense fallback | `PortfolioWizard.tsx` | T5 | 1 h | Low |
| T19 | P3 | A11y polish: focus-visible audit, aria-labels on icon buttons, contrast verification | all | T7–T15 | 2 h | Low |
| T20 | P0 | Final QA: full regression checklist (B5), fix defects, implementation report | — | all | 4 h | — |

Each task's acceptance criteria: build passes, `npm run test` passes, the task's screens render per spec at 1440/768/390 px, and the relevant B5 checklist rows pass.

## B3. Five-Day Schedule

| Day | Tasks | Gate at end of day |
|-----|-------|--------------------|
| **1 — Foundation** | T1, T2, T3, T4 | App runs with new tokens/shell; zero functional diffs; baseline screenshots taken before T1 for comparison |
| **2 — Shell & simple steps** | T5, T6, T7, T8 | Full wizard navigable with stepper; refresh preserves state; steps 1–3 fully restyled |
| **3 — Stock Selection & Optimization I** | T9, T10, T11 | Step 4 complete; optimization run works end-to-end with new styling |
| **4 — Optimization II & Stress Test** | T12, T13, T14 | Full journey Welcome→Stress results works; both scenarios verified against pre-refactor screenshots |
| **5 — Periphery, responsive, QA** | T15, T16, T17, T18, T19, T20 | B5 checklist green; implementation report written |

**Pre-approved deferral order if time runs short:** T19 → T18 → T16 → T15-sparkline → T14 → T17-tablet-only. T1–T13 are the non-negotiable core. Deferred items get listed in the final report.

## B4. Implementation Prompts

Self-contained prompts, to be executed in order after approval. Common constraints for **every** prompt: work on branch `ux-modernization`; do not modify backend code, API calls (except T11's health path), business logic, state logic, or dependencies; after the change run `npm run build` and `npm run test` in `frontend/` and manually verify the listed flows; commit with the task ID in the message.

---

**PROMPT T1 — Design tokens & typography**
> In `frontend/src/index.css`, replace the `:root` token values with the A7 palette (keep every existing token *name* so Tailwind mappings don't break; update values only), and add: `--gain`, `--loss`, `--warning`, `--info`, `--risk-1`…`--risk-5`, and chart tokens (`--chart-canvas`, `--chart-grid`, `--chart-axis`, `--chart-text`, `--chart-s1`…`--chart-s10` seeded from `vividPalette` in `Portfolio3PartVisualization.tsx`). Update the `.dark` block to parity values (not activated anywhere). Remove `--gradient-*` and `--shadow-elegant` tokens **only after** grepping for usages and replacing each with `bg-primary`/`shadow-card` equivalents (usages exist in WelcomeStep, CapitalInput, StockSelection, PortfolioOptimization, RiskProfiler, StressTest — replace the classes in the same commit). In `tailwind.config.ts` add color mappings for the new tokens and a `fontFamily.sans` of Inter. In `index.html` add the Google Fonts link for Inter (400/500/600/700), set `<title>Portfolio Navigator</title>`, and remove the Lovable meta description/author/OG/Twitter tags. Add a `.tabular` utility (`font-feature-settings:"tnum" 1`) in `index.css`. Acceptance: app builds; every page renders with Inter; no raw `gradient-primary` class remains; no visual regression beyond intended color/font shifts.

**PROMPT T2 — Formatters & chart theme**
> Create `frontend/src/lib/format.ts` exporting `formatSEK(n)` (sv-SE grouping, " SEK" suffix, 0 decimals ≥1000 else 2), `formatUSD(n)`, `formatPct(n, {signed=false, decimals=1})` (input is a fraction: 0.12 → "12.0%"), `formatRatio(n, decimals=2)`. Create `frontend/src/lib/chartTheme.ts` exporting a `chartTheme` object with the exact shape of `visualizationTheme` in `PortfolioOptimization.tsx` (lines ~46–71) plus the `vividPalette` array, with values read from the new CSS tokens via hex equivalents (hardcode the hex matching the tokens; document each). Do not wire them into components yet. Acceptance: unit-test the formatters with a small vitest file (`format.test.ts`: SEK grouping, signed percent, ratio).

**PROMPT T3 — Shared app components**
> Create `frontend/src/components/app/` with: `StatCard` (props: label, value, caption?, icon?, tone?: 'default'|'gain'|'loss'|'warning'|'info', size?: 'md'|'lg'; flat card, tabular value), `SectionHeader` (title, description?, actions?), `LoadingState` (message?, variant 'spinner'|'inline'), `ErrorPanel` (message, details?: string[], suggestions?: string[]; collapsible details), `MetricChip` (label, value, tooltip?: ReactNode, tone?), `ProvenanceBadge` (kind: 'live'|'cached'|'estimated'|'fallback'), `InlineAlert` (tone, children). Use only ui/ primitives + tokens; no raw palette classes. Export from `components/app/index.ts`. Acceptance: components compile; a temporary storybook-style test page is NOT needed — they'll be adopted in later tasks; add basic render tests for StatCard and ErrorPanel.

**PROMPT T4 — AppShell**
> Create `components/app/AppShell.tsx`: sticky top header (h-14, surface bg, bottom hairline) with left wordmark "Portfolio Navigator" (link to "/") and right nav slot; children rendered in a `min-h-screen bg-background` main. Replace the header markup in `PortfolioWizard.tsx` (remove the absolute-positioned nav; "Ticker Info" becomes a ghost-button link with Info icon in the nav slot), wrap `TickerInfoPage` and `NotFound` in `AppShell` (Ticker Info gets a "← Back to wizard" link). Remove `bg-gradient-to-br from-blue-50 to-indigo-100` from the wizard root. Acceptance: all three routes share the header; no overlap at 360 px; wizard functions unchanged.

**PROMPT T5 — WizardStepper & StepShell**
> Create `WizardStepper` (props: steps [{id,title}], currentIndex, onStepClick(i) — clickable only for i < currentIndex; completed=check, current=accent ring, future=muted; connector lines; <md collapses to "Step N of 6 · Title" + Progress). Create `StepShell` (props: title, description?, chips?: ReactNode, width: 'narrow'|'wide', children, footer: ReactNode) rendering the step header, content container (`max-w-2xl` vs `max-w-6xl`), and a bottom nav bar (`sticky bottom-0`, surface bg, top hairline) hosting the footer. In `PortfolioWizard.tsx`: replace the progress header with `WizardStepper` (back-navigation calls `setCurrentStep(i)` only when `i < currentStep`); delete every `console.log` in this file; keep `renderStep` switch and all props identical. Do NOT force steps into StepShell yet (adopted per-step in T7–T13) — but pass through unchanged. Acceptance: all six steps reachable exactly as before; clicking a completed step goes back; forward clicks do nothing; no console output from the shell.

**PROMPT T6 — Session persistence**
> In `PortfolioWizard.tsx`, mirror `{currentStep, wizardData}` to `sessionStorage` key `pnw:wizard:v1` on change (JSON), and lazily initialize both from it (with try/catch and schema guard: ignore if parse fails or shape mismatch). Add a "Start over" ghost button in the stepper area that clears the key and resets state (with a confirm dialog via AlertDialog). Acceptance: refresh mid-journey restores step + data; corrupted storage falls back cleanly; Start over returns to Welcome with empty data.

**PROMPT T7 — Welcome, Capital, 404 restyle**
> Restyle `WelcomeStep.tsx` (StepShell narrow? No — keep `wide` grid of 6 feature tiles as compact cards; CTA = default primary Button; learning list as a muted card with check icons; remove gradient circle), `CapitalInput.tsx` (StepShell narrow; currency input with right "SEK" adornment; remove all inline `style` attributes; preview via `formatSEK`; guidelines as muted card; InlineAlert for errors), `NotFound.tsx` (token colors, Button link). Keep all copy and validation. Acceptance: min-1000 validation, continue/previous, and formatting behave identically.

**PROMPT T8 — RiskProfiler restyle**
> Restyle all three sub-screens with StepShell (narrow). Screening/questions: radio options as bordered rows with visible `focus-visible` rings (RadioGroup semantics unchanged). Storyline: option divs → `<button type="button">` full-width cards (keep emoji, consequence text, 3 s feedback auto-advance). Result: replace the hex `color_code` map usage with `--risk-1`…`--risk-5` classes keyed by category (keep the `color_code` field in state untouched for compatibility); scores + characteristics + Retake/Continue unchanged. Acceptance: complete both adult and under-19 flows; same categories produced for same answers; keyboard-only completion possible.

**PROMPT T9 — StockSelection pass 1**
> Create `components/app/PortfolioCard.tsx` (variants: 'recommendation'|'strategy'; props: title, description, badge?, metrics {expectedReturn, risk, diversificationScore}, allocations, selected, onSelect; renders exactly the data today's cards render, selectable via button semantics). Create `components/app/AllocationStatus.tsx` implementing the six allocation states from `StockSelection.tsx` (~lines 2279–2389) config-driven; encouraging copy variants kept but selected via `useState` re-rolled only when the state *category* changes. In `StockSelection.tsx`: adopt StepShell (wide) + context chips (risk profile, capital); make `dynamic-generation` a visible 4th tab "Advanced" disabled when `hasSelectedPortfolio` (tooltip: "Available before selecting a portfolio"), keeping the existing guard logic; replace recommendation card markup with `PortfolioCard`; replace gradient metric tiles with `StatCard` (omit the Sharpe tile in this step entirely); replace allocation warnings with `AllocationStatus`; Continue button labels its destination per active tab. Do not touch: handlers, state, debounces, warming, validation logic. Acceptance: select/customize/add/remove/normalize/continue flows identical; generation-limit messaging intact; metrics update as before.

**PROMPT T10 — StockSelection pass 2**
> Mini-lesson tab: pair cards via `PortfolioCard` compact styling (keep tooltip content), slider/preset section in a standard Card with SectionHeader, metrics via StatCard, educational notes in one muted footnote card. Strategy tab: strategy selector cards → accessible selectable buttons; replace inline SVG spinner with LoadingState; strategy portfolio cards via PortfolioCard variant 'strategy'. Acceptance: pair switching, weight slider recalculation, generation limits (2/strategy incl. warnings), and selection all behave identically.

**PROMPT T11 — PortfolioOptimization pass 1**
> Import `chartTheme` from `lib/chartTheme` and delete the local `visualizationTheme` object, renaming references (values identical — pure substitution). Adopt StepShell (wide) + chips. Overview tab: holdings rows + StatCard trio. Optimization tab: SectionHeader; Optimize button with running state ("Optimizing… this can take up to 60 s"); replace error Alert with ErrorPanel (split the existing multiline messages: first line = message, rest = details/suggestions). Change the health pre-check URL from `'/health'` to `'/api/portfolio/health'` (keep warn-and-continue semantics). Acceptance: optimization runs end-to-end; Stock Universe chart renders with identical colors/zoom behavior; errors display structured.

**PROMPT T12 — PortfolioOptimization pass 2**
> Analysis tab: wrap the comparison table in `overflow-x-auto` with `min-w-[640px]` and sticky first column (`sticky left-0 bg-card`); extract the three selection buttons from the table's last row into a "Choose your portfolio" Card directly below (same handlers/variants/colors semantics via tokens); legend chips via consistent styling. Recommendations tab: StatCard/SectionHeader/MetricChip adoption; Quality Score + Monte Carlo content unchanged. Keep all tab-gating conditions byte-identical. Acceptance: selecting each of the three portfolios still enables Recommendations + Continue with the correct payload (verify via the console log already present in `PortfolioWizard.onPortfolioSelection` — then remove that log); frontier toggles work.

**PROMPT T13 — StressTest ScenarioResultPanel**
> Create `components/wizard/ScenarioResultPanel.tsx` accepting `{scenarioKey: 'covid19'|'2008_crisis', scenario: any, title, icon, accent}` and MOVE the existing scenario-analysis JSX (metric chips row, portfolio-value ComposedChart with normalization/projections/peak-trough-recovery dots, sector impact BarChart, correlation breakdown, detailed metrics) into it, parameterizing only the scenario object and labels — the 2008 block has small extras (correlation breakdown section): include them conditionally on data presence, not on scenarioKey, so both scenarios gain consistent capability. Replace both inline blocks in `StressTest.tsx` with the panel. Restyle overview tab: portfolio summary via StatCard trio, resilience donut with token colors, MetricChip for the chips row. Keep all tooltip texts verbatim. Acceptance: run both scenarios; compare rendered metrics/charts against pre-change screenshots — identical data, no missing sections; export CSV unchanged.

**PROMPT T14 — StressTest remaining tabs**
> Restyle Timeline (legend toggles as outline toggle buttons, event cards), Compare, Monte Carlo, What-If (labeled inputs with units, Run button w/ LoadingState), Hypothetical (preset cards as accessible selectable buttons) tabs using app components. Tab bar: 6 triggers with icon+label; below `md`, labels hide (icon + tooltip) and the list scrolls horizontally. Keep every parameter, endpoint, and result rendering. Acceptance: each tab functions as before at desktop and 390 px.

**PROMPT T15 — Ticker Info**
> Restyle with AppShell + SectionHeader + StatCard; suggestion dropdown restyled with tokens (keep keyboard/highlight logic); all price values via `formatUSD` with a one-line note "Prices in USD (US market data)"; metrics via StatCard; add a small Recharts `AreaChart` sparkline (h-32) of `tickerData.prices`/`dates` inside the existing "Recent Price Data" card, keeping the textual summary. Acceptance: search by ticker and company name, aliases, cached badge, metrics all work; sparkline renders from existing data with no new fetches.

**PROMPT T16 — Visualization theme unification + console sweep**
> In `Portfolio3PartVisualization.tsx`, replace the local `visualizationTheme`/`vividPalette` with imports from `lib/chartTheme` (identical values). Remove `console.log`/`console.warn` calls that execute during render or per-frame paths in `Portfolio3PartVisualization.tsx` (HullPolygons logs every render) and the hot paths flagged in `StockSelection.tsx`/`PortfolioOptimization.tsx` (keep error/catch logging). Acceptance: Visual Charts tab renders identically; console quiet during normal navigation.

**PROMPT T17 — Responsive sweep**
> At 390/768/1024 px verify and fix: stepper collapse, sticky footer nav, StockSelection grids (3-col → 1-col), optimization comparison table scroll + sticky column, stress-test tab bar, chart containers (min-height + horizontal scroll where needed), Ticker Info grids. No functional changes. Acceptance: no horizontal page scroll at 390 px on any step; all actions reachable.

**PROMPT T18 — Lazy steps**
> In `PortfolioWizard.tsx`, convert imports of `StockSelection`, `PortfolioOptimization`, `StressTest` to `React.lazy` + a single `<Suspense fallback={<LoadingState message="Loading step…"/>}>` around `renderStep()`. Acceptance: all steps load; navigation latency acceptable; build splits chunks.

**PROMPT T19 — A11y polish**
> Add `aria-label`s to icon-only buttons (zoom controls, close/remove buttons), ensure `focus-visible` rings on all interactive elements, verify gain/loss values always carry sign characters, and spot-check contrast of muted text on tinted surfaces against AA (adjust token lightness only if a failure is found). Acceptance: keyboard walkthrough of the entire journey; axe-devtools scan shows no critical issues on each step.

**PROMPT T20 — Final QA & report**
> Execute the full B5 checklist, fix defects found, then write `UX_UI_IMPLEMENTATION_REPORT.md` (completed changes, modified files, preserved functionality, tests performed, remaining issues, deferred items from B3, known limitations).

## B5. Testing and Regression Checklist

**Build/startup**: `npm run build` clean · `npm run test` green · `make dev` boots; backend reachable via proxy.

**Navigation**: all 6 steps forward; Previous from each; stepper back-click; forward-click blocked; refresh restores (T6); Start over works; `/ticker-info` and back; unknown URL → 404.

**Step regression (from A3 inventory)**:
- Risk: adult flow (12 Q), under-19 storyline (5 chapters, auto-advance), retake, all five categories renderable.
- Capital: <1000 blocked with message; sv-SE preview; continue.
- Stock Selection: recommendations load (and fallback renders when backend down — stop backend once to verify); select each of 3 cards; search+add (≤10), remove original (weight reservation) and added (snapshot restore), weight edit, normalize, all six AllocationStatus states reachable, validation gate (3+ stocks / ≤100% / ≥85%); Advanced tab: 3 strategies, 2-generation limit + messages; mini-lesson: pair switch, slider, presets; Visual Charts renders with hover cross-highlight.
- Optimization: metrics inherit from step 4; Optimize completes; auto-switch to Analysis; frontier/CML/random/toggles/zoom/box-zoom/reset; comparison table complete; each of 3 selections enables Recommendations + Continue payload source correct; MC + Quality Score render; error path (backend stopped) shows ErrorPanel.
- Stress Test: both scenarios run; metric chips incl. tooltips; timeline chart dots + projection lines; sector bars; resilience score; CSV export downloads with same content; Timeline/Compare/MC/What-If/Hypothetical all functional; comparison gating.
- Ticker Info: symbol + company-name + alias search; suggestions keyboard nav; cached/live badge; metrics; sparkline.

**Cross-cutting**: SEK formatting everywhere money appears in wizard; signed percents on deltas; no color-only direction indicators; loading states on every async op; no console noise during normal use; responsive checks at 390/768/1440; keyboard-only full journey; focus visible.

## B6. Rollback Strategy

- Original app preserved on `stress-testing-window` (and `main`); all work isolated on `ux-modernization`.
- One task = one commit (`T<ID>: <summary>`); `git revert <sha>` undoes any single task (tasks were ordered to minimize inter-commit markup coupling; where a revert conflicts, revert the dependent styling commits above it first).
- Pre-implementation baseline: tag `pre-ux-modernization` on the branch point; screenshots of every step/tab at 1440 px and 390 px captured on Day 1 before T1 (stored in `docs/ux-baseline/`, git-ignored if large).
- Abort path: `git checkout stress-testing-window` restores the working product instantly; nothing in the plan touches backend, Redis data, or build tooling.
- Failed task mid-implementation: `git restore .` to last commit; re-attempt or defer per B3 order.

---

# Internal Review (Stage 4) — self-check results

- **Missing pages?** All routes covered (/, /ticker-info, 404). All six steps + every tab inventoried, including the hidden strategy tab and the legacy dual-optimization fallback UI.
- **Overlooked features?** Dead components (A3 #32) deliberately left untouched; TanStack Query left configured; CSV export, warming, localStorage caches, abort controllers, generation limits, and restore-snapshot logic all explicitly preserved.
- **Unnecessary changes?** Dropped from scope during review: URL-per-step routing, dark-mode activation, backend `/health` endpoint additions, converting fetches to TanStack Query, deleting dead files, currency conversion for Ticker Info.
- **Realistic estimates?** Core (T1–T13) ≈ 36 h ≈ 4.5 working days of the 5-day budget; P2/P3 (≈13.5 h) fits only partially — hence the pre-approved deferral order in B3. The schedule is achievable for the core; periphery flexes.
- **Technical incompatibilities?** None identified: Tailwind token mapping preserves class names; chartTheme substitution is value-identical at first; shadcn primitives already present; Inter via font link has no build impact.
- **Biggest risks** and mitigations: T13 scenario extraction (screenshot diffing + conditional-on-data rendering), T9 card extraction (handlers untouched, regression list), T5 stepper (gating logic preserved verbatim).

---

**STOP — Stage 5.** Implementation will not begin until this plan is explicitly approved. On approval, execution starts at PROMPT T1 and proceeds in order with per-task verification.
