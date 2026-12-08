/* ==========================================================================
   OmniPlay — library.js  (library.html)
   The full collection: search, status/platform filters, sort, grid/list view,
   favorite, edit, delete with Undo. Needs shared.js loaded first.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { data, KEYS, STATUS_KEYS, STATUS_INFO, PLATFORMS, storage } = OP;

  const CARD_ACTIONS = ['favorite', 'edit', 'delete'];
  const VIEWS = ['grid', 'list'];
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const byTitle = (a, b) => collator.compare(a.title, b.title);

  const SORTS = {
    'title-asc': { label: 'Title A to Z', compare: byTitle },
    'title-desc': { label: 'Title Z to A', compare: (a, b) => byTitle(b, a) },
    'recent': { label: 'Recently added', compare: (a, b) => b.addedAt - a.addedAt },
    // Sorted by each game's FIRST platform (platforms are stored in PLATFORMS order).
    'platform': { label: 'Platform', compare: (a, b) => (PLATFORMS.indexOf(a.platforms[0]) - PLATFORMS.indexOf(b.platforms[0])) || byTitle(a, b) },
    'status': { label: 'Status', compare: (a, b) => (STATUS_KEYS.indexOf(a.status) - STATUS_KEYS.indexOf(b.status)) || byTitle(a, b) },
  };

  const readView = () => (VIEWS.includes(storage.get(KEYS.view)) ? storage.get(KEYS.view) : 'grid');

  // One source of truth. render() reads this and nothing else.
  const state = {
    get games() { return data.all(); },
    query: '',
    status: 'all',
    platform: 'all',
    sort: 'recent',
    view: readView(),
    firstRender: true,
    wasEmpty: false,
  };

  const els = {};

  function connect() {
    els.searchForm = document.querySelector('form.search-bar');
    els.searchInput = document.querySelector('#search-input');
    els.addBtn = document.querySelector('#add-game-btn');
    els.statusFilter = document.querySelector('#status-filter');
    els.platformFilter = document.querySelector('#platform-filter');
    els.sortSelect = document.querySelector('#sort-select');
    els.viewGroup = document.querySelector('#view-toggle');
    els.viewButtons = els.viewGroup ? [...els.viewGroup.querySelectorAll('button[data-view]')] : [];
    els.count = document.querySelector('#result-count');
    els.panels = document.querySelector('#game-panels');
    OP.setFocusFallback(els.addBtn);
  }

  /* ---------- Render ---------- */
  function visibleGames() {
    const q = state.query.trim().toLowerCase();
    return state.games
      .filter((g) =>
        (state.status === 'all' || g.status === state.status) &&
        OP.onPlatform(g, state.platform) && // ANY of the game's platforms can match
        (!q || g.title.toLowerCase().includes(q) || OP.platformMatches(g, q)))
      .slice() // never sort the shared array in place
      .sort(SORTS[state.sort].compare);
  }

  function filtersActive() {
    return Boolean(state.query.trim()) || state.status !== 'all' || state.platform !== 'all';
  }

  function buildEmpty() {
    return OP.buildEmptyState(state.games.length === 0
      ? { title: 'Your library is empty', text: 'Add your first game, or import a library from the Settings page.', action: { label: 'Add a game', dataAction: 'add' } }
      : { title: 'No games match your filters', text: 'Try a different search, status or platform.', action: { label: 'Clear filters', dataAction: 'clear' } });
  }

  function render(opts = {}) {
    const list = visibleGames();
    els.panels.dataset.view = state.view;
    OP.renderCards(els.panels, list, {
      build: (game) => OP.buildCard(game, { actions: CARD_ACTIONS }),
      empty: buildEmpty,
      firstRender: state.firstRender,
    });

    const total = state.games.length;
    const summary = list.length
      ? `Showing ${list.length} of ${OP.plural(total, 'game')}`
      : (total ? 'No games match your filters' : 'Your library is empty');
    if (els.count) els.count.textContent = list.length ? `${summary}, sorted by ${SORTS[state.sort].label.toLowerCase()}.` : '';
    if (opts.announce) {
      OP.announce([typeof opts.announce === 'string' ? opts.announce : '', summary].filter(Boolean).join('. '));
    } else if (!list.length && !state.wasEmpty) {
      OP.announce(summary);
    }
    state.wasEmpty = list.length === 0;
    state.firstRender = false;
  }

  /* ---------- Controls ---------- */
  function syncControls() {
    if (els.searchInput) els.searchInput.value = state.query;
    if (els.statusFilter) els.statusFilter.value = state.status;
    if (els.platformFilter) els.platformFilter.value = state.platform;
    if (els.sortSelect) els.sortSelect.value = state.sort;
    els.viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  }

  function clearFilters() {
    state.query = '';
    state.status = 'all';
    state.platform = 'all';
    syncControls();
    render({ announce: 'Filters cleared' });
    if (els.searchInput) els.searchInput.focus({ preventScroll: true });
  }

  function setView(view, { save = true, speak = true } = {}) {
    if (!VIEWS.includes(view) || view === state.view) return;
    state.view = view;
    if (save) storage.set(KEYS.view, view);
    syncControls();
    render();
    if (speak) OP.announce(view === 'grid' ? 'Grid view' : 'List view');
  }

  function setupControls() {
    // ?q= comes from the dashboard search form when JavaScript is off there.
    const params = new URLSearchParams(window.location.search);
    const q = (params.get('q') || '').slice(0, 80);
    if (q) state.query = q;

    if (els.searchInput) {
      const apply = OP.debounce(() => { state.query = els.searchInput.value; render({ announce: true }); }, 150);
      els.searchInput.addEventListener('input', apply);
    }
    if (els.searchForm) {
      els.searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        state.query = els.searchInput ? els.searchInput.value : '';
        render({ announce: true });
      });
    }
    if (els.statusFilter) {
      els.statusFilter.addEventListener('change', () => {
        state.status = els.statusFilter.value === 'all' || STATUS_INFO[els.statusFilter.value] ? els.statusFilter.value : 'all';
        render({ announce: state.status === 'all' ? 'All statuses' : `${STATUS_INFO[state.status].label} games` });
      });
    }
    if (els.platformFilter) {
      els.platformFilter.addEventListener('change', () => {
        state.platform = els.platformFilter.value;
        render({ announce: state.platform === 'all' ? 'All platforms' : `${state.platform} games` });
      });
    }
    if (els.sortSelect) {
      els.sortSelect.addEventListener('change', () => {
        state.sort = SORTS[els.sortSelect.value] ? els.sortSelect.value : 'recent';
        render({ announce: `Sorted by ${SORTS[state.sort].label}` });
      });
    }
    els.viewButtons.forEach((button) => {
      button.addEventListener('click', () => setView(button.dataset.view));
    });
    syncControls();
  }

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

  function init() {
    connect();
    if (!els.panels) return;
    OP.safe('controls', setupControls);
    OP.safe('dialog', setupDialog);
    OP.safe('grid', setupGrid);
    render({ announce: filtersActive() ? true : '' });
    OP.runEntrance();
    OP.on('games', ({ reason }) => {
      render();
      if (reason === 'sync') OP.announce('Your library was updated in another tab');
    });
    // Another tab switched grid/list: follow it quietly.
    OP.on('view', () => setView(readView(), { save: false, speak: false }));
  }

  OP.start(init);
})();
