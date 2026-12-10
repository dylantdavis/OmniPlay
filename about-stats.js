/* ==========================================================================
   OmniPlay — about-stats.js  (about.html, loaded as type="module")
   Fills the "Your library at a glance" sentence on the About page.

   What does import do? `import { formatSummary } from './modules/stats.js'`
   asks the browser to load that file and hand us the one function it
   exported, called formatSummary. We can use it here as if we had written
   it in this file, but the code lives in one place and can be shared.
   (Modules only load over http, so use Live Server, not file://.)
   ========================================================================== */
import { formatSummary } from './modules/stats.js';

const STORAGE_KEY = 'omniplay.games.v1';

/** Read the saved games. Blocked storage, bad JSON or a non-array all fall back to []. */
function loadGames() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const summary = document.getElementById('library-summary');
if (summary) summary.textContent = formatSummary(loadGames());
