# OmniPlay — project rules

Front-end-only game-library dashboard. Vanilla HTML, CSS and JavaScript: no frameworks, no build step, no animation or chart libraries.

## Files
- Pages: `index.html` (Dashboard), `library.html`, `favorites.html`, `progress.html`, `settings.html`
- `shared.js` loads first on every page and exposes one frozen global, `window.OmniPlay`, holding:
  - storage wrappers, `animate()`, the announcer and toasts
  - nav/drawer/rail, game data and the IGDB client
  - cards and FLIP rendering, and the dialogs
- Each page has one small script (`dashboard.js`, `library.js`, …), loaded after `shared.js`. Both scripts use `defer`.
- `main.css` holds all styles. Design tokens live in `:root`.
- Reuse what `shared.js` already provides. Don't duplicate it in page scripts.

## Data
- Games are stored in localStorage under `omniplay.games.v1` as an array of `{ id, title, platforms, status, cover, favorite, addedAt, igdbId, releaseDate, developers, publishers, genres, summary }`.
- Cover art and every game detail come from IGDB, through the OmniPlay Cloudflare Worker (`https://omniplay-igdb.dav20034.workers.dev/?search=TITLE`). RAWG is retired: its old keys are deleted on start-up and leftover `media.rawg.io` covers are replaced by IGDB ones. Lookups happen when a game is saved with a blank cover, when its details dialog is first opened, from Settings → "Find missing covers and details", and once on start-up for the sample games. A lookup never replaces a cover the user pasted, or a match they picked. Defaults: `igdbId` null, `releaseDate` "" (YYYY, YYYY-MM or YYYY-MM-DD), name lists `[]`, `summary` "" (max 2000 characters). Use `OmniPlay.igdb`; never call IGDB directly.
- "More like this" in the details dialog uses the Worker's `?similar=IGDB_ID` (up to 10 results, same shape as `?search=`) through `OmniPlay.igdb.similar()`. It loads only for a game with an `igdbId`, after its own details are ready, and lists are cached by `igdbId` in `omniplay.similarCache.v1` for 7 days. Adding one uses `igdb.toGameFields()`, which maps IGDB platform names to OmniPlay platforms with `igdb.toPlatforms()`.
- `platforms` is an array with at least one of: PC, PlayStation, Xbox, Switch, Mobile, Other (kept in that order). A game with 2 or more is cross-platform. Old saves and exports with a single `platform` are migrated to a one-item array; the retired "Cross Platform" value becomes `["Other"]`.
- Platform filters match when ANY of a game's platforms matches. Use the helpers in `shared.js` (`onPlatform`, `platformMatches`, `platformText`, `platformWords`, `isCrossPlatform`).
- Statuses: `backlog`, `in-progress`, `completed`.
- All loading goes through `sanitizeGame()` in `shared.js`. A new field gets a safe default there, so old saves migrate without losing anything.
- Other keys: `omniplay.rail.v1`, `omniplay.motion.v1`, `omniplay.theme.v1`, `omniplay.mode.v1`, `omniplay.view.v1`, `omniplay.igdbCache.v1`, `omniplay.similarCache.v1`, `omniplay.seedCovers.v1`, `omniplay.profile.v1`.
- `omniplay.theme.v1` holds the colour family (`midnight` default, `arcade`, `forest`, `ocean`, `sunset`, `contrast`); `omniplay.mode.v1` holds `system`, `light` or `dark`. Older saves kept light/dark in `omniplay.theme.v1`; `OmniPlay.theme` migrates them. Settings → Export includes `theme` and `mode`; Import restores them when present.
- The local profile `{ displayName, avatarColor, favoritePlatform, bio }` lives in the profile module in `shared.js` and loads through `sanitizeProfile()`. UI code only uses `OmniPlay.profile` and the `'profile'` event, so a Firebase account can replace the module later. Settings → Export includes it as `profile`; Import restores it when present.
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
- Borders that identify controls use `--slate`, not `--line`. Border widths use `var(--border-w)` and focus rings `var(--focus-w)` (High Contrast raises both).
- `<html>` carries `data-theme` (colour family) and `data-mode` (light/dark). Each of the 12 combinations is one `[data-theme][data-mode]` block in `main.css` that sets every token. After changing one, run `node tools/check-contrast.mjs` (WCAG AA for every combination).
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
