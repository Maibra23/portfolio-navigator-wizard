# UX/UI Modernization — Phase 2 Plan (remaining pages, tabs and aspects)

**Branch:** `ux-modernization-impl` (continues from `877e22e5`) · **Date:** 2026-12-01 · **Status:** APPROVED 2026-12-01. Decisions: D1 = (b), D2 = (b), D3 = (b) "Learn more" expanders, D4 = skipped (carry-overs out of scope).

**Goal:** Bring every screen that Phase 1 only recolored or left untouched up to the standard of the redesigned screens (header, stepper, Welcome, Risk, Capital, Ticker Info, recommendation cards). It must be a **positive modernization**: nothing the user can see, read, toggle or compute today is lost, hidden or made harder to reach.

---

## 1. Where things stand

| Level reached in Phase 1 | Areas |
|---|---|
| **Redesigned** | App shell, stepper, Welcome, Risk Profile, Capital, Ticker Info, Stock Selection recommendation cards + customization + metrics, Optimization comparison table + "Choose your portfolio", stress-test setup screen, stress metric chips |
| **Recolored only** (new palette, old layout, density and structure) | Optimization → Optimization tab panel, **Analysis tab**, **Recommendations tab**; Stress Test → **Overview result blocks**, **Timeline**, **Compare**, **Monte Carlo**, **What-If**, **Scenarios**; Stock Selection → **Visual Charts** tab, **Mini-lesson** chart |
| **Untouched** | Every chart's internals (≈195 hard-coded hex colors, 11–9 px chart fonts, mixed tooltips/legends), the two SVG gauges (Quality Score, Resilience), the legacy dual-optimization fallback view |

Measured density problem in the recolored areas: `text-xs` (12 px) is used **87×** in PortfolioOptimization, **89×** in StressTest and **33×** in StockSelection. Content is often wrapped as box-in-box: a canvas `div` with padding, a card inside it, then tinted panels inside the card.

---

## 2. No-downgrade guardrails (apply to every task)

1. **Information parity.** Every number, label, chart, series, tooltip text, toggle and button that exists today still exists afterwards. This is checked mechanically (§8).
2. **Interaction parity.** Box-zoom, zoom buttons, legend/series toggles, scenario visibility toggles, threshold toggles, event clicks, export, run buttons, tab gating: all behave identically.
3. **No logic edits.** Calculations, API payloads, state, gating and data transforms are not modified. Only markup, classes, chart styling props and the extraction of presentational components change.
4. **Density through hierarchy, not deletion.** Make long screens easier to scan by grouping, headers, alignment and sizing. Nothing is removed. Long educational paragraphs may go behind "Learn more" only if you approve D3.
5. **Not worse anywhere.** Text size, contrast, keyboard access, mobile layout and load time must be equal or better than today. Charts keep their current size or larger.
6. **One revertible commit per task**, pushed after it passes its checks.

---

## 3. Decisions needed from you

| # | Decision | Options | Recommendation |
|---|---|---|---|
| **D1** | **Portfolio identity colors.** Today Current = red, Weights-Opt = blue, Market-Opt = green. Red/green are also the gain/loss colors, so a red "Current" dot reads as "bad". | (a) keep as is · (b) new identity palette: Current = slate, Weights-Opt = blue, Market-Opt = violet; the shapes (circle / diamond / star) stay | **(b)** It removes the false good/bad signal. Shapes keep the series distinguishable. Applied consistently in charts, legends, the table and the selection row. |
| **D2** | **Minimum text size** in content areas | (a) keep 12 px · (b) body/labels 13–14 px, captions 12 px, chart ticks 11 px minimum (today some are 9–10 px) | **(b)** Pages get somewhat longer but much more readable. |
| **D3** | **Long explanatory text blocks** (Sharpe insight box, interpretation guide, pre-recommendation tips, stress "What this means" copy) | (a) always visible, restyled · (b) first 1–2 lines visible + "Learn more" expander | **(a)** by default, so nothing gets hidden; choose (b) if you prefer shorter pages. |
| **D4** | **Include the Phase-1 carry-overs** (§7: ticker return units, stress chip label, 23 TS errors, bundle size, unused components, a11y/tablet QA) | yes / no / pick | Yes. They are small and finish the job. |

---

## 4. Foundations (built first, used everywhere)

New presentational components in `src/components/app/` (plus small helpers). None of them contain business logic.

| Component | Replaces | Notes |
|---|---|---|
| **`ChartPanel`** | canvas-div + Card + inline-styled title combos (Stock Universe, Efficient Frontier, Return vs Risk, Correlation Matrix, Sector Allocation, every stress chart) | One card: title + description left, actions slot right (zoom/reset/refresh), body, optional footer (legend/notes). Removes box-in-box nesting. |
| **`ChartLegend`** | 4 hand-built legend/toggle rows | Toggle chips with marker shape + color + `aria-pressed`; non-toggle variant for static legends. Same handlers. |
| **`ChartTooltip`** | ~10 custom tooltip bodies with differing styles | Standard surface (title row, rows of colored marker · label · tabular value, optional delta in gain/loss). Each chart passes its existing rows, so **content is unchanged**. |
| **`chartDefaults`** (in `lib/chartTheme.ts`) | per-chart axis/grid/tick props | Shared `axisProps`, `gridProps`, tick font 11 px, tabular tick formatting, consistent margins. |
| **`lib/seriesColors.ts`** | ≈195 hard-coded hex values | Named roles: portfolio identities (per D1), projections (optimistic / realistic / pessimistic), event types, thresholds (90/95/100%), sector palette, distribution fills. Same visual meaning per role. |
| **`Gauge`** | the two near-identical SVG donuts (Quality Score, Resilience) | Same math (score/100 arc), token colors by band, center value + caption. |
| **`DataTable`** | comparison tables (Optimization, stress Compare, stress Detailed Metrics, percentile tables) | Right-aligned tabular numbers, sticky first column under overflow, zebra-free hairline rows, optional highlighted column ("Recommended"). |
| **`KeyValueList`** | dozens of `flex justify-between text-xs` rows | Label/value rows with consistent alignment; `columns` prop for 2-up layouts. |
| **`PercentileStrip`** | 3 percentile blocks (Optimization MC, stress MC, What-If) | P5 / P25 / P50 / P75 / P95 laid out on a shared scale with values; same numbers. |
| **`ProbabilityList`** | 3 "probability statements" blocks | Icon + statement + emphasized value; tone by meaning. |

Estimated **5 h** including `seriesColors` adoption across all charts.

---

## 5. Page and tab specifications

Each spec lists what changes (**Proposed**) and what is guaranteed (**Keeps**).

### 5.1 Stock Selection

**Mini-lesson tab** (pair selector already redone)
- Proposed: the two asset cards become a compact side-by-side comparison (ticker, name, return, volatility, sector) with the slider directly below. `TwoAssetChart` moves into a `ChartPanel` with `chartDefaults`. The educational notes become one footnote panel.
- Keeps: pair refresh, presets 25/50/75, slider, live recalculation, all tooltips.
- Note: local backend returns no lesson data. Verification uses a recorded response (§8).

**Visual Charts tab** (`Portfolio3PartVisualization`)
- Proposed: the three charts (Return vs Risk Tradeoff, Correlation Matrix, Sector Allocation) become `ChartPanel`s with left-aligned titles and descriptions. Titles are no longer inline-styled and centered. Wide screens use a 2-column grid: the scatter spans full width, correlation and sectors sit side by side. Standard legend and tooltip; hull polygons keep their colors via `seriesColors`.
- Keeps: hover cross-highlight between scatter and sectors, zoom/brush, refresh, error boundary, all series.

### 5.2 Portfolio Optimization

**Optimization tab** (Stock Universe)
- Proposed: the canvas wrapper and inner card collapse into one `ChartPanel` with zoom-in/out/reset/back in the actions slot (icon buttons, already labeled). The Optimize call-to-action becomes a clear action bar below the chart with the market-ticker explanation inline.
- Keeps: ~700-ticker scatter, jitter, box zoom, button zoom, portfolio highlighting, refresh.

**Analysis tab**
- Proposed:
  - Efficient Frontier becomes a `ChartPanel` with toggle-chip `ChartLegend` for the 7 series in the header area, replacing the separate toggle row and footer legend.
  - The risk-profile constraint note becomes a slim info line.
  - Markers use identity colors (D1), shape-coded, with the outer glow replaced by a crisp outline.
  - The tooltip uses `ChartTooltip` with the same rows, including Δ vs current.
  - The comparison table moves to `DataTable` with the "Recommended" column highlighted, deltas shown with signs, and tickers and weights as chips.
  - "Optimized Portfolio Allocations" becomes a neutral 2–3-column holdings grid: weight bar, %, SEK amount. Today it is all-green cards, and green wrongly implies "gain".
  - Legacy fallback (data-quality warning, interpretation guide, Sharpe insight) is restyled with `InlineAlert` and `KeyValueList`.
- Keeps: all 7 series and toggles, Rf point, CML, inefficient branch, random cloud, box zoom, every table row, the selection row and gating.

**Recommendations tab**
- Proposed: a clear vertical narrative with `SectionHeader`s:
  1. **Summary**: Current vs selected portfolio as a `DataTable` with signed deltas, plus a risk-profile compliance badge row.
  2. **Quality Score**: `Gauge` + factor breakdown as labeled bars (score, weight, short description) + comparison with the other portfolios as a compact `DataTable`.
  3. **Monte Carlo**: the 3 headline `StatCard`s (VaR, median, best case) + distribution in a `ChartPanel` with the hover fix kept + `ChartLegend` toggles + `PercentileStrip` per visible portfolio (replaces the scenario-button grid; the same scenario highlight stays clickable) + loss probabilities via `ProbabilityList`.
  4. **Risk assessment & tips**: restyled cards (D3 decides whether long tips are expandable).
- Keeps: every score, factor, percentile, loss threshold, scenario highlight lines, visibility toggles, tips per profile.

### 5.3 Stress Test (both scenarios keep their different content, per your decision)

**Overview tab**
- Proposed:
  - Resilience score uses the shared `Gauge`, with the assessment text beside it.
  - Each crisis block becomes a single card with header (title, period, scenario identity color as a thin accent, not a 2 px colored border). It contains the chip row (done), a projections strip (`KeyValueList`: optimistic / realistic / pessimistic), the "already recovered" note as `InlineAlert`, the **Portfolio Value Over Time** chart in a `ChartPanel` (projection lines styled via `seriesColors`, peak/trough/recovery markers with a static legend, 11 px ticks), **Sector Impact** as a horizontal bar chart with signed labels, and for 2008 the **Correlation Breakdown** (`KeyValueList` + explanation) and **Detailed Metrics** (`DataTable`).
  - **Advanced Risk Metrics** become a row of `StatCard`s with info tooltips. Tinted boxes are removed; tone shows only on values.
- Keeps: both scenarios' distinct logic, labels, tooltip texts, normalization and threshold lines exactly as today; CSV export; comparison toggle.

**Timeline tab**
- Proposed: the chart in a `ChartPanel`. The threshold toggles and event-type legend become `ChartLegend` toggle chips in the panel header. Key events become a vertical timeline list (date · type chip · title · description), and clicking one still selects it. The peak/trough summary becomes 3 `StatCard`s.
- Keeps: event markers by type, visibility toggles, threshold toggles, event click details.

**Compare tab**
- Proposed: side-by-side table as `DataTable` with signed differences; the two charts in matching `ChartPanel`s sharing one y-axis scale label.
- Keeps: gating and all rows and charts.

**Monte Carlo tab**
- Proposed: histogram `ChartPanel` + `PercentileStrip` + `ProbabilityList`.
- Keeps: all numbers.

**What-If tab**
- Proposed: parameter form with labeled inputs, units and helper text (volatility ×, return adjustment %, horizon months), a run button with `LoadingState`, and results laid out like the Monte Carlo tab.
- Keeps: parameters, endpoint, results.

**Scenarios (hypothetical) tab**
- Proposed: the 4 preset cards as a selectable card grid (already keyboard-accessible) showing their parameters, custom parameter form as in What-If, results with the distribution `ChartPanel` + sector impact bars.
- Keeps: presets, custom params, endpoint, results.

### 5.4 Already-redesigned screens: light consistency pass only

Welcome, Risk, Capital, Ticker Info, Stock Selection cards/customization: apply D1/D2 where relevant (text size, identity colors). No structural change.

---

## 6. Cross-cutting improvements

1. **Number formatting.** All in-content percentages and money go through `formatPct` / `formatSEK` / `formatRatio`, so deltas get signs and a real minus sign and money uses SEK grouping (today there are raw `.toFixed()` strings with mixed `$`/`SEK`).
2. **Explainability standard.** Every headline metric (Return, Risk, Sharpe, Diversification, VaR, CVaR, Drawdown, Recovery, Resilience, Quality) gets the same info-icon tooltip pattern, reusing existing texts.
3. **States.** Each async panel shows `LoadingState` / `ErrorPanel` / an empty state inside its own panel instead of page-level spinners.
4. **Responsive charts.** Charts get a minimum height and keep their aspect on mobile; legends wrap; touch users get tooltips on tap.
5. **Chart accessibility.** Each `ChartPanel` carries an `aria-label` summary (e.g. "Efficient frontier, 3 portfolios; selected: Weights-Optimized, 23.7% return, 22.5% risk") built from data already on screen.

---

## 7. Carry-overs from Phase 1 (if D4 = yes)

| Item | Fix |
|---|---|
| Ticker Info "+4903%" return | Backend `get_ticker_info` (both data services) returns `annualized_return` as a fraction, matching `risk`/`max_drawdown`. The cached-metrics scripts store it ×100. Same normalization checked for the mini-lesson assets endpoint. |
| Stress Test "moderate" chip | Display name ("Moderate"). |
| 23 TypeScript errors | Type-only fixes (recharts type imports, widen `selectedPortfolio` union, `Bar` fill → `Cell`, missing optional fields). Target 0. |
| Bundle ~800 KB main chunk | Lazy Ticker Info route + recharts in its own chunk. Target < 300 KB main. |
| 4 unused components | Delete + update the README mention. |
| QA | Under-19 storyline, 768 px tablet pass, axe scan (injected via Playwright) with criticals fixed. |

---

## 8. Verification (minimal but sufficient)

The risk in Phase 2 is **losing information**, not breaking logic, so the checks target exactly that:

1. **Recorded baseline (once, before any change).** A Playwright script drives the full journey (moderate profile, first recommendation, Weights-Opt, COVID + 2008 where data allows, What-If, one hypothetical) with **API responses recorded to a HAR file**. On every tab it saves a 1440 px and a 390 px screenshot plus a list of every visible number, label and button.
2. **Parity check per task.** The same script **replays the recorded API responses** (identical data, Monte Carlo randomness removed) and compares:
   - every number from the baseline must still be on screen (formatting differences such as `-` → `−` are normalized);
   - every button, toggle and tab must still be present;
   - no horizontal page scroll at 390 px.

   A task is done only when this passes and the side-by-side screenshots look better, not just different.
3. **Per task:** `tsc` error count does not rise; at the end `vitest` + `vite build`.
4. **Interaction smoke** per tab: toggle each legend chip, zoom/reset each zoomable chart, click a timeline event, run What-If and a hypothetical (replayed).

The HAR replay also lets the mini-lesson and the 2008 scenario be verified despite the local data gaps, if a recording with that data can be captured. Otherwise those two sections get screenshot review only.

---

## 9. Task list, order and estimates

| ID | Task | Depends | Est. |
|---|---|---|---|
| P0 | Baseline recorder + parity script (§8) | — | 2 h |
| P1 | Foundations: ChartPanel, ChartLegend, ChartTooltip, chartDefaults, seriesColors (D1), Gauge, DataTable, KeyValueList, PercentileStrip, ProbabilityList | P0 | 5 h |
| P2 | Optimization tab (Stock Universe panel + action bar) | P1 | 1.5 h |
| P3 | Analysis tab (frontier panel, legend, tooltip, table, holdings grid, legacy fallback) | P1 | 4 h |
| P4 | Optimization Recommendations tab (summary, Quality Score, Monte Carlo, risk & tips) | P1 | 4 h |
| P5 | Stress Overview (gauge, both crisis blocks, sector bars, correlation, detailed metrics, advanced metrics) | P1 | 4.5 h |
| P6 | Stress Timeline + Compare | P1 | 3 h |
| P7 | Stress Monte Carlo + What-If + Scenarios | P1 | 3.5 h |
| P8 | Visual Charts tab (3 charts) + Mini-lesson | P1 | 3 h |
| P9 | Cross-cutting: formatting sweep, explainability tooltips, panel states, chart a11y summaries, D2 text sizes | P2–P8 | 3 h |
| P10 | Carry-overs (§7, if D4) | — | 4 h |
| P11 | Final parity run, mobile/tablet pass, report update | all | 2 h |

**Total ≈ 39.5 h with carry-overs, ≈ 35.5 h without.** Realistically about **two full working sessions** at the pace of Phase 1, because the inner tabs are hand work, not mechanical recoloring.

**Deferral order if time runs short:** P10 (QA part) → P9 (chart a11y summaries) → P8 (mini-lesson part) → P7 (Scenarios). P0–P6 are the core.

## 10. Rollback

One commit per task on `ux-modernization-impl`; `git revert <sha>` undoes any task. Foundations (P1) are additive, so reverting a page task never breaks other pages. Phase 1 stays intact at `877e22e5`.

---

**Approved.** Implementation proceeds P0 → P9, then P11. P10 (carry-overs) is dropped per D4.
