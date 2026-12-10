/* ==========================================================================
   OmniPlay — settings.js  (settings.html)
   Cover art lookups, desktop sidebar, colour theme + light/dark mode, motion override, and data tools (export, import,
   clear covers, reset). Every change confirms with a toast, which is also
   spoken through the live region. Needs shared.js.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { h, data, igdb, storage, KEYS } = OP;

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
  const MAX_IMPORT_GAMES = 5000;
  const MOTION_LABELS = { system: 'System default', reduce: 'Always reduce', full: 'Never reduce' };
  const MODE_LABELS = { system: 'System default', light: 'Light mode', dark: 'Dark mode' };

  const FILL_LABEL = 'Find missing covers and details';

  const state = {
    importing: false,
  };

  const els = {};

  function connect() {
    els.fillBtn = document.querySelector('#fill-missing-btn');
    els.fillStatus = document.querySelector('#fill-missing-status');
    els.railRadios = [...document.querySelectorAll('input[name="rail"]')];
    els.motionRadios = [...document.querySelectorAll('input[name="motion"]')];
    els.motionSystem = document.querySelector('#motion-system-note');
    els.themeGrid = document.querySelector('#theme-grid');
    els.themeRadios = []; // filled by buildThemeCards()
    els.modeRadios = [...document.querySelectorAll('input[name="mode"]')];
    els.themeSystem = document.querySelector('#theme-system-note');
    els.exportBtn = document.querySelector('#export-btn');
    els.importInput = document.querySelector('#import-file');
    els.importError = document.querySelector('#import-error');
    els.clearCovers = document.querySelector('#clear-covers-btn');
    els.resetBtn = document.querySelector('#reset-btn');
    OP.setFocusFallback(document.querySelector('main'));
  }

  /** Settings toasts replace each other, so arrowing through radios doesn't stack messages. */
  function confirmChange(message, extra = {}) {
    OP.showToast({ message, key: 'settings', duration: 4000, ...extra });
  }

  /* ======================================================================
     COVER ART + GAME DETAILS (from IGDB, no key needed)
     ====================================================================== */
  /** "3 games are missing a cover or details." Kept up to date as games change. */
  function renderFillStatus() {
    if (!els.fillStatus) return;
    const missing = data.all().filter(igdb.needsLookup).length;
    els.fillStatus.textContent = missing
      ? `${OP.plural(missing, 'game is', 'games are')} missing a cover or details.`
      : 'Every game has its cover and details.';
  }

  async function onFillMissing() {
    if (igdb.isBatchRunning()) { OP.announce('Already looking for cover art'); return; } // rapid repeated clicks
    const ids = data.all().filter(igdb.needsLookup).map((g) => g.id);
    if (!ids.length) { confirmChange('Every game already has its cover and details.'); return; }
    // aria-disabled (not disabled) so keyboard focus stays on the button.
    els.fillBtn.setAttribute('aria-disabled', 'true');
    els.fillBtn.textContent = 'Looking…';
    const result = await igdb.fillMissing(ids, { announceSummary: false });
    els.fillBtn.removeAttribute('aria-disabled');
    els.fillBtn.textContent = FILL_LABEL;
    renderFillStatus();
    if (result.error) return; // igdb already showed one clear error toast
    confirmChange(result.found
      ? `Found cover art for ${result.found} of ${OP.plural(result.tried, 'game')}.`
      : `Checked ${OP.plural(result.tried, 'game')}. No new cover art found.`);
  }

  function setupCovers() {
    if (!els.fillBtn) return;
    els.fillBtn.addEventListener('click', onFillMissing);
    renderFillStatus();
  }

  /* ======================================================================
     SIDEBAR + THEME + MOTION
     ====================================================================== */
  function syncRadios() {
    const rail = OP.nav.isRailCollapsed() ? 'collapsed' : 'expanded';
    els.railRadios.forEach((r) => { r.checked = r.value === rail; });
    const family = OP.theme.getFamily();
    els.themeRadios.forEach((r) => { r.checked = r.value === family; });
    const modePref = OP.theme.getPref();
    els.modeRadios.forEach((r) => { r.checked = r.value === modePref; });
    if (els.themeSystem) {
      els.themeSystem.textContent = OP.theme.systemPrefersLight()
        ? 'Your device is currently set to light mode. The sun/moon button in the sidebar switches too.'
        : 'Your device is currently set to dark mode. The sun/moon button in the sidebar switches too.';
    }
    const pref = OP.motion.getPref();
    els.motionRadios.forEach((r) => { r.checked = r.value === pref; });
    if (els.motionSystem) {
      els.motionSystem.textContent = OP.motion.systemPrefersReduced()
        ? 'Your device is currently set to reduce motion.'
        : 'Your device is not currently set to reduce motion.';
    }
  }

  /** One half of a theme card's preview: page colour, a surface tile, an accent dot and "Aa". */
  function previewHalf(id, mode) {
    // The half carries the same two attributes as <html>, so main.css paints it
    // with that combination's own tokens.
    return h('span', { class: 'theme-half', dataset: { theme: id, mode } },
      h('span', { class: 'theme-tile' },
        h('span', { class: 'theme-dot' }),
        h('span', { class: 'theme-aa', text: 'Aa' })));
  }

  /**
   * The theme cards: real radio buttons (visually hidden) inside labels.
   * Because they share one name, the browser handles the keyboard for us:
   * Tab enters the group once, and the arrow keys move AND select.
   */
  function buildThemeCards() {
    if (!els.themeGrid) return;
    const cards = OP.theme.FAMILIES.map(({ id, name }) => {
      const radio = h('input', { type: 'radio', name: 'theme', value: id, class: 'sr-only' });
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        OP.theme.setFamily(id);
        confirmChange(`Theme set to ${name}.`);
      });
      els.themeRadios.push(radio);
      return h('label', { class: 'theme-card' },
        radio,
        h('span', { class: 'theme-preview', 'aria-hidden': 'true' }, previewHalf(id, 'light'), previewHalf(id, 'dark')),
        h('span', { class: 'theme-card-name' }, h('span', { text: name }), OP.icon(OP.ICONS.check, 'theme-card-check')));
    });
    els.themeGrid.replaceChildren(...cards);
  }

  function setupPreferences() {
    buildThemeCards();
    els.railRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        OP.nav.setRailCollapsed(radio.value === 'collapsed');
        confirmChange(radio.value === 'collapsed'
          ? 'Sidebar set to collapsed on wide screens.'
          : 'Sidebar set to expanded on wide screens.');
      });
    });
    els.modeRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        OP.theme.setPref(radio.value);
        confirmChange(`Mode set to ${MODE_LABELS[radio.value]}.`);
      });
    });
    els.motionRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        OP.motion.setPref(radio.value);
        confirmChange(`Motion set to ${MOTION_LABELS[radio.value]}.`);
      });
    });
    OP.on('rail', syncRadios);   // the logo button changes it too
    OP.on('motion', syncRadios); // system setting or another tab
    OP.on('theme', syncRadios);  // sidebar button, device setting or another tab
    syncRadios();
  }

  /* ======================================================================
     DATA TOOLS
     ====================================================================== */
  function exportLibrary() {
    const games = data.snapshot();
    // The profile, theme and mode ride along in the same file. Older files simply don't have them.
    const payload = {
      app: 'OmniPlay', version: 1, exportedAt: new Date().toISOString(), games,
      profile: OP.profile.get(), theme: OP.theme.getFamily(), mode: OP.theme.getPref(),
    };
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `omniplay-library-${stamp}.json`;
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: filename, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      confirmChange(`Exported ${OP.plural(games.length, 'game')}, your profile and your theme to ${filename}.`);
    } catch (_) {
      OP.showToast({ type: 'error', message: "Couldn't create the export file in this browser." });
    }
  }

  /** ['6 games', 'your profile', 'your theme'] -> "6 games, your profile and your theme". Skips empty items. */
  function listText(items) {
    const parts = items.filter(Boolean);
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('');
  }

  function setImportError(message) {
    if (!els.importError || !els.importInput) return;
    els.importError.textContent = message || '';
    els.importError.hidden = !message;
    if (message) {
      els.importInput.setAttribute('aria-invalid', 'true');
      OP.announce(message);
    } else {
      els.importInput.removeAttribute('aria-invalid');
    }
  }

  /**
   * IMPORT VALIDATION (plain words). A file from the outside world can contain
   * anything, so we check it in layers and stop at the first problem:
   *   1. Size: refuse anything over 2 MB (a real library is far smaller).
   *   2. Read it as text, then JSON.parse inside try/catch.
   *   3. Accept either an OmniPlay export ({ games: [...] }) or a bare array.
   *   4. Run every entry through the SAME sanitizeGame() used on page load:
   *      unknown fields are dropped, titles are trimmed to 80 characters,
   *      platforms and status must be from our lists, and covers must be
   *      http(s) links. Old exports with a single "platform" are turned into
   *      a one-item platforms list. Entries without a title are skipped and counted.
   *   5. If the file has a "profile" object (exports made since profiles
   *      were added), clean it with the same sanitizeProfile() used on load.
   *      Older files have no profile, and the current one is left alone.
   *   6. If the file has "theme" and/or "mode" (exports made since colour
   *      themes were added), each is used only if it is one of the known
   *      values. Older files have neither, and the current ones are kept.
   *   7. Show a confirm dialog with the numbers. Nothing changes until "Replace".
   *   8. After replacing, Undo puts the old library (and profile and theme) back.
   * The data only ever reaches the page through textContent, never innerHTML.
   */
  async function onImportFile() {
    const file = els.importInput.files && els.importInput.files[0];
    setImportError('');
    if (!file || state.importing) return;
    state.importing = true;
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        setImportError('That file is larger than 2 MB, so it is not an OmniPlay export. Choose the .json file you exported.');
        return;
      }
      let text;
      try { text = await file.text(); } catch (_) {
        setImportError("That file couldn't be read. Try choosing it again.");
        return;
      }
      let parsed;
      try { parsed = JSON.parse(text); } catch (_) {
        setImportError("That file isn't valid JSON. Choose a .json file you exported from OmniPlay.");
        return;
      }
      const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.games) ? parsed.games : null);
      if (!list) {
        setImportError("That file doesn't contain a list of games. Choose a file you exported from OmniPlay.");
        return;
      }
      if (list.length > MAX_IMPORT_GAMES) {
        setImportError(`That file has more than ${MAX_IMPORT_GAMES.toLocaleString()} games, which is more than OmniPlay can store.`);
        return;
      }
      const clean = data.sanitizeList(list);
      if (!clean.length) {
        setImportError('No usable games were found in that file. Each game needs at least a title.');
        return;
      }
      const skipped = list.length - clean.length;
      const current = data.all().length;
      const hasProfile = Boolean(parsed && !Array.isArray(parsed) && parsed.profile
        && typeof parsed.profile === 'object' && !Array.isArray(parsed.profile));
      const newProfile = hasProfile ? OP.profile.sanitize(parsed.profile) : null;
      const fileTheme = parsed && OP.theme.isFamily(parsed.theme) ? parsed.theme : null;
      const fileMode = parsed && OP.theme.isPref(parsed.mode) ? parsed.mode : null;
      const ok = await OP.confirmDialog({
        title: 'Replace your library?',
        message: `This replaces your ${OP.plural(current, 'game')} with ${OP.plural(clean.length, 'game')} from “${file.name}”.`
          + (skipped ? ` ${OP.plural(skipped, 'entry', 'entries')} couldn't be used and will be skipped.` : '')
          + (newProfile ? ` Your profile will be replaced with “${newProfile.displayName}” from the file.` : '')
          + (fileTheme || fileMode ? ' Your theme will be set from the file too.' : '')
          + ' You can undo this right after.',
        confirmLabel: 'Replace library',
        danger: true,
      });
      if (!ok) { OP.announce('Import cancelled. Your library was not changed'); return; }

      const previous = data.snapshot();
      const previousProfile = OP.profile.get();
      const previousTheme = OP.theme.getFamily();
      const previousMode = OP.theme.getPref();
      if (!data.replaceAll(clean)) return; // the storage error toast already explained
      if (newProfile) OP.profile.replace(newProfile);
      if (fileTheme) OP.theme.setFamily(fileTheme);
      if (fileMode) OP.theme.setPref(fileMode);
      const what = listText([
        OP.plural(clean.length, 'game'),
        newProfile && 'your profile',
        (fileTheme || fileMode) && 'your theme',
      ]);
      confirmChange(`Imported ${what}.${skipped ? ` Skipped ${skipped}.` : ''}`, {
        actionLabel: 'Undo',
        duration: OP.UNDO_MS + 4000,
        onAction: () => {
          data.replaceAll(previous);
          if (newProfile) OP.profile.replace(previousProfile);
          if (fileTheme) OP.theme.setFamily(previousTheme);
          if (fileMode) OP.theme.setPref(previousMode);
          confirmChange('Import undone. Your previous library is back.');
        },
      });
    } finally {
      state.importing = false;
      els.importInput.value = ''; // choosing the same file again still fires "change"
    }
  }

  function clearCovers() {
    // Only covers OmniPlay fetched (IGDB, or old RAWG ones). Links you pasted yourself stay.
    const before = data.all().filter((g) => igdb.isFetchedCover(g.cover)).map((g) => ({ id: g.id, cover: g.cover }));
    const cacheRaw = igdb.readCacheRaw();
    if (!before.length && !cacheRaw) {
      confirmChange('There are no fetched covers to clear.');
      return;
    }
    data.updateMany((g) => (igdb.isFetchedCover(g.cover) ? { cover: '' } : null));
    igdb.clearCache();
    confirmChange(`Cleared ${OP.plural(before.length, 'fetched cover')}. Your games are unchanged.`, {
      actionLabel: 'Undo',
      onAction: () => {
        const map = new Map(before.map((b) => [b.id, b.cover]));
        data.updateMany((g) => (map.has(g.id) && !g.cover ? { cover: map.get(g.id) } : null));
        igdb.restoreCache(cacheRaw);
        confirmChange('Covers restored.');
      },
    });
  }

  async function resetLibrary() {
    const ok = await OP.confirmDialog({
      title: 'Reset to the sample games?',
      message: `This replaces your ${OP.plural(data.all().length, 'game')} with the 6 sample games. You can undo this right after.`,
      confirmLabel: 'Reset library',
      danger: true,
    });
    if (!ok) { OP.announce('Reset cancelled. Your library was not changed'); return; }
    const previous = data.snapshot();
    const previousFlag = storage.get(KEYS.seedCovers);
    if (!data.replaceAll(data.seedGames())) return;
    storage.remove(KEYS.seedCovers);
    confirmChange('Library reset to the 6 sample games.', {
      actionLabel: 'Undo',
      duration: OP.UNDO_MS + 4000,
      onAction: () => {
        data.replaceAll(previous);
        if (previousFlag) storage.set(KEYS.seedCovers, previousFlag);
        confirmChange('Reset undone. Your previous library is back.');
      },
    });
    igdb.maybeAutoFill(); // usually instant: the titles are in the lookup cache
  }

  function setupData() {
    if (els.exportBtn) els.exportBtn.addEventListener('click', exportLibrary);
    if (els.importInput) els.importInput.addEventListener('change', onImportFile);
    if (els.clearCovers) els.clearCovers.addEventListener('click', clearCovers);
    if (els.resetBtn) els.resetBtn.addEventListener('click', resetLibrary);
  }

  function init() {
    connect();
    OP.safe('covers', setupCovers);
    OP.safe('preferences', setupPreferences);
    OP.safe('data tools', setupData);
    OP.runEntrance();
    OP.on('games', ({ reason }) => {
      renderFillStatus(); // a cover may have arrived, or a game was added in another tab
      if (reason === 'sync') OP.announce('Your library was updated in another tab');
    });
  }

  OP.start(init);
})();
