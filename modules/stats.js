/* ==========================================================================
   OmniPlay — modules/stats.js
   What is a module? A module is a JavaScript file that keeps its variables
   to itself. Nothing in it leaks out into the rest of the page unless you
   say so. The word `export` is how you say so: it marks a function as
   "public", so another file can bring it in with `import` and use it.

   Every function here is "pure": it only reads the array you hand it and
   returns an answer. It never touches the page, localStorage or the network,
   so it is easy to test and safe to reuse anywhere.
   ========================================================================== */

/** How many games have the given status ('backlog', 'in-progress' or 'completed'). */
export function countByStatus(games, status) {
  return games.filter((game) => game && game.status === status).length;
}

/**
 * Percent of finishable games that are finished, as a whole number.
 * Games you're playing right now ("in-progress") are left out of the total,
 * because they aren't finished or waiting yet. Example: 20 games, 6 in
 * progress, 8 completed → 8 ÷ 14 → 57.
 * Returns 0 when there's nothing to complete, so we never divide by zero.
 */
export function completionPercent(games) {
  const completed = countByStatus(games, 'completed');
  const ongoing = countByStatus(games, 'in-progress');
  const finishable = games.length - ongoing;
  if (finishable <= 0) return 0;
  return Math.round((completed / finishable) * 100);
}

/** A game's platforms as an array: works with new saves (`platforms` array) and old ones (`platform` string). */
function platformsOf(game) {
  if (!game) return [];
  if (Array.isArray(game.platforms)) return game.platforms.filter((p) => typeof p === 'string' && p);
  if (typeof game.platform === 'string' && game.platform) return [game.platform];
  return [];
}

/**
 * The platform that appears on the most games, or "" when there are none.
 * reduce() walks the list once and builds a tally like { PC: 5, Switch: 2 }.
 * On a tie, the platform counted first wins.
 */
export function topPlatform(games) {
  const counts = games.reduce((tally, game) => {
    platformsOf(game).forEach((platform) => {
      tally[platform] = (tally[platform] || 0) + 1;
    });
    return tally;
  }, {});

  let best = '';
  Object.keys(counts).forEach((platform) => {
    if (!best || counts[platform] > counts[best]) best = platform;
  });
  return best;
}

/**
 * One friendly sentence about the library, e.g.
 * "You have 20 games, 8 completed (57%), and you play most on PC."
 */
export function formatSummary(games) {
  const list = Array.isArray(games) ? games : [];
  const total = list.length;
  if (total === 0) return 'You have no games yet. Add one on the Dashboard to see your stats.';

  const gameWord = total === 1 ? 'game' : 'games';
  const completed = countByStatus(list, 'completed');
  const percent = completionPercent(list);
  const platform = topPlatform(list);
  const counts = `You have ${total} ${gameWord}, ${completed} completed (${percent}%)`;

  // Leave the platform part off if no game has a platform saved.
  if (!platform) return `${counts}.`;
  // With one game, "you play most on" sounds odd, so say "it's on" instead.
  if (total === 1) return `${counts}, and it's on ${platform}.`;
  return `${counts}, and you play most on ${platform}.`;
}
