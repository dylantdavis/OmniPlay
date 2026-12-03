# OmniPlay — project rules

Front-end-only game-library dashboard. Vanilla HTML, CSS and JavaScript: no frameworks, no build step, no animation or chart libraries.

## Files
- Pages: `index.html` (Dashboard), `library.html`, `favorites.html`, `progress.html`, `settings.html`
- `shared.js` loads first on every page and exposes one frozen global, `window.OmniPlay`, holding:
  - storage wrappers, `animate()`, the announcer and toasts
  - nav/drawer/rail, game data and the RAWG client
  - cards and FLIP rendering, and the dialogs
- Each page has one small script (`dashboard.js`, `library.js`, …), loaded after `shared.js`. Both scripts use `defer`.
- `main.css` holds all styles. Design tokens live in `:root`.
- Reuse what `shared.js` already provides. Don't duplicate it in page scripts.

## Data
- Games are stored in localStorage under `omniplay.games.v1` as an array of `{ id, title, platform, status, cover, rawgId, favorite, addedAt }`.
- Platforms: PC, PlayStation, Xbox, Switch, Mobile, Cross Platform, Other.
- Statuses: `backlog`, `in-progress`, `completed`.
- All loading goes through `sanitizeGame()` in `shared.js`. A new field gets a safe default there, so old saves migrate without losing anything.
- Other keys: `omniplay.rail.v1`, `omniplay.motion.v1`, `omniplay.view.v1`, `omniplay.rawgKey.v1`, `omniplay.rawgCache.v1`, `omniplay.seedCovers.v1`.
- Cross-tab sync uses the `storage` event. Pages listen with `OmniPlay.on('games', …)` and re-render.

## Coding rules
- Build DOM with `createElement`/`textContent` (the `h()` helper). Never put user or API data into `innerHTML`.
- Use an IIFE per file, with `const`/`let` and small single-purpose functions.
- Each page has one `state` object driving a single `render()`.
- Card grids use event delegation.
- Every animation goes through `OmniPlay.animate()`, which handles reduced motion. CSS motion rules hang off `html[data-motion="reduce"]`. Don't add `@media (prefers-reduced-motion)` blocks.
- Guard against blocked or full localStorage, bad JSON, missing images, rapid repeated clicks and failed network requests. The console stays clean.
- Comment tricky parts in plain language, aimed at a student reading the code.
- Never hard-code an API key in any file.

## Design
- Never hard-code colors. Use the CSS variables:
  - `--night`, `--surface`, `--raised`, `--line`, `--ink`, `--muted`
  - `--accent`, `--progress`, `--done`, `--danger`
  - `--slate`, `--mint`, `--forest`, `--paper`
- Borders that identify controls use `--slate`, not `--line`.
- CSS is mobile first: base styles target small screens, and `min-width` queries add larger layouts. The sidebar is a drawer under 800px and an icon rail from 800px up.

## Accessibility (WCAG 2.2 AA)
- Everything must work from the keyboard, with a visible `:focus-visible` style and touch targets of at least 44×44px.
- Color is never the only signal: pair it with an icon, a word or a shape.
- Announce changes through the existing live region (`OmniPlay.announce`) or a toast, not both for the same event.
- Every page needs an `<h1>`, the page entrance animation (`data-enter`), and an empty state with a clear call to action.

## Testing
Serve the folder over http (VS Code Live Server, `npx serve .` or `python -m http.server`), not `file://`. After changes, check:
- a 375px-wide viewport (no sideways scrolling)
- keyboard-only use
- reduced motion
