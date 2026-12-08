/* ==========================================================================
   OmniPlay — progress.js  (progress.html)
   Summary counters, a library completion bar, a per-platform bar chart (with
   the same data as a table), and a "Currently playing" list. Needs shared.js.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { h, data, PLATFORMS } = OP;

  const state = {
    get games() { return data.all(); },
    showTable: false,
    firstRender: true,
  };

  const els = {};
  const counters = {};

  function connect() {
    els.content = document.querySelector('#progress-content');
    els.empty = document.querySelector('#progress-empty');
    els.bar = document.querySelector('#completion-bar');
    els.barText = document.querySelector('#completion-text');
    els.chart = document.querySelector('#platform-chart');
    els.tableWrap = document.querySelector('#platform-table-wrap');
    els.tableBody = document.querySelector('#platform-table-body');
    els.tableToggle = document.querySelector('#table-toggle');
    els.playing = document.querySelector('#playing-list');
    counters.total = OP.createCounter(document.querySelector('#total-games p'));
    counters.percent = OP.createCounter(document.querySelector('#completion-rate p'), { suffix: '%' });
    counters.backlog = OP.createCounter(document.querySelector('#backlog-count p'));
    counters.progress = OP.createCounter(document.querySelector('#in-progress p'));
    counters.ongoing = OP.createCounter(document.querySelector('#ongoing-count p'));
    counters.done = OP.createCounter(document.querySelector('#total-completed p'));
    OP.setFocusFallback(els.playing);
  }

  /* ---------- Numbers ---------- */
  function summary() {
    const total = state.games.length;
    const done = OP.countByStatus('completed');
    const ongoing = OP.countByStatus('ongoing');
    // Ongoing games (online multiplayer, live-service) have no ending, so they
    // can never be "completed". Leaving them out of the bottom of the fraction
    // means they don't drag the percentage down forever.
    //   completion % = completed ÷ (total − ongoing)
    // If every game is ongoing, there is nothing to divide by, so we show 0%.
    const completable = total - ongoing;
    return {
      total,
      done,
      ongoing,
      completable,
      percent: completable ? Math.round((done / completable) * 100) : 0,
      backlog: OP.countByStatus('backlog'),
      progress: OP.countByStatus('in-progress'),
    };
  }

  // A cross-platform game is counted once under EACH of its platforms, so the
  // rows can add up to more than the library total (the page says so too).
  function byPlatform() {
    return PLATFORMS
      .map((platform) => {
        const games = state.games.filter((g) => g.platforms.includes(platform));
        return {
          platform,
          total: games.length,
          done: games.filter((g) => g.status === 'completed').length,
          ongoing: games.filter((g) => g.status === 'ongoing').length,
        };
      })
      .filter((row) => row.total > 0)
      .sort((a, b) => b.total - a.total || PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));
  }

  /* ---------- Pieces ---------- */
  function renderCompletion(s) {
    if (!els.bar) return;
    // A real <progress>: screen readers announce its value as a percentage.
    els.bar.max = Math.max(s.completable, 1);
    els.bar.value = s.done;
    if (!els.barText) return;
    if (!s.total) { els.barText.textContent = 'No games yet.'; return; }
    const main = s.completable
      ? `${s.done} of ${OP.plural(s.completable, 'game')} completed (${s.percent}%).`
      : 'Nothing to complete yet.';
    // The note only appears when it matters, so it stays short.
    const note = s.ongoing
      ? ` ${OP.plural(s.ongoing, 'ongoing game')} ${s.ongoing === 1 ? "isn't" : "aren't"} counted, because ${s.ongoing === 1 ? 'it has' : 'they have'} no ending.`
      : '';
    els.barText.textContent = main + note;
  }

  function renderChart(rows) {
    if (!els.chart) return;
    const max = Math.max(1, ...rows.map((r) => r.total));
    const fills = [];
    // The chart is aria-hidden (the table below carries the same data for screen
    // readers), but every bar still has a visible label and number, so colour
    // and length are never the only signal.
    els.chart.replaceChildren(...rows.map((row) => {
      const fill = h('span', { class: 'bar-fill' });
      fill.style.width = `${(row.total / max) * 100}%`;
      fills.push(fill);
      return h('li', { class: 'bar-row' },
        h('span', { class: 'bar-label', text: row.platform }),
        h('span', { class: 'bar-track' }, fill),
        h('span', { class: 'bar-value', text: `${OP.plural(row.total, 'game')} · ${row.done} done${row.ongoing ? ` · ${row.ongoing} ongoing` : ''}` }));
    }));
    if (state.firstRender) {
      fills.forEach((fill, i) => OP.animate(fill, [
        { transform: 'scaleX(0)' }, { transform: 'scaleX(1)' },
      ], { duration: 650, delay: 350 + i * 70, easing: 'cubic-bezier(.2,.8,.2,1)' }));
    }
  }

  function renderTable(rows) {
    if (!els.tableBody) return;
    els.tableBody.replaceChildren(...rows.map((row) => h('tr', {},
      h('th', { scope: 'row', text: row.platform }),
      h('td', { text: String(row.total) }),
      h('td', { text: String(row.ongoing) }),
      h('td', { text: String(row.done) }))));
  }

  function applyTableVisibility() {
    if (els.tableWrap) els.tableWrap.classList.toggle('is-visible', state.showTable);
    if (els.chart) els.chart.hidden = state.showTable;
    if (els.tableToggle) els.tableToggle.setAttribute('aria-pressed', String(state.showTable));
  }

  function renderPlaying() {
    if (!els.playing) return;
    // In Progress games first, then Ongoing ones. Ongoing games are being played
    // too, but they have no ending, so they get no "Mark completed" button.
    const playing = [
      ...state.games.filter((g) => g.status === 'in-progress'),
      ...state.games.filter((g) => g.status === 'ongoing'),
    ];
    if (!playing.length) {
      els.playing.replaceChildren(h('li', { class: 'playing-empty' },
        h('p', { text: 'Nothing in progress right now. Open your Library and set a game to In Progress or Ongoing.' }),
        h('a', { class: 'btn btn-secondary empty-action', href: 'library.html', text: 'Go to your Library' })));
      return;
    }
    els.playing.replaceChildren(...playing.map((game) => {
      const thumb = h('span', { class: 'playing-thumb', 'aria-hidden': 'true' });
      if (game.cover) {
        const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: game.cover });
        img.addEventListener('error', () => img.remove(), { once: true });
        thumb.append(img);
      }
      return h('li', { class: 'playing-item', dataset: { id: game.id } },
        thumb,
        h('span', { class: 'playing-text' },
          h('span', { class: 'playing-title', text: game.title }),
          h('span', { class: 'playing-platform', text: OP.platformText(game) })),
        game.status === 'ongoing' ? ongoingBadge() : completeButton(game));
    }));
  }

  // Visible text comes first in the accessible name ("Mark completed: Elden Ring"),
  // so voice-control users can say what they see.
  function completeButton(game) {
    return h('button', { type: 'button', class: 'btn btn-primary', dataset: { action: 'complete' } },
      'Mark completed', h('span', { class: 'sr-only', text: `: ${game.title}` }));
  }

  // Shown instead of the button: the icon AND the word, so it isn't colour alone.
  // Screen readers hear "Status: Ongoing" after the title and platform.
  function ongoingBadge() {
    const info = OP.STATUS_INFO.ongoing;
    return h('span', { class: 'status-badge status-ongoing playing-badge' },
      h('span', { class: 'sr-only', text: 'Status: ' }),
      h('span', { 'aria-hidden': 'true', text: info.icon }), ` ${info.label}`);
  }

  /* ---------- One render for the whole page ---------- */
  function render() {
    const s = summary();
    const hasGames = s.total > 0;
    if (els.content) els.content.hidden = !hasGames;
    if (els.empty) els.empty.hidden = hasGames;

    OP.setCounter(counters.total, s.total);
    OP.setCounter(counters.percent, s.percent);
    OP.setCounter(counters.backlog, s.backlog);
    OP.setCounter(counters.progress, s.progress);
    OP.setCounter(counters.ongoing, s.ongoing);
    OP.setCounter(counters.done, s.done);

    const rows = byPlatform();
    renderCompletion(s);
    renderChart(rows);
    renderTable(rows);
    applyTableVisibility();
    renderPlaying();
    state.firstRender = false;
  }

  /* ---------- Actions ---------- */
  async function markCompleted(item) {
    const id = item.dataset.id;
    const game = data.find(id);
    if (!game || item.dataset.removing) return;
    const index = [...els.playing.querySelectorAll('[data-action="complete"]')].indexOf(item.querySelector('[data-action="complete"]'));
    const rect = item.getBoundingClientRect(); // measured before it fades away
    await OP.actions.animateOut(item);
    // data.update (not actions.setStatus) so only the toast below speaks, not two messages.
    if (!data.update(id, { status: 'completed' })) { render(); return; }
    render();
    OP.celebrate(rect);

    // Move focus to the next "Mark completed" button. Ongoing rows have no
    // button, so we only look at the buttons; if none are left, fall back to
    // the empty-state link, then to the list itself.
    const buttons = [...els.playing.querySelectorAll('[data-action="complete"]')];
    const target = buttons[Math.min(index, buttons.length - 1)] || els.playing.querySelector('.empty-action');
    (target || els.playing).focus({ preventScroll: true });

    OP.showToast({
      message: `${game.title} marked completed.`,
      actionLabel: 'Undo',
      onAction: () => {
        if (!data.update(id, { status: 'in-progress' })) return;
        render();
        OP.announce(`${game.title} is back in progress`);
        const control = els.playing.querySelector(`.playing-item[data-id="${CSS.escape(id)}"] [data-action="complete"]`);
        (control || els.playing).focus({ preventScroll: true });
      },
    });
  }

  function setupEvents() {
    if (els.playing) {
      els.playing.setAttribute('tabindex', '-1');
      els.playing.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action="complete"]');
        if (!btn || btn.disabled) return;
        const item = btn.closest('.playing-item');
        if (item) markCompleted(item);
      });
    }
    if (els.tableToggle) {
      els.tableToggle.addEventListener('click', () => {
        state.showTable = !state.showTable;
        applyTableVisibility();
        OP.announce(state.showTable ? 'Showing the platform data as a table' : 'Showing the platform chart');
      });
    }
  }

  function init() {
    connect();
    setupEvents();
    render();
    OP.runEntrance();
    OP.on('games', ({ reason }) => {
      render();
      if (reason === 'sync') OP.announce('Your progress was updated from another tab');
    });
  }

  OP.start(init);
})();
