# UX/UI Modernization: Implementation Report (Track B)

Branch `ux-modernization-v2` · plan `UX_UI_MODERNIZATION_PLAN.md` (approved Track B, 2026-12-03) · base `82351866`

Defaults: money format `50 000 SEK`. Decisions carried over: D1 portfolio identities (Current slate, Weights-Optimized blue, Market-Optimized violet), D2 `text-xs` = 13px, D3 "Learn more" expanders.

## Summary

The deployed version was modernized as a presentation-only change.

- **No logic touched:** no API, state, validation, gating or calculation code changed, and no backend file changed.
- **Changed outside components:** only the presentation libraries `lib/format`, `lib/seriesColors`, `lib/chartTheme`, `lib/histogram` and `utils/semanticColors`, `utils/chartThemes`, plus the theme config. All of `hooks/`, `services/` and `backend/` are untouched.
- **Final gates (after V12):**
  - TypeScript: 47 errors (49 at the start; none new, 2 fixed).
  - Vitest: 232/232.
  - Parity harness: 24/24 checkpoints. Each checkpoint was captured at 1440 light, 1440 dark (via the real theme toggle) and 390 width, with no horizontal overflow.

## What changed, per task

| Task | Commit | Changes |
|---|---|---|
| V0 | (harness, not committed) | Parity harness in `.ux-baseline/` (git-excluded). It records the API and replays it. At 24 checkpoints it compares visible numbers and controls, then screenshots 1440 light, dark and 390, with an overflow check. |
| V1 | a38c8b8b | "Quiet precision" tokens for both themes (gain/loss/warning/info, risk 1–5, series identities, chart tokens) and Inter font. **Root-cause fix:** `darkMode` now targets `.theme-dark`, so the 534 `dark:` variants were dead before. Also adds the shared kit in `components/app/*` and the `lib/format`, `lib/seriesColors` and `lib/chartTheme` libraries. |
| V2 | 3278241b | Bug and accessibility fixes. U1: toasts moved top-center so they no longer block Continue. U2: Complete is always visible with a hint. U3: a single "Continue to Final Analysis" button. U4: accessible names for prev/next. U5: Monte Carlo hover aligned, using one dataset in both charts. U6: sector bar colors via `<Cell>`. U7: the single-tab bar is hidden. U16: Optimization Continue needed two clicks (stale state); fixed. |
| V3 | 7928c75e | App shell with header (auto-save, Glossary, Help, Theme). Labelled, clickable stepper ("Step N of 8 · %"). |
| V4 | 08966f4b | Token sweep across all screens. Raw palette classes went from about 1,560 to 31. |
| V5 | 903f9650 | One money format, `50 000 SEK`, via `formatSEK`. Removes the "kr"/"(SEK)" duplication. |
| V6 | 07c81505 | Financial semantics. Red/green is used only for direction; tax shows "0 SEK · Tax-free" with amounts in warning; percentile cards are neutral with a signed change. Badges are in one row, UI emoji are removed, and the U15 data-gap copy is fixed. |
| V7 | b24a1ca2 | Welcome: 7 numbered tiles, including Finalize/Tax & Export, plus a glossary link. Risk result: full-width stacked cards, full spectrum labels, token risk ramp. |
| V8 | 2275a712 | Stock Selection: centered 1/2/3-column recommendation grid with neutral cards. StatCard performance tiles. Mini-lesson explainer moved into an Expandable. |
| V9 | 1f8afb7a | Optimization: D1 identity colors in the comparison, quality, Monte Carlo and toggles. The pink "Current" dot is now slate. Allocations are neutral and tabular, and risk deltas are neutral. |
| V9b | fea5007d | Optimization: universe and frontier charts in `ChartPanel`. All 7 series toggles use `ChartLegend`. Allocations shown as a `DataTable`. Weights-Opt identity applied in place of `--info`. |
| V10 | 93e4176b | Stress Test: Total Return is signed and colored by direction (before, it was always red). Timeline events use `eventColor`. Markers use tokens. Recovery tile works in dark mode. **Bug fix:** on phones the rotate hint card was centered in a 3,000px overlay, so it was off-screen and the page just looked blurred. It is now pinned near the top. |
| V11 | 61c818dc | Finalize: flat section headers, cost StatCards, neutral export buttons with a hint while disabled. **Bug fix:** "success" states used the `accent` token (light-gray hover surface), which made 4/4, 100.0%, "Portfolio ready" and the Tax-Free bar label nearly invisible in light mode. |
| V12 | f52f5b10 | Complete: summary chips (risk, investment, holdings, account and year); confetti respects reduced motion. Glossary: inside the AppShell, A–Z sections with a letter index. 404: inside the AppShell. |

## Feature preservation matrix (verification)

| Feature | Result | Verified by |
|---|---|---|
| 8 steps, clickable completed steps | Kept (WizardStepper → same `updateStep`) | parity: step titles, stepper buttons (V3 equivalence rule) |
| Auto-save, welcome-back | Kept; indicator moved to header | `useWizardState` untouched; harness restores via welcome-back Continue on every run |
| Theme toggle (persisted) | Kept, in header | harness uses the real toggle for every dark capture |
| Help sheet, glossary link | Kept, in header | screenshots; Glossary page visited (1440/390) |
| Keyboard / swipe nav | Kept | hooks untouched; not separately re-run |
| Validation redirects, toasts | Kept; toasts top-center | `wizardValidation` untouched; 232 unit tests |
| Invalidation on upstream change | Kept | unit tests |
| Risk questionnaire, flags, contradiction, temporal prompt | Kept, restyled | parity: full questionnaire flow, score and category |
| Risk result map, spectrum, score range | Kept, re-laid-out | parity values, screenshots |
| Capital input, validation | Kept; "SEK" suffix | parity: value (placeholder `10 000` accepted, V5) |
| Mini-lesson, recommendations, Use/Selected, customize, search, advanced options | Kept | parity: controls list |
| Universe scatter (zoom, nav, refresh), Optimize | Kept, in ChartPanel | parity |
| Frontier (zoom/reset, 7 series toggles), comparison, Select ×3, allocations | Kept | parity: numbers and controls |
| Quality score, factors, glossary tooltips, triple Monte Carlo, percentiles | Kept, plus hover fix | parity: numbers |
| Stress scenarios, run, skip, 4 result tabs, what-if, hypotheticals | Kept | parity: st-select/overview/timeline/montecarlo/scenarios |
| Finalize 4 tabs and gating, builder, optimize, analysis, stress section | Kept; one CTA instead of two | parity: fin-* checkpoints |
| Tax settings, comparison, tax-free, costs, 5-yr projection and stress select, probabilities | Kept, semantic colors | parity: numbers (`0,00` removed, V5) |
| PDF / CSV export, portfolio name | Kept; handlers unchanged | parity: controls present. **Download not re-run** (the harness replays the API offline) |
| Complete: Back to summary, Start over, confetti | Kept, plus summary chips | parity: complete checkpoint, screenshots |
| Glossary, 404 | Kept, inside the AppShell | Playwright visit at 1440/390, no overflow |
| Reduced motion, print styles, landscape hint | Kept; hint card now reachable | screenshots at 390 |

Accepted baseline differences (all intentional label or format changes):
- `st-overview`: the single "Overview" tab was removed (U7).
- `capital`: placeholder changed to `10 000`.
- `fin-tax`: `0,00` was removed and is now shown as `0 SEK`.

## Metrics (base `82351866` → `f52f5b10`, frontend/src, tests excluded)

| Metric | Before | After |
|---|---|---|
| Raw Tailwind palette classes (`text-green-600` etc.) | 1,560 | 31 |
| Hard-coded hex colors in components | 259 | 70 |
| `dark:` variants (dead before V1) | 534 | 27 |
| Inline `style={{}}` | 342 | 317 |
| TypeScript errors (`tsconfig.app.json`) | 49 | 47 |
| Unit tests | 232 pass | 232 pass |
| Diff | | 77 files, +3,432 / −2,255 |

Counting method: `git grep -E` over `frontend/src` for `(text|bg|border|…)-(red|green|…)-NNN` and `#RRGGBB`. This regex is broader than the plan's original audit (1,399 / 248), so the "before" numbers differ slightly.

## Time limiter and overruns (from `.ux-baseline/timelog.txt`)

Each task had a cap of 1.5× its estimate. From V8 on, each task was run as one fresh agent with a 75-minute hard stop.

- **V6, V7 (over cap: 134 and 168 min).** Tool time was under 15 minutes. The cause was per-turn latency on a very long session context. Fix: one small agent per task.
- **V8 (189 min wall, about 30 min work).** The agent's first command returned 2 h 41 min after it was issued. There were no sleep/wake events in the Windows log. The time was spent waiting at **permission prompts** for commands in the worktree, which is outside the session's working directory.
- **V9 (96 min), V9b (94 min).** Same cause: individual commands waited 6–46 minutes for approval. The agents' self-reported minutes were wrong (53 and 49), so from then on wall time was taken from the transcripts.
- **V9b first attempt and V10 first attempt.** These were stopped with no edits after a single command waited 16.6 h and 9.8 h overnight. The hard-stop rule held: nothing partial was committed.
- **V10–V12.** Run directly in the main session while the user approved prompts; agent launch was failing because of a temporary auto-mode classifier outage. Each took 20–40 minutes of work.
- **Resource use:** each agent used 3–27 tool calls and about 67k–128k tokens, and none ran in parallel. Long waits cost wall time only.
- **Recommendation for future runs:** pre-allow the worktree (`/add-dir`) or the repeated read-only and test commands (`/fewer-permission-prompts`).

## Known follow-ups

1. Optimization: comparison table as `DataTable` with SeriesMarker headers; quality factors as `KeyValueList` with bars; Monte Carlo `PercentileStrip`. These were deferred in V9b by the time limit.
2. Stress Test: the charts were not wrapped in `ChartPanel`. They already sit in titled cards, and rewrapping in a 5,000-line file was judged not worth the risk. `ProbabilityList` was not used, because the Monte Carlo "probability statements" are free text.
3. Finalize: `AllocationStatus` was not used. Its "strategic cash" state (85–90 %) conflicts with the builder's 100 % validation rule.
4. Mini-lesson tiles (V8): their data did not load in the offline harness, so they were checked by tsc and tests only. Check them visually against a live backend.
5. Remaining hard-coded colors (70 hex): mostly the confetti palette, the risk ramp in `CategoryCard`/`RiskSpectrum` (kept as hex because CategoryCard builds hex+alpha strings) and the 2-D map. 31 palette classes remain, mainly in `auto-save-indicator` and `ThemeSelector`.
6. Not re-run in this pass: real PDF/CSV download, and keyboard/swipe navigation. The handlers and hooks are unchanged.
7. The 47 TypeScript errors were already there before this work (none were added).
