/* ==========================================================================
   OmniPlay — favorites.js  (favorites.html)
   Only games with favorite: true. Same cards, same status select, and a star
   that un-favorites (the card animates out, with Undo). Clicking a card opens
   the shared game details dialog; its Edit button uses the Edit dialog that
   setupDialog() wires up below. Needs shared.js.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { data } = OP;

  const state = {
    get games() { return data.all(); },
    firstRender: true,
  };

  const els = {};

  function connect() {
    els.panels = document.querySelector('#game-panels');
    els.count = document.querySelector('#result-count');
    OP.setFocusFallback(els.panels);
  }

  const favorites = () => state.games.filter((g) => g.favorite);

  function buildEmpty() {
    return OP.buildEmptyState({
      title: 'No favorites yet',
      text: 'Open your Library and select the star on any game. Starred games show up here.',
      action: { label: 'Go to your Library', href: 'library.html' },
    });
  }

  function render() {
    const list = favorites();
    OP.renderCards(els.panels, list, {
      build: (game) => OP.buildCard(game, { actions: ['favorite'] }),
      empty: buildEmpty,
      firstRender: state.firstRender,
    });
    if (els.count) els.count.textContent = list.length ? `${OP.plural(list.length, 'favorite')}.` : '';
    state.firstRender = false;
  }

  /** Un-favorite: animate the card out, save, then offer Undo. */
  async function unfavorite(id, card) {
    const game = data.find(id);
    if (!game || !game.favorite || card.dataset.removing) return;
    const index = [...els.panels.querySelectorAll('.game-card')].indexOf(card);
    await OP.actions.animateOut(card);
    data.update(id, { favorite: false });
    render();

    const cards = [...els.panels.querySelectorAll('.game-card')];
    const next = cards[Math.min(index, cards.length - 1)];
    const target = next ? next.querySelector('[data-role="favorite"]') : els.panels.querySelector('.empty-action');
    (target || els.panels).focus({ preventScroll: true });

    OP.showToast({
      message: `${game.title} removed from favorites.`,
      actionLabel: 'Undo',
      onAction: () => {
        if (!data.update(id, { favorite: true })) return;
        render();
        OP.announce(`${game.title} added back to favorites`);
        const control = els.panels.querySelector(`.game-card[data-id="${CSS.escape(id)}"] [data-role="favorite"]`);
        (control || els.panels).focus({ preventScroll: true });
      },
    });
  }

  /** The Edit dialog, opened from the details dialog's Edit button. */
  function setupDialog() {
    OP.gameDialog.setup({
      onSaved: (game) => {
        render();
        OP.announce(game.favorite ? `${game.title} updated` : `${game.title} updated. It is no longer a favorite`);
      },
    });
  }

  function init() {
    connect();
    if (!els.panels) return;
    OP.safe('dialog', setupDialog);
    OP.bindCardGrid(els.panels, {
      status: (id, value) => { if (OP.actions.setStatus(id, value)) render(); },
      favorite: (id, card) => unfavorite(id, card),
    });
    render();
    OP.runEntrance();
    OP.on('games', ({ reason }) => {
      render();
      if (reason === 'sync') OP.announce('Your favorites were updated in another tab');
    });
  }

  OP.start(init);
})();
