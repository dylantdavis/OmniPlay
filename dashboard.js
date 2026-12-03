/* ==========================================================================
   OmniPlay — dashboard.js  (index.html)
   Stats, quick status filter, platform filter, search and the game grid.
   Needs shared.js loaded first.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { h, data, PLATFORMS } = OP;

  const FILTER_LABELS = { 'all': 'All', 'in-progress': 'In Progress', 'completed': 'Completed' };
  const CARD_ACTIONS = ['favorite', 'edit', 'delete'];

  // One source of truth. render() reads this and nothing else.
  const state = {
    get games() { return data.all(); },
    filter: 'all',      // all | in-progress | completed
    platform: 'all',    // all | one of PLATFORMS
    query: '',
    firstRender: true,
    wasEmpty: false,
  };

  const els = {};
  const counters = {};

  function connect() {
    els.searchForm = document.querySelector('form.search-bar');
    els.searchInput = document.querySelector('#search-input');
    els.searchRow = document.querySelector('div.search-bar');
    els.addBtn = document.querySelector('#add-game-btn');
    els.filterGroup = document.querySelector('#filter-buttons');
    els.filterButtons = els.filterGroup ? [...els.filterGroup.querySelectorAll('button[data-filter]')] : [];
    els.panels = document.querySelector('#game-panels');
    els.summary = document.querySelector('#library-summary');
    counters.total = OP.createCounter(document.querySelector('#total-games p'));
    counters.progress = OP.createCounter(document.querySelector('#in-progress p'));
    counters.done = OP.createCounter(document.querySelector('#total-completed p'));
    OP.setFocusFallback(els.addBtn);
  }

  /* ---------- Render ---------- */
  function visibleGames() {
    const q = state.query.trim().toLowerCase();
    return state.games.filter((g) =>
      (state.filter === 'all' || g.status === state.filter) &&
      (state.platform === 'all' || g.platform === state.platform) &&
      (!q || g.title.toLowerCase().includes(q) || g.platform.toLowerCase().includes(q)));
  }

  function buildEmpty() {
    const libraryEmpty = state.games.length === 0;
    return OP.buildEmptyState(libraryEmpty
      ? { title: 'Your library is empty', text: 'Add your first game to start tracking your progress.', action: { label: 'Add a game', dataAction: 'add' } }
      : { title: 'No games match your filters', text: 'Try a different search, platform or status.', action: { label: 'Clear filters', dataAction: 'clear' } });
  }

  // One sentence under the heading that follows the library, not the filters.
  // It is not a live region: the counters and announce() already report changes,
  // so reading it out too would say the same thing twice.
  function librarySummary() {
    const total = state.games.length;
    if (!total) return 'Your library is empty. Add your first game to get started.';
    return `${OP.plural(total, 'game')} in your library, with ${OP.countByStatus('in-progress')} in progress and ${OP.countByStatus('completed')} completed.`;
  }

  function render(opts = {}) {
    const list = visibleGames();
    OP.renderCards(els.panels, list, {
      build: (game) => OP.buildCard(game, { actions: CARD_ACTIONS }),
      empty: buildEmpty,
      firstRender: state.firstRender,
    });
    OP.setCounter(counters.total, state.games.length);
    OP.setCounter(counters.progress, OP.countByStatus('in-progress'));
    OP.setCounter(counters.done, OP.countByStatus('completed'));
    if (els.summary) els.summary.textContent = librarySummary();

    const total = state.games.length;
    const summary = list.length
      ? `Showing ${list.length} of ${OP.plural(total, 'game')}`
      : (total ? 'No games match your filters' : 'Your library is empty');
    if (opts.announce) {
      OP.announce([typeof opts.announce === 'string' ? opts.announce : '', summary].filter(Boolean).join('. '));
    } else if (!list.length && !state.wasEmpty) {
      OP.announce(summary);
    }
    state.wasEmpty = list.length === 0;
    state.firstRender = false;
  }

  /* ---------- Filters + search ---------- */
  function buildPlatformFilter() {
    if (!els.filterGroup) return;
    const select = h('select', { id: 'platform-filter', class: 'platform-select', 'aria-label': 'Filter by platform' },
      h('option', { value: 'all', text: 'All platforms' }),
      ...PLATFORMS.map((p) => h('option', { value: p, text: p })));
    const row = h('div', { class: 'filter-row' });
    els.filterGroup.before(row);
    row.append(els.filterGroup, select);
    els.platformSelect = select;
    els.filterRow = row;
  }

  function syncFilterUI() {
    els.filterButtons.forEach((button) => {
      const active = button.dataset.filter === state.filter;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('active', active);
    });
    if (els.platformSelect) els.platformSelect.value = state.platform;
  }

  function clearFilters() {
    state.filter = 'all';
    state.platform = 'all';
    state.query = '';
    if (els.searchInput) els.searchInput.value = '';
    syncFilterUI();
    render({ announce: 'Filters cleared' });
    const allButton = els.filterButtons.find((b) => b.dataset.filter === 'all');
    if (allButton) allButton.focus({ preventScroll: true });
  }

  function setupFilters() {
    buildPlatformFilter();
    els.filterButtons.forEach((button) => {
      button.addEventListener('click', () => {
        state.filter = FILTER_LABELS[button.dataset.filter] ? button.dataset.filter : 'all';
        syncFilterUI();
        render({ announce: `${FILTER_LABELS[state.filter]} filter selected` });
      });
    });
    if (els.platformSelect) {
      els.platformSelect.addEventListener('change', () => {
        state.platform = els.platformSelect.value;
        render({ announce: state.platform === 'all' ? 'All platforms' : `${state.platform} games` });
      });
    }
    syncFilterUI();
  }

  function setupSearch() {
    if (!els.searchInput) return;
    const apply = OP.debounce(() => {
      state.query = els.searchInput.value;
      render({ announce: true });
    }, 150);
    els.searchInput.addEventListener('input', apply);
    // With JavaScript the dashboard filters in place. Without it, the form goes to library.html?q=…
    if (els.searchForm) {
      els.searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        state.query = els.searchInput.value;
        render({ announce: true });
      });
    }
  }

  /* ---------- Card events (one delegated listener for the grid) ---------- */
  function setupGrid() {
    OP.bindCardGrid(els.panels, {
      status: (id, value) => { if (OP.actions.setStatus(id, value)) render(); },
      favorite: (id) => { if (OP.actions.toggleFavorite(id)) render(); },
      edit: (id, card, btn) => { const game = data.find(id); if (game) OP.gameDialog.openEdit(game, btn); },
      delete: (id, card) => OP.actions.deleteWithUndo(id, card, { container: els.panels, render, fallback: els.addBtn }),
      empty: (action) => { if (action === 'add') OP.gameDialog.openAdd(els.addBtn); else clearFilters(); },
    });
  }

  function setupDialog() {
    OP.gameDialog.setup({
      onSaved: (game, mode) => {
        render();
        if (mode === 'edit') { OP.announce(`${game.title} updated`); return; }
        const shown = visibleGames().some((g) => g.id === game.id);
        OP.announce(`${game.title} added${shown ? '' : '. It is hidden by your current filters'}`);
      },
    });
    if (els.addBtn) els.addBtn.addEventListener('click', () => OP.gameDialog.openAdd(els.addBtn));
    OP.addRipple(els.addBtn);
  }

  /* ---------- Init ---------- */
  function init() {
    connect();
    OP.safe('filters', setupFilters);
    OP.safe('search', setupSearch);
    OP.safe('dialog', setupDialog);
    OP.safe('grid', setupGrid);
    render();
    OP.runEntrance([els.filterRow]);
    // Another tab changed the data, or a cover arrived in the background.
    OP.on('games', ({ reason }) => {
      render();
      if (reason === 'sync') OP.announce('Your library was updated in another tab');
    });
  }

  OP.start(init);
})();
