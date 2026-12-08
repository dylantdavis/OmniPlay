/* ==========================================================================
   OmniPlay — settings.js  (settings.html)
   RAWG key, desktop sidebar, colour theme, motion override, and data tools (export, import,
   clear covers, reset). Every change confirms with a toast, which is also
   spoken through the live region. Needs shared.js.
   ========================================================================== */
(() => {
  'use strict';
  const OP = window.OmniPlay;
  if (!OP) return;
  const { h, data, rawg, storage, KEYS } = OP;

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
  const MAX_IMPORT_GAMES = 5000;
  const MOTION_LABELS = { system: 'System default', reduce: 'Always reduce', full: 'Never reduce' };
  const THEME_LABELS = { system: 'System default', light: 'Light mode', dark: 'Dark mode' };

  const state = {
    savingKey: false,
    importing: false,
    keyVisible: false,
  };

  const els = {};

  function connect() {
    els.keyForm = document.querySelector('#rawg-form');
    els.keyInput = document.querySelector('#rawg-key');
    els.keyToggle = document.querySelector('#rawg-key-toggle');
    els.keyClear = document.querySelector('#rawg-key-clear');
    els.keySave = els.keyForm ? els.keyForm.querySelector('button[type="submit"]') : null;
    els.keyStatus = document.querySelector('#rawg-key-status');
    els.keyError = document.querySelector('#rawg-key-error');
    els.fetchMissing = document.querySelector('#rawg-fetch-missing');
    els.railRadios = [...document.querySelectorAll('input[name="rail"]')];
    els.motionRadios = [...document.querySelectorAll('input[name="motion"]')];
    els.motionSystem = document.querySelector('#motion-system-note');
    els.themeRadios = [...document.querySelectorAll('input[name="theme"]')];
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
     RAWG KEY
     ====================================================================== */
  function setKeyError(message) {
    if (!els.keyInput || !els.keyError) return;
    els.keyError.textContent = message || '';
    els.keyError.hidden = !message;
    if (message) els.keyInput.setAttribute('aria-invalid', 'true');
    else els.keyInput.removeAttribute('aria-invalid');
  }

  function renderKeyStatus() {
    const has = rawg.hasKey();
    if (els.keyStatus) {
      els.keyStatus.textContent = has
        ? 'A key is saved in this browser. Covers are looked up automatically.'
        : 'No key saved. OmniPlay works without one: use cover links or the initials tiles.';
    }
    if (els.keyClear) els.keyClear.hidden = !has;
    if (els.fetchMissing) els.fetchMissing.hidden = !has;
  }

  function setKeyVisible(visible) {
    state.keyVisible = visible;
    els.keyInput.type = visible ? 'text' : 'password';
    els.keyToggle.textContent = visible ? 'Hide key' : 'Show key';
    els.keyToggle.setAttribute('aria-pressed', String(visible));
  }

  async function onKeySubmit(e) {
    e.preventDefault();
    if (state.savingKey) return; // rapid repeated clicks
    const value = els.keyInput.value.trim();
    if (!value) {
      setKeyError('Paste your RAWG API key first. To remove a saved key, use Clear key.');
      els.keyInput.focus();
      return;
    }
    if (!rawg.looksLikeKey(value)) {
      setKeyError("That doesn't look like a RAWG key. Keys are a long run of letters and numbers with no spaces.");
      els.keyInput.focus();
      return;
    }
    setKeyError('');
    state.savingKey = true;
    els.keySave.setAttribute('aria-disabled', 'true');
    els.keySave.textContent = 'Checking…';
    OP.announce('Checking your key with RAWG…');

    // One real request tells us if RAWG accepts the key before we store it.
    const check = await rawg.testKey(value);

    state.savingKey = false;
    els.keySave.removeAttribute('aria-disabled');
    els.keySave.textContent = 'Save key';

    if (!check.ok && check.error === 'auth') {
      setKeyError("RAWG didn't accept this key. Check that you copied the whole key from your RAWG account.");
      els.keyInput.focus();
      OP.announce("RAWG didn't accept this key");
      return;
    }
    if (!rawg.saveKey(value)) {
      OP.showToast({ type: 'error', message: "Couldn't save the key. This browser is blocking or out of storage." });
      return;
    }
    setKeyVisible(false);
    renderKeyStatus();
    const why = {
      offline: 'You seem to be offline.',
      rate: "RAWG's request limit has been reached.",
      timeout: 'RAWG took too long to answer.',
    }[check.error] || 'RAWG could not be reached.';
    confirmChange(check.ok
      ? 'RAWG key saved and working.'
      : `RAWG key saved, but it couldn't be checked right now. ${why}`);
    rawg.maybeFetchSeedCovers();
  }

  function onKeyClear() {
    rawg.clearKey();
    els.keyInput.value = '';
    setKeyError('');
    renderKeyStatus();
    confirmChange('RAWG key removed. Covers you already have are kept.');
    els.keyInput.focus();
  }

  async function onFetchMissing() {
    if (rawg.isBatchRunning()) { OP.announce('Already looking for cover art'); return; }
    const ids = data.all().filter((g) => !g.cover).map((g) => g.id);
    if (!ids.length) { confirmChange('Every game already has a cover.'); return; }
    els.fetchMissing.setAttribute('aria-disabled', 'true');
    els.fetchMissing.textContent = 'Looking…';
    const result = await rawg.fetchMissing(ids, { announceSummary: false });
    els.fetchMissing.removeAttribute('aria-disabled');
    els.fetchMissing.textContent = 'Find missing covers';
    if (result.error) return; // rawg already showed one clear error toast
    confirmChange(result.found
      ? `Found cover art for ${result.found} of ${OP.plural(result.tried, 'game')}.`
      : 'No new cover art found.');
  }

  function setupKey() {
    if (!els.keyForm || !els.keyInput) return;
    els.keyInput.value = rawg.getKey();
    setKeyVisible(false);
    renderKeyStatus();
    els.keyForm.addEventListener('submit', onKeySubmit);
    els.keyInput.addEventListener('input', () => setKeyError(''));
    if (els.keyToggle) {
      els.keyToggle.addEventListener('click', () => {
        setKeyVisible(!state.keyVisible);
        OP.announce(state.keyVisible ? 'Key shown' : 'Key hidden');
      });
    }
    if (els.keyClear) els.keyClear.addEventListener('click', onKeyClear);
    if (els.fetchMissing) els.fetchMissing.addEventListener('click', onFetchMissing);
    // Saved or cleared in another tab.
    OP.on('rawgKey', () => {
      renderKeyStatus();
      if (document.activeElement !== els.keyInput) els.keyInput.value = rawg.getKey();
    });
  }

  /* ======================================================================
     SIDEBAR + THEME + MOTION
     ====================================================================== */
  function syncRadios() {
    const rail = OP.nav.isRailCollapsed() ? 'collapsed' : 'expanded';
    els.railRadios.forEach((r) => { r.checked = r.value === rail; });
    const themePref = OP.theme.getPref();
    els.themeRadios.forEach((r) => { r.checked = r.value === themePref; });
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

  function setupPreferences() {
    els.railRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        OP.nav.setRailCollapsed(radio.value === 'collapsed');
        confirmChange(radio.value === 'collapsed'
          ? 'Sidebar set to collapsed on wide screens.'
          : 'Sidebar set to expanded on wide screens.');
      });
    });
    els.themeRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        OP.theme.setPref(radio.value);
        confirmChange(`Theme set to ${THEME_LABELS[radio.value]}.`);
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
    const payload = { app: 'OmniPlay', version: 1, exportedAt: new Date().toISOString(), games };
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
      confirmChange(`Exported ${OP.plural(games.length, 'game')} to ${filename}.`);
    } catch (_) {
      OP.showToast({ type: 'error', message: "Couldn't create the export file in this browser." });
    }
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
   *   5. Show a confirm dialog with the numbers. Nothing changes until "Replace".
   *   6. After replacing, Undo puts the old library back.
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
      const ok = await OP.confirmDialog({
        title: 'Replace your library?',
        message: `This replaces your ${OP.plural(current, 'game')} with ${OP.plural(clean.length, 'game')} from “${file.name}”.`
          + (skipped ? ` ${OP.plural(skipped, 'entry', 'entries')} couldn't be used and will be skipped.` : '')
          + ' You can undo this right after.',
        confirmLabel: 'Replace library',
        danger: true,
      });
      if (!ok) { OP.announce('Import cancelled. Your library was not changed'); return; }

      const previous = data.snapshot();
      if (!data.replaceAll(clean)) return; // the storage error toast already explained
      confirmChange(`Imported ${OP.plural(clean.length, 'game')}.${skipped ? ` Skipped ${skipped}.` : ''}`, {
        actionLabel: 'Undo',
        duration: OP.UNDO_MS + 4000,
        onAction: () => {
          data.replaceAll(previous);
          confirmChange('Import undone. Your previous library is back.');
        },
      });
    } finally {
      state.importing = false;
      els.importInput.value = ''; // choosing the same file again still fires "change"
    }
  }

  function clearCovers() {
    const before = data.all().filter((g) => g.rawgId).map((g) => ({ id: g.id, cover: g.cover, rawgId: g.rawgId }));
    const cacheRaw = storage.get(KEYS.rawgCache);
    if (!before.length && !cacheRaw) {
      confirmChange('There are no saved RAWG covers to clear.');
      return;
    }
    // Only covers that came from RAWG; links you pasted yourself stay.
    data.updateMany((g) => (g.rawgId ? { cover: '', rawgId: null } : null));
    rawg.clearCache();
    confirmChange(`Cleared ${OP.plural(before.length, 'saved cover')}. Your games are unchanged.`, {
      actionLabel: 'Undo',
      onAction: () => {
        const map = new Map(before.map((b) => [b.id, b]));
        data.updateMany((g) => (map.has(g.id) && !g.cover ? { cover: map.get(g.id).cover, rawgId: map.get(g.id).rawgId } : null));
        rawg.restoreCache(cacheRaw);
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
    rawg.maybeFetchSeedCovers(); // usually instant: the titles are in the lookup cache
  }

  function setupData() {
    if (els.exportBtn) els.exportBtn.addEventListener('click', exportLibrary);
    if (els.importInput) els.importInput.addEventListener('change', onImportFile);
    if (els.clearCovers) els.clearCovers.addEventListener('click', clearCovers);
    if (els.resetBtn) els.resetBtn.addEventListener('click', resetLibrary);
  }

  function init() {
    connect();
    OP.safe('key', setupKey);
    OP.safe('preferences', setupPreferences);
    OP.safe('data tools', setupData);
    OP.runEntrance();
    OP.on('games', ({ reason }) => {
      if (reason === 'sync') OP.announce('Your library was updated in another tab');
    });
  }

  OP.start(init);
})();
