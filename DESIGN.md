# Eval Hub Design System (Scheme C: Matte Graphite + Configurable Accent)

## Direction & Rationale
- **Matte neutral workstation, zero purple/glass/glow**: Default dark mode uses low-glare matte charcoal (`#131416` canvas, `#1B1C1F` surfaces, `#2C2E33` hairline borders) so multi-hour reading of trajectories, source code, and sandboxed HTML reports stays comfortable while looking unmistakably different from `games-hub`.
- **Single restrained accent**: Default muted amber (`#D49B42` dark / `#9A6310` light) marks only primary actions, active states, and the top tier (`夯`). Tiers 2 to 5 descend in calm neutral value steps to eliminate multi-color visual noise.
- **First-class Light/Dark toggle & user-configurable accent**: Users toggle Dark/Light mode directly from the Navbar (persisted in `localStorage` with zero-flash head bootstrap) and customize the single accent color in `/settings` (5 WCAG AA curated presets + custom hex picker with automatic luminance-based contrast adjustment).
- **Direct manipulation for admins**: Admin accounts get native HTML5 drag-and-drop across all 5 tiers and the unranked pool (plus intra-tier ordering via `PATCH /api/topics/:slug/tiers`), with optimistic updates, visual drop indicators, and a modal fallback for referee notes.

## Token Map
- **Dark mode (`data-mode="dark"`, default)**: `--bg: #131416`, `--surface: #1B1C1F`, `--subtle: #232529`, `--border: #2C2E33`, `--border-strong: #42454E`, `--ink: #ECEDF0`, `--ink-2: #A6AAB4`, `--ink-3: #8C909B`.
- **Light mode (`data-mode="light"`)**: `--bg: #F6F7F8`, `--surface: #FFFFFF`, `--subtle: #EFF1F4`, `--border: #DFE2E7`, `--border-strong: #BFC5CE`, `--ink: #16181D`, `--ink-2: #4A505C`, `--ink-3: #5D6472`.
- **Accent presets** (`amber` / `cobalt` / `pine` / `rust` / `mono` / `custom`): All 5 presets verified >= 4.8:1 normal text contrast in both dark and light modes via `contrast-check.py`.

## Anti-Slop Guardrails
- Zero em dashes (`—`), zero fabricated stats or testimonials, zero violet/indigo gradients or backdrop blur chrome.
- Tabular monospace numbers (`font-variant-numeric: tabular-nums`) on all telemetry counters (duration, tokens, artifact size, pass counts).
- Visible `:focus-visible` accent outlines, explicit `cursor: pointer` on all controls, >= 44px mobile tap targets, zero horizontal overflow across 1440px / 768px / 390px viewports.
