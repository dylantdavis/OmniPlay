/* ==========================================================================
   OmniPlay — dashboard.js  (index.html)
   Stats, the "What should I play?" picker, quick status filter, platform
   filter, search and the game grid.
   Needs shared.js loaded first.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { h, data, PLATFORMS, STATUS_INFO } = OP;

  const FILTER_LABELS = { 'all': 'All', 'in-progress': 'In Progress', 'ongoing': 'Ongoing', 'completed': 'Completed' };
  const CARD_ACTIONS = ['favorite', 'edit', 'delete'];

  // One source of truth. render() reads this and nothing else.
  const state = {
    get games() { return data.all(); },
    filter: 'all',      // all | in-progress | ongoing | completed
    platform: 'all',    // all | one of PLATFORMS
    query: '',
    firstRender: true,
    wasEmpty: false,
    // "What should I play?" picker.
    //   phase: idle     -> nothing shown yet
    //          shuffling -> titles are flicking past (the animation owns the title text)
    //          picked   -> a game is chosen; Start playing / Pick again are offered
    //          started  -> the pick was moved to In Progress
    //          empty    -> no Backlog games to pick from
    picker: { phase: 'idle', id: null, lastId: null },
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
    els.pickerBtn = document.querySelector('#picker-btn');
    els.pickerNote = document.querySelector('#picker-note');
    els.pickerResult = document.querySelector('#picker-result');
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
      OP.onPlatform(g, state.platform) && // ANY of the game's platforms can match
      (!q || g.title.toLowerCase().includes(q) || OP.platformMatches(g, q)));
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
    // "ongoing" only joins the sentence when there is at least one, to keep it short.
    const ongoing = OP.countByStatus('ongoing');
    const parts = [`${OP.countByStatus('in-progress')} in progress`];
    if (ongoing) parts.push(`${ongoing} ongoing`);
    parts.push(`${OP.countByStatus('completed')} completed`);
    const list = parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ');
    return `${OP.plural(total, 'game')} in your library, with ${list}.`;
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
    renderPicker();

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

  /* ---------- "What should I play?" picker ----------
     The result box is built ONCE and then only updated. If it were rebuilt on
     every pick, the "Pick again" button would be replaced and keyboard focus
     would fall back to the top of the page.                                 */
  const SHUFFLE_STEPS = 12;

  const backlogGames = () => state.games.filter((g) => g.status === 'backlog');

  function buildPicker() {
    if (!els.pickerResult) return;
    els.pickTitle = h('h3', { class: 'picker-title' });
    els.pickMeta = h('p', { class: 'picker-meta' });
    els.pickMessage = h('p', { class: 'picker-message' });
    els.pickStart = h('button', { type: 'button', class: 'btn btn-primary', dataset: { pick: 'start' }, text: 'Start playing' });
    els.pickAgain = h('button', { type: 'button', class: 'btn btn-secondary', dataset: { pick: 'again' }, text: 'Pick again' });
    els.pickAdd = h('button', { type: 'button', class: 'btn btn-primary', dataset: { pick: 'add' }, text: 'Add a game' });
    els.pickActions = h('div', { class: 'picker-actions' }, els.pickStart, els.pickAgain, els.pickAdd);
    els.pickerResult.append(els.pickTitle, els.pickMeta, els.pickMessage, els.pickActions);
  }

  /** Mirror state.picker into the result box. Called from render(). */
  function renderPicker() {
    if (!els.pickerResult || !els.pickTitle) return;
    const picker = state.picker;
    const backlog = backlogGames();

    if (els.pickerNote) {
      els.pickerNote.textContent = backlog.length > 1
        ? `OmniPlay will pick one of your ${backlog.length} Backlog games at random.`
        : backlog.length === 1
          ? 'You have 1 Backlog game, so OmniPlay will suggest that one.'
          : 'OmniPlay picks a random game from your Backlog when you have one.';
    }

    // While shuffling, the animation is changing the title, so leave it alone.
    if (picker.phase === 'shuffling') return;

    // The library changed under us (another tab, a delete, an edit): drop a
    // stale pick, and leave the "empty" message once there is something to pick.
    const game = picker.id ? data.find(picker.id) : null;
    if (picker.phase === 'picked' && (!game || game.status !== 'backlog')) picker.phase = 'idle';
    if (picker.phase === 'started' && !game) picker.phase = 'idle';
    if (picker.phase === 'empty' && backlog.length) picker.phase = 'idle';

    const phase = picker.phase;
    els.pickerResult.hidden = phase === 'idle';
    els.pickerResult.dataset.phase = phase;
    els.pickerResult.removeAttribute('aria-busy');
    setBusy(false);

    if (phase === 'picked' || phase === 'started') {
      els.pickTitle.textContent = game.title;
      const status = STATUS_INFO[game.status];
      els.pickMeta.textContent = `${OP.platformText(game)} · ${status.icon} ${status.label}`;
      els.pickMessage.textContent = phase === 'started' ? `Have fun! ${game.title} is now In Progress.` : '';
    } else if (phase === 'empty') {
      els.pickTitle.textContent = 'Your Backlog is empty';
      els.pickMeta.textContent = '';
      els.pickMessage.textContent = emptyMessage();
    }
    els.pickMeta.hidden = !els.pickMeta.textContent;
    els.pickMessage.hidden = !els.pickMessage.textContent;
    els.pickStart.hidden = phase !== 'picked';
    els.pickAgain.hidden = phase !== 'picked';
    els.pickAdd.hidden = phase !== 'empty';
  }

  function emptyMessage() {
    return state.games.length
      ? "Nice work, everything is already in progress or finished! Add a new game and I'll pick from it next time."
      : "Your library is empty. Add a game and I'll pick one for you.";
  }

  /**
   * aria-disabled (not disabled) keeps the button focusable while it is busy,
   * so a keyboard user's focus doesn't get thrown back to the page.
   */
  function setBusy(busy) {
    [els.pickerBtn, els.pickAgain, els.pickStart].forEach((btn) => {
      if (!btn) return;
      if (busy) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
    });
  }

  /** Random Backlog game, avoiding the last pick when there is another choice. */
  function chooseGame(backlog) {
    const pool = backlog.length > 1 ? backlog.filter((g) => g.id !== state.picker.lastId) : backlog;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /**
   * The "slot machine" effect: show a different Backlog title on each tick,
   * sliding it in from above. Ticks start fast and slow down, like a wheel
   * running out of spin. Each tick waits for OmniPlay.animate() to finish.
   * The ticks are movement only, so with reduced motion we skip them and just
   * reveal the pick (animate() would skip pure movement anyway).
   */
  async function shuffleThrough(titles) {
    if (OP.motion.isReduced() || titles.length < 2) return;
    let previous = '';
    for (let i = 0; i < SHUFFLE_STEPS; i += 1) {
      let next = titles[Math.floor(Math.random() * titles.length)];
      if (next === previous) next = titles[(titles.indexOf(next) + 1) % titles.length];
      previous = next;
      els.pickTitle.textContent = next;
      const progress = i / (SHUFFLE_STEPS - 1);   // 0 -> 1
      const duration = 45 + 130 * progress * progress; // 45ms -> 175ms, slowing down
      await OP.animate(els.pickTitle, [
        { transform: 'translateY(-0.5em)' },
        { transform: 'none' },
      ], { duration, easing: 'ease-out' });
    }
  }

  async function pickGame() {
    const picker = state.picker;
    if (picker.phase === 'shuffling') return; // ignore rapid repeat clicks
    const backlog = backlogGames();

    if (!backlog.length) {
      picker.phase = 'empty';
      picker.id = null;
      renderPicker();
      OP.announce(`Your Backlog is empty. ${emptyMessage()}`);
      return;
    }

    picker.phase = 'shuffling';
    els.pickerResult.hidden = false;
    els.pickerResult.dataset.phase = 'shuffling';
    els.pickerResult.setAttribute('aria-busy', 'true'); // screen readers wait for the final title
    els.pickMeta.hidden = true;
    els.pickMessage.hidden = true;
    els.pickAdd.hidden = true;
    setBusy(true);

    await shuffleThrough(backlog.map((g) => g.title));

    // The library may have changed during the shuffle, so choose from it as it is NOW.
    const game = chooseGame(backlogGames());
    picker.phase = game ? 'picked' : 'empty';
    picker.id = game ? game.id : null;
    picker.lastId = picker.id;
    renderPicker();

    // The final reveal: a small pop (a plain fade with reduced motion).
    OP.animate(els.pickerResult, [
      { opacity: 0, transform: 'scale(0.97)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 260 });

    OP.announce(game
      ? `How about ${game.title}, on ${OP.platformWords(game)}? Choose Start playing or Pick again.`
      : `Your Backlog is empty. ${emptyMessage()}`);
  }

  function startPlaying() {
    const picker = state.picker;
    if (picker.phase !== 'picked') return; // a second click after it already started
    // setStatus() announces "<title> marked In Progress…" itself, so no extra announce here.
    if (!OP.actions.setStatus(picker.id, 'in-progress')) return;
    picker.phase = 'started';
    render();
    // The Start / Pick again buttons just disappeared, so give focus a sensible home.
    if (els.pickerBtn) els.pickerBtn.focus({ preventScroll: true });
  }

  function setupPicker() {
    if (!els.pickerBtn || !els.pickerResult) return;
    buildPicker();
    els.pickerBtn.addEventListener('click', pickGame);
    // One listener for the result's buttons (event delegation).
    els.pickActions.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-pick]');
      if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
      if (btn.dataset.pick === 'start') startPlaying();
      else if (btn.dataset.pick === 'again') pickGame();
      else if (btn.dataset.pick === 'add') OP.gameDialog.openAdd(btn);
    });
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
    OP.safe('picker', setupPicker);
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
