/* ==========================================================================
   OmniPlay — about.js  (about.html)
   The page is mostly static text. The one live part is the "Your library"
   panel: a link to your games, or a call to action when the library is empty.
   Needs shared.js loaded first.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { h, data } = OP;

  const state = {
    get games() { return data.all(); },
  };

  const els = {};

  function connect() {
    els.status = document.querySelector('#about-status');
  }

  function buildSummary() {
    const total = state.games.length;
    if (!total) {
      return OP.buildEmptyState({
        title: 'Your library is empty',
        text: 'Add your first game on the Dashboard to start tracking your progress.',
        action: { label: 'Go to the Dashboard', href: 'index.html' },
      });
    }
    return h('p', { class: 'panel-note' },
      `You're tracking ${OP.plural(total, 'game')}. `,
      h('a', { href: 'library.html', text: 'Open your Library' }),
      '.');
  }

  function render() {
    if (!els.status) return;
    els.status.replaceChildren(buildSummary());
  }

  function init() {
    connect();
    render();
    OP.runEntrance();
    // Another tab added or removed games: keep the count right. No announcement,
    // because this panel is a side note, not the main content of the page.
    OP.on('games', render);
  }

  OP.start(init);
})();
