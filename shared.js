/* ==========================================================================
   OmniPlay — shared.js
   Loaded on EVERY page, before that page's own script:

     <script src="shared.js" defer></script>
     <script src="library.js" defer></script>

   Deferred scripts run in the order they appear, after the HTML is parsed,
   so by the time a page script runs, window.OmniPlay already exists.

   Why one global (window.OmniPlay) instead of zero?
   Plain <script> files can only talk to each other through window. ES modules
   (type="module") would avoid globals entirely, BUT browsers refuse to load
   modules from file:// pages, so the site would break when you double-click
   index.html. One frozen namespace is the smallest safe compromise.

   Table of contents
     1. Constants
     2. Small helpers (DOM builder, storage, misc)
     3. Event bus (how modules tell pages "something changed")
     4. Motion (the ONE place that decides reduced motion) + colour theme
     5. Connect + announcer
     6. Toasts
     7. Game data (load, migrate, save, cross-tab sync)
     7b. Profile (local profile data; Firebase can replace it later)
     8. IGDB client (cover art + game details, through the OmniPlay Cloudflare Worker)
     9. Navigation (logo toggle, drawer, rail, focus trap, swipe)
    10. Cards (build, FLIP render, counters, tilt, card actions, celebration)
    11. Dialogs (Add/Edit game, game details, confirm, Edit profile) + profile menu
    12. Page helpers (entrance, ripple, global keys)
    13. Start + public API
   ========================================================================== */
(() => {
  'use strict';

  /* ======================================================================
     1. CONSTANTS
     ====================================================================== */
  const KEYS = Object.freeze({
    games: 'omniplay.games.v1',
    gamesBackup: 'omniplay.games.backup.v1', // copy of unreadable data, never overwritten silently
    rail: 'omniplay.rail.v1',
    igdbCache: 'omniplay.igdbCache.v1',
    similarCache: 'omniplay.similarCache.v1', // "More like this" lists, by IGDB id, kept 7 days
    seedCovers: 'omniplay.seedCovers.v1',
    motion: 'omniplay.motion.v1',
    theme: 'omniplay.theme.v1', // colour family: midnight, arcade, forest, ocean, sunset, contrast
    mode: 'omniplay.mode.v1',   // light/dark choice: system, light or dark
    view: 'omniplay.view.v1',
    profile: 'omniplay.profile.v1',
  });
  // Cover art used to come from RAWG, with the user's own API key. Everything
  // now comes from IGDB, so these old keys are deleted on start-up: there is no
  // reason to keep someone's API key sitting in their browser.
  const LEGACY_KEYS = Object.freeze(['omniplay.rawgKey.v1', 'omniplay.rawgCache.v1']);

  const DESKTOP_QUERY = '(min-width: 800px)';
  const UNDO_MS = 6000;

  // A game has one OR MORE of these (game.platforms is an array, kept in this order).
  const PLATFORMS = Object.freeze(['PC', 'PlayStation', 'Xbox', 'Switch', 'Mobile', 'Other']);
  // The order here is the order used by every status <select> and by "Sort by Status".
  // "ongoing" is for games with no ending (online multiplayer, live-service games).
  // Old saves never used it, so nothing needs migrating: sanitizeGame() simply
  // accepts it now because it is in this list.
  const STATUS_KEYS = Object.freeze(['backlog', 'in-progress', 'ongoing', 'completed']);
  // Every status gets an icon AND a word, so colour is never the only signal.
  const STATUS_INFO = Object.freeze({
    'backlog': { label: 'Backlog', icon: '○' },
    'in-progress': { label: 'In Progress', icon: '◐' },
    'ongoing': { label: 'Ongoing', icon: '∞' },
    'completed': { label: 'Completed', icon: '✓' },
  });

  /* Avatar colours for the profile. Each one is built from existing CSS
     variables in main.css ([data-avatar="mint"] and so on), so it follows the
     light and dark themes. The name is always shown next to the swatch, so
     colour is never the only way to tell them apart. */
  const AVATAR_COLORS = Object.freeze([
    Object.freeze({ key: 'mint', label: 'Mint' }),
    Object.freeze({ key: 'amber', label: 'Amber' }),
    Object.freeze({ key: 'slate', label: 'Slate' }),
    Object.freeze({ key: 'forest', label: 'Forest' }),
    Object.freeze({ key: 'coral', label: 'Coral' }),
    Object.freeze({ key: 'ink', label: 'Ink' }),
  ]);

  const SEED_GAMES = Object.freeze([
    { title: 'Elden Ring', platforms: ['PC', 'PlayStation', 'Xbox'], status: 'in-progress' },
    { title: 'God of War Ragnarök', platforms: ['PlayStation'], status: 'completed' },
    { title: 'Halo Infinite', platforms: ['Xbox', 'PC'], status: 'backlog' },
    { title: 'Zelda: Tears of the Kingdom', platforms: ['Switch'], status: 'in-progress' },
    { title: 'Genshin Impact', platforms: ['Mobile', 'PC', 'PlayStation'], status: 'backlog' },
    { title: 'Hades', platforms: ['PC', 'Switch'], status: 'completed' },
  ]);

  // Small 24x24 stroke icons. Each value is one SVG path "d" string.
  const ICONS = Object.freeze({
    'dashboard': 'M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z',
    'main library': 'M4 19V5h4v14z M10 19V5h4v14z M16.5 18.5L13.6 5.5l3.9-.9 2.9 13z',
    'favorites': 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
    'progress': 'M4 20v-6 M10 20V4 M16 20v-9 M21 20H3',
    'settings': 'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M16 5v4 M8 15v4',
    'about': 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 11v5 M12 7.5v.5',
    'fallback': 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
    'close': 'M6 6l12 12 M18 6L6 18',
    'star': 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
    'edit': 'M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4',
    'moon': 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
    'check': 'M5 12.5l4.5 4.5L19 7',
    'cloud': 'M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.2 4.4 4.4 0 0 0 7 18z',
    'sun': 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  });

  /* ======================================================================
     2. SMALL HELPERS
     ====================================================================== */

  /** Run one step. If it throws, the rest of the app still starts. */
  function safe(label, fn) {
    try { return fn(); } catch (err) { console.error(`[OmniPlay] "${label}" failed:`, err); return undefined; }
  }

  /** Tiny element builder. Strings become text nodes, so user or API data is never parsed as HTML. */
  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
    return node;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function icon(pathData, className) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData);
    svg.append(path);
    return svg;
  }

  const uid = () =>
    (window.crypto && typeof window.crypto.randomUUID === 'function')
      ? window.crypto.randomUUID()
      : `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  function debounce(fn, wait) {
    let timer = 0;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** localStorage that never throws. Returns null / false when blocked or full. */
  const storage = {
    get(key) {
      try { return window.localStorage.getItem(key); } catch (_) { return null; }
    },
    set(key, value) {
      try { window.localStorage.setItem(key, value); return true; } catch (_) { return false; }
    },
    remove(key) {
      try { window.localStorage.removeItem(key); return true; } catch (_) { return false; }
    },
  };

  function isValidCover(url) {
    if (!url || typeof url !== 'string' || url.length > 2048) return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_) {
      return false;
    }
  }

  function isHttpsUrl(url) {
    return isValidCover(url) && url.startsWith('https:');
  }

  function hashString(text) {
    let total = 0;
    for (const ch of text) total = (total * 31 + ch.codePointAt(0)) >>> 0;
    return total;
  }

  function initials(title) {
    const words = title.split(/\s+/).filter(Boolean).slice(0, 2);
    return words.map((w) => Array.from(w)[0]).join('').toUpperCase() || '?';
  }

  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  /* ----- Platform helpers (a game can be on several platforms) ----- */

  /** "PC · PlayStation · Xbox" — the short visual form used on cards. */
  const platformText = (game) => game.platforms.join(' · ');

  /**
   * "PC, PlayStation or Xbox" — the spoken form, for announcements.
   * Intl.ListFormat puts the commas and "or" in the right places; the
   * fallback just joins with commas if a browser doesn't have it.
   */
  function platformWords(game, type = 'disjunction') {
    try { return new Intl.ListFormat('en', { style: 'long', type }).format(game.platforms); }
    catch (_) { return game.platforms.join(', '); }
  }

  const isCrossPlatform = (game) => game.platforms.length > 1;

  /** Filters: a game matches when ANY of its platforms is the chosen one. */
  const onPlatform = (game, platform) => platform === 'all' || game.platforms.includes(platform);

  /** Search: does any platform name contain the (lower-case) query? */
  const platformMatches = (game, q) => game.platforms.some((p) => p.toLowerCase().includes(q));

  /* ======================================================================
     3. EVENT BUS
     Modules emit, pages listen. Events used:
       'games'     { reason: 'sync' | 'update' | 'replace' }  data changed outside the page's own code
       'coverBatch' { running }                               a batch IGDB lookup started / ended
       'motion'    { pref, reduced }                          reduced-motion setting resolved
       'theme'     { pref, mode, family }                     theme or light/dark mode resolved
       'rail'      { collapsed }                              desktop sidebar changed
       'view'      {}                                         library grid/list changed in another tab
       'profile'   { reason: 'save' | 'sync' | 'replace' }    the local profile changed
     ====================================================================== */
  const listeners = new Map();
  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  }
  function emit(event, detail = {}) {
    const set = listeners.get(event);
    if (set) set.forEach((fn) => safe(`listener for ${event}`, () => fn(detail)));
  }

  /* ======================================================================
     4. MOTION
     Every animation goes through animate(), and animate() asks motion.isReduced().
     The Settings page can override the system setting:
       'system' -> follow prefers-reduced-motion
       'reduce' -> always reduce
       'full'   -> never reduce
     The resolved answer is ALSO written to <html data-motion="reduce|full"> so
     the CSS can follow the same decision (see the appended CSS block).
     ====================================================================== */
  const motion = (() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const PREFS = ['system', 'reduce', 'full'];
    let reduced = query.matches;

    function getPref() {
      const value = storage.get(KEYS.motion);
      return PREFS.includes(value) ? value : 'system';
    }

    function apply() {
      const pref = getPref();
      reduced = pref === 'reduce' || (pref === 'system' && query.matches);
      document.documentElement.dataset.motion = reduced ? 'reduce' : 'full';
      emit('motion', { pref, reduced });
    }

    function setPref(value) {
      if (!PREFS.includes(value)) return false;
      const ok = storage.set(KEYS.motion, value);
      apply();
      return ok;
    }

    if (typeof query.addEventListener === 'function') query.addEventListener('change', apply);
    apply(); // set data-motion as early as possible

    return {
      isReduced: () => reduced,
      systemPrefersReduced: () => query.matches,
      getPref,
      setPref,
      apply,
    };
  })();

  /* ----------------------------------------------------------------------
     COLOUR THEME + LIGHT/DARK MODE — two separate settings that combine.
       family (omniplay.theme.v1): which colour family, e.g. 'forest'
       mode   (omniplay.mode.v1):  'system' follows the device
                                   (prefers-color-scheme), or 'light' / 'dark'
     They are written to <html data-theme="forest" data-mode="dark">, and
     main.css has one block of colour tokens per combination.
     A tiny inline script in each page's <head> sets both BEFORE the first
     paint (this deferred file runs too late for that), so nobody sees a flash
     of the wrong colours. This module takes over from there.

     Saved preferences from before colour families existed: back then
     omniplay.theme.v1 held the light/dark choice. migrate() moves that value
     to omniplay.mode.v1 and picks Midnight, the palette they were using.
     ---------------------------------------------------------------------- */
  const theme = (() => {
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const PREFS = ['system', 'light', 'dark'];
    const FAMILIES = Object.freeze([
      Object.freeze({ id: 'midnight', name: 'Midnight' }),
      Object.freeze({ id: 'arcade', name: 'Arcade' }),
      Object.freeze({ id: 'forest', name: 'Forest' }),
      Object.freeze({ id: 'ocean', name: 'Ocean' }),
      Object.freeze({ id: 'sunset', name: 'Sunset' }),
      Object.freeze({ id: 'contrast', name: 'High Contrast' }),
    ]);
    const FAMILY_IDS = FAMILIES.map((f) => f.id);
    const FADE_MS = 300; // a little longer than the 250ms CSS fade
    let current = 'dark';
    let family = 'midnight';
    let applied = false; // the first apply() only takes over from the <head> script: no fade
    let fadeTimer = 0;

    function migrate() {
      const old = storage.get(KEYS.theme);
      if (!PREFS.includes(old)) return;
      if (!PREFS.includes(storage.get(KEYS.mode))) storage.set(KEYS.mode, old);
      storage.set(KEYS.theme, 'midnight');
    }

    function getPref() {
      const value = storage.get(KEYS.mode);
      if (PREFS.includes(value)) return value;
      const old = storage.get(KEYS.theme); // storage was full during migrate()
      return PREFS.includes(old) ? old : 'system';
    }

    function getFamily() {
      const value = storage.get(KEYS.theme);
      return FAMILY_IDS.includes(value) ? value : 'midnight';
    }

    /** Fade the colours for a moment, unless motion is reduced. */
    function fade() {
      if (motion.isReduced()) return;
      const root = document.documentElement;
      root.classList.add('theme-fade');
      clearTimeout(fadeTimer);
      fadeTimer = setTimeout(() => root.classList.remove('theme-fade'), FADE_MS);
    }

    function apply() {
      const pref = getPref();
      const nextMode = pref === 'system' ? (query.matches ? 'light' : 'dark') : pref;
      const nextFamily = getFamily();
      const root = document.documentElement;
      const changed = root.dataset.mode !== nextMode || root.dataset.theme !== nextFamily;
      if (changed && applied) fade();
      current = nextMode;
      family = nextFamily;
      root.dataset.mode = current;
      root.dataset.theme = family;
      applied = true;
      emit('theme', { pref, mode: current, family });
    }

    function setPref(value) {
      if (!PREFS.includes(value)) return false;
      const ok = storage.set(KEYS.mode, value);
      apply();
      return ok;
    }

    function setFamily(value) {
      if (!FAMILY_IDS.includes(value)) return false;
      const ok = storage.set(KEYS.theme, value);
      apply();
      return ok;
    }

    const nameOf = (id) => (FAMILIES.find((f) => f.id === id) || FAMILIES[0]).name;

    if (typeof query.addEventListener === 'function') query.addEventListener('change', apply);
    migrate();
    apply();

    return {
      FAMILIES,
      get: () => current,          // the mode showing now: 'light' | 'dark'
      getFamily: () => family,     // the colour family showing now
      nameOf,
      isPref: (value) => PREFS.includes(value),
      isFamily: (value) => FAMILY_IDS.includes(value),
      systemPrefersLight: () => query.matches,
      getPref,
      setPref,
      setFamily,
      // The sidebar button flips the mode only, never the family:
      // Forest dark becomes Forest light.
      toggle: () => setPref(current === 'light' ? 'dark' : 'light'),
      apply,
    };
  })();

  function fadeOnly(keyframes) {
    if (!Array.isArray(keyframes)) return null;
    const frames = keyframes.map((f) => ('opacity' in f ? { opacity: f.opacity } : null));
    return frames.some(Boolean) && frames.every(Boolean) ? frames : null;
  }

  /**
   * animate(el, keyframes, options) -> Promise that ALWAYS resolves.
   * Default fill is "backwards": the element is only held at the first keyframe
   * while waiting for its delay, and returns to its normal CSS afterwards. That
   * means a failed animation can never leave something stuck invisible.
   */
  function animate(el, keyframes, options = {}) {
    if (!el || typeof el.animate !== 'function') return Promise.resolve();
    let frames = keyframes;
    let opts = { fill: 'backwards', easing: 'ease-out', ...options };
    if (motion.isReduced()) {
      frames = fadeOnly(keyframes);
      if (!frames) return Promise.resolve(); // pure movement: skip it
      opts = { ...opts, delay: 0, duration: Math.min(opts.duration || 150, 120) };
    }
    try {
      const anim = el.animate(frames, opts);
      // Browsers pause animations in background tabs, so "finished" might not
      // settle for a long time. A timer backstop keeps actions like delete moving.
      const total = (Number(opts.delay) || 0) + (Number(opts.duration) || 0) + 150;
      const backstop = new Promise((resolve) => setTimeout(resolve, total));
      return Promise.race([anim.finished.then(() => undefined, () => undefined), backstop]);
    } catch (_) {
      return Promise.resolve();
    }
  }

  /* ======================================================================
     5. CONNECT + ANNOUNCER
     ====================================================================== */
  const els = {};
  let focusFallbackEl = null;

  const SELECTORS = {
    sidebar: '.sidebar',
    logo: '.sidebar .logo',
    nav: '#site-nav, .sidebar .navbar',
    profile: '.profile-btn',
    main: 'main',
    footer: 'footer',
    scrim: '.scrim',
    live: '#live-region',
    toasts: '#toast-region',
    skip: '.skip-link',
  };

  function connect() {
    for (const [key, selector] of Object.entries(SELECTORS)) {
      els[key] = document.querySelector(selector);
    }
    // Create small utility elements if the HTML does not have them yet.
    if (!els.live) {
      els.live = h('div', { id: 'live-region', class: 'sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
      document.body.append(els.live);
    }
    if (!els.toasts) {
      els.toasts = h('div', { id: 'toast-region', class: 'toast-region' });
      document.body.append(els.toasts);
    }
    if (!els.scrim) {
      els.scrim = h('div', { class: 'scrim', 'aria-hidden': 'true' });
      document.body.append(els.scrim);
    }
    if (els.main) {
      if (!els.main.id) els.main.id = 'main-content';
      if (!els.main.hasAttribute('tabindex')) els.main.setAttribute('tabindex', '-1');
    }
    if (!els.skip && els.main) {
      els.skip = h('a', { class: 'skip-link', href: `#${els.main.id}`, text: 'Skip to main content' });
      document.body.prepend(els.skip);
    }
    watchLogoImage();
  }

  /** If the swirl logo can't load, show the SVG play-button mark instead. */
  function watchLogoImage() {
    const img = document.querySelector('.sidebar .logo-img');
    if (!img) return;
    const useFallback = () => { const btn = img.closest('.logo'); if (btn) btn.classList.add('logo--fallback'); };
    // This script is deferred, so the image may have failed before we got here:
    // "complete" with no width means it already broke. Otherwise, wait for an error.
    if (img.complete && img.naturalWidth === 0) useFallback();
    else img.addEventListener('error', useFallback, { once: true });
  }

  /** Where focus goes when the thing that had it disappears (a toast, a card…). */
  function setFocusFallback(el) { focusFallbackEl = el || null; }
  function focusFallback() {
    // While a dialog hosts the toasts (see hostOverlays), the page behind it
    // is inert and can't take focus, so focus stays inside that dialog.
    const hosted = overlayHost && overlayHost.fallback ? overlayHost.fallback() : null;
    if (hosted && hosted.isConnected) { hosted.focus({ preventScroll: true }); return; }
    const target = (focusFallbackEl && focusFallbackEl.isConnected) ? focusFallbackEl : els.main;
    if (target) target.focus({ preventScroll: true });
  }

  /* ---------- Toasts and announcements inside a modal dialog ----------
     showModal() makes everything OUTSIDE the dialog inert: it can't be
     clicked, and screen readers stop reading it. The toast region and the
     live region normally sit at the end of <body>, so an Undo toast shown
     while a dialog is open would be unclickable, and announcements might be
     silent. A dialog that shows toasts therefore borrows both regions while
     it is open (hostOverlays(dialog, fallback)) and gives them back when it
     closes (hostOverlays(null)). The toast region is position: fixed, so it
     still appears in the same corner of the screen.
     fallback() returns the element that gets focus when a focused toast
     closes, because the usual fallback (<main>) is inert at that moment.   */
  let overlayHost = null;   // { container, fallback } while a dialog has borrowed them
  let overlayHome = null;   // where the regions live normally: { parent, next }

  function hostOverlays(container, fallback = null) {
    const regions = [els.live, els.toasts].filter(Boolean);
    if (!regions.length) return;
    if (!overlayHome) overlayHome = { parent: regions[0].parentNode, next: regions[regions.length - 1].nextSibling };
    if (container) {
      overlayHost = { container, fallback };
      container.append(...regions);
      return;
    }
    overlayHost = null;
    const { parent, next } = overlayHome;
    if (!parent || !parent.isConnected) { document.body.append(...regions); return; }
    // insertBefore(node, null) appends, so a missing "next" is fine.
    regions.forEach((el) => parent.insertBefore(el, next && next.parentNode === parent ? next : null));
  }

  /* ---------- Screen reader announcer ----------
     One polite live region. Messages are queued for 350ms and joined, so rapid
     actions produce one calm announcement instead of a flood.                 */
  let announceQueue = [];
  let announceTimer = 0;
  let announceToggle = false;

  function announce(message) {
    if (!message || !els.live) return;
    if (announceQueue[announceQueue.length - 1] !== message) announceQueue.push(message);
    clearTimeout(announceTimer);
    announceTimer = setTimeout(flushAnnouncements, 350);
  }

  function flushAnnouncements() {
    const text = announceQueue
      .slice(-3)
      .map((m) => (/[.!?…]$/.test(m) ? m : `${m}.`))
      .join(' ');
    announceQueue = [];
    // Alternating a non-breaking space makes identical messages announce again.
    announceToggle = !announceToggle;
    els.live.textContent = text + (announceToggle ? '' : ' ');
  }

  /* ======================================================================
     6. TOASTS
     Info toasts are spoken through the ONE live region above (a toast that is
     inserted into the page is not reliably read by every screen reader).
     Error toasts use role="alert", which screen readers read immediately.
     ====================================================================== */
  function showToast({
    message, type = 'info', actionLabel = '', onAction = null, duration = UNDO_MS, key = '', speak = true,
  }) {
    if (!els.toasts || !message) return null;
    let remaining = duration;
    let startedAt = 0;
    let timer = 0;
    let closed = false;

    // A toast with the same key replaces the old one (e.g. repeated settings changes).
    if (key) {
      els.toasts.querySelectorAll('.toast').forEach((t) => {
        if (t.dataset.key === key && t.closeToast) t.closeToast({ quiet: true });
      });
    }

    const isError = type === 'error';
    const toast = h('div', {
      class: `toast ${isError ? 'toast-error' : 'toast-info'}`,
      role: isError ? 'alert' : null,
      dataset: key ? { key } : undefined,
    }, h('span', { class: 'toast-msg', text: message }));

    const close = ({ quiet = false } = {}) => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      const hadFocus = toast.contains(document.activeElement);
      if (hadFocus && !quiet) focusFallback();
      animate(toast, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px)' }],
        { duration: 180, fill: 'forwards' }).then(() => toast.remove());
    };
    toast.closeToast = close;

    // The timer pauses while the pointer is over the toast or focus is inside it.
    const resume = () => {
      if (closed) return;
      clearTimeout(timer);
      startedAt = Date.now();
      timer = setTimeout(close, Math.max(remaining, 1000));
    };
    const pause = () => {
      clearTimeout(timer);
      remaining -= Date.now() - startedAt;
    };

    if (actionLabel) {
      const action = h('button', { type: 'button', class: 'toast-action', text: actionLabel });
      let used = false; // rapid double-clicks on Undo run it once
      toast.runAction = () => {
        if (used) return;
        used = true;
        close();
        if (onAction) onAction();
      };
      action.addEventListener('click', toast.runAction);
      toast.append(action);
    }
    const dismiss = h('button', { type: 'button', class: 'toast-dismiss', 'aria-label': 'Dismiss notification' },
      icon(ICONS.close, 'btn-icon'));
    dismiss.addEventListener('click', () => close());
    toast.append(dismiss);

    toast.addEventListener('mouseenter', pause);
    toast.addEventListener('mouseleave', resume);
    toast.addEventListener('focusin', pause);
    toast.addEventListener('focusout', (e) => { if (!toast.contains(e.relatedTarget)) resume(); });
    toast.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });

    // Keep at most three on screen.
    const existing = els.toasts.querySelectorAll('.toast');
    if (existing.length >= 3 && existing[0].closeToast) existing[0].closeToast({ quiet: true });

    els.toasts.append(toast);
    animate(toast, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 220 });
    resume();

    if (!isError && speak) {
      announce(actionLabel === 'Undo' ? `${message} To undo, press Control or Command plus Z` : message);
    }
    return toast;
  }

  /* ======================================================================
     7. GAME DATA
     Every page reads and writes the SAME list through this module.

     DATA MIGRATION (plain words):
     Older saves only had { id, title, platform, status, cover }. Newer code
     also wants favorite and addedAt, and replaced the single
     platform with a platforms ARRAY. Instead of a risky one-time
     "upgrade script", EVERY load runs each game through sanitizeGame(), which
     fills in anything missing with a safe default:
       favorite  -> false,
       addedAt   -> a made-up timestamp that keeps the saved order
                    (old saves were newest-first, so index 0 gets the newest),
       platforms -> built from the old platform: 'PC' becomes ['PC'],
       igdbId -> null, releaseDate -> '', summary -> '',
       developers / publishers / genres -> [] (IGDB details, filled in later).
     Unknown fields are dropped, which is how the retired "rawgId" disappears
     from old saves. (Old RAWG cover LINKS are kept until IGDB replaces them.)
     The same function cleans imported files, so old exports still work.
     If the cleaned list differs from what was stored, we save it back once.
     Nothing the user typed is thrown away.
     ====================================================================== */
  const data = (() => {
    let games = [];
    let warnedSave = false;

    /**
     * Turn whatever was saved into a clean platforms array:
     *   { platforms: ['Xbox', 'PC'] } -> ['PC', 'Xbox']  (sorted into PLATFORMS order)
     *   { platform: 'Switch' }        -> ['Switch']      (old saves / old exports)
     *   { platform: 'Cross Platform' } -> ['Other']      (that option no longer exists,
     *                                                     and we can't know which platforms it meant)
     *   unknown names                 -> 'Other', so a game is never left with none.
     * Duplicates are removed. An empty or missing list becomes ['Other'].
     */
    function sanitizePlatforms(raw) {
      let list = [];
      if (Array.isArray(raw.platforms)) list = raw.platforms;
      else if (raw.platform !== undefined && raw.platform !== null) list = [raw.platform];
      const known = new Set(list.slice(0, 20).map((p) => (PLATFORMS.includes(p) ? p : 'Other')));
      const clean = PLATFORMS.filter((p) => known.has(p));
      return clean.length ? clean : ['Other'];
    }

    /** A short list of names: strings only, trimmed, no duplicates, at most 10 of 80 characters. */
    function cleanNameList(list) {
      if (!Array.isArray(list)) return [];
      const out = [];
      list.slice(0, 30).forEach((item) => {
        if (typeof item !== 'string') return;
        const name = item.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80);
        if (name && !out.includes(name) && out.length < 10) out.push(name);
      });
      return out;
    }

    /** "2022-02-25", "2022-02" or "2022", and nothing else. */
    const cleanReleaseDate = (value) => (typeof value === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(value) ? value : '');

    /** Keep paragraph breaks (\n) but drop other control characters. */
    const cleanSummary = (value) => (typeof value === 'string'
      ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim().slice(0, 2000)
      : '');

    function sanitizeGame(raw, index = 0, now = Date.now()) {
      if (!raw || typeof raw !== 'object') return null;
      const title = typeof raw.title === 'string'
        ? raw.title.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80)
        : '';
      if (!title) return null;
      const cover = isValidCover(raw.cover) ? raw.cover : '';
      return {
        id: typeof raw.id === 'string' && raw.id && raw.id.length <= 64 ? raw.id : uid(),
        title,
        platforms: sanitizePlatforms(raw),
        status: STATUS_KEYS.includes(raw.status) ? raw.status : 'backlog',
        cover,
        favorite: raw.favorite === true,
        addedAt: Number.isFinite(raw.addedAt) && raw.addedAt > 0 ? raw.addedAt : now - index,
        igdbId: Number.isSafeInteger(raw.igdbId) && raw.igdbId > 0 ? raw.igdbId : null,
        releaseDate: cleanReleaseDate(raw.releaseDate),
        developers: cleanNameList(raw.developers),
        publishers: cleanNameList(raw.publishers),
        genres: cleanNameList(raw.genres),
        summary: cleanSummary(raw.summary),
      };
    }

    /** Clean a whole list. Duplicate ids are dropped (same rule as before). */
    function sanitizeList(list) {
      if (!Array.isArray(list)) return [];
      const seen = new Set();
      const now = Date.now();
      const out = [];
      list.forEach((raw, i) => {
        const game = sanitizeGame(raw, i, now);
        if (!game || seen.has(game.id)) return;
        seen.add(game.id);
        out.push(game);
      });
      return out;
    }

    function seedGames() {
      const now = Date.now();
      return SEED_GAMES.map((g, i) => sanitizeGame({ ...g, id: uid(), addedAt: now - i }, i, now));
    }

    function readStored() {
      const raw = storage.get(KEYS.games);
      if (raw === null) return { status: 'empty' };
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return { status: 'ok', raw, list: sanitizeList(parsed) };
      } catch (_) { /* handled below */ }
      return { status: 'corrupt', raw };
    }

    function persist() {
      const ok = storage.set(KEYS.games, JSON.stringify(games));
      if (!ok && !warnedSave) {
        warnedSave = true; // the app keeps working in memory; tell the user once per page
        showToast({
          type: 'error',
          message: "Couldn't save to this browser. Your changes will be lost when you close the page.",
          duration: 10000,
        });
      }
      return ok;
    }

    /** Returns { firstRun, recovered }. */
    function load() {
      const result = readStored();
      if (result.status === 'ok') {
        games = result.list;
        if (JSON.stringify(games) !== result.raw) persist(); // migration: save the upgraded shape once
        return { firstRun: false, recovered: false };
      }
      if (result.status === 'corrupt') {
        // Keep the unreadable text so nothing is lost, then start fresh.
        storage.set(KEYS.gamesBackup, result.raw);
        games = seedGames();
        persist();
        return { firstRun: false, recovered: true };
      }
      games = seedGames();
      persist(); // saved right away so every page (and tab) sees the same ids
      return { firstRun: true, recovered: false };
    }

    /* CROSS-TAB SYNC (plain words):
       The browser fires a "storage" event in every OTHER tab of this site when
       localStorage changes. We re-read the list and tell the page to re-render.
       The tab that made the change does not get the event, so nothing loops. */
    function syncFromStorage() {
      const result = readStored();
      if (result.status !== 'ok') return; // cleared or broken elsewhere: keep what we have
      games = result.list;
      emit('games', { reason: 'sync' });
    }

    const all = () => games;
    const find = (id) => games.find((g) => g.id === id) || null;

    function add(fields) {
      const game = sanitizeGame({ ...fields, id: uid(), addedAt: Date.now(), favorite: fields.favorite === true });
      if (!game) return null;
      games.unshift(game);
      persist();
      return game;
    }

    /** notify: true when the change did NOT come from the page's own code (e.g. a cover arrived). */
    function update(id, fields, { notify = false } = {}) {
      const game = find(id);
      if (!game) return null;
      const next = sanitizeGame({ ...game, ...fields, id: game.id, addedAt: game.addedAt });
      if (!next) return null;
      Object.assign(game, next);
      persist();
      if (notify) emit('games', { reason: 'update', id });
      return game;
    }

    function remove(id) {
      const index = games.findIndex((g) => g.id === id);
      if (index < 0) return null;
      const [game] = games.splice(index, 1);
      persist();
      return { game, index };
    }

    function insert(game, index) {
      if (!game || find(game.id)) return false;
      games.splice(Math.min(Math.max(index, 0), games.length), 0, game);
      persist();
      return true;
    }

    function replaceAll(list) {
      games = sanitizeList(list);
      const ok = persist();
      emit('games', { reason: 'replace' });
      return ok;
    }

    /** Change many games at once with ONE save. fn(game) returns the fields to change, or null. */
    function updateMany(fn) {
      let changed = 0;
      games.forEach((game) => {
        const fields = fn(game);
        if (!fields) return;
        const next = sanitizeGame({ ...game, ...fields, id: game.id, addedAt: game.addedAt });
        if (next) { Object.assign(game, next); changed += 1; }
      });
      if (changed) { persist(); emit('games', { reason: 'replace' }); }
      return changed;
    }

    const snapshot = () => games.map((g) => ({ ...g }));

    return {
      cleanNameList, cleanReleaseDate, cleanSummary,
      load, all, find, add, update, remove, insert, replaceAll, updateMany,
      snapshot, sanitizeList, seedGames, syncFromStorage,
    };
  })();

  /* ======================================================================
     7b. PROFILE (local, one per browser)
     Stored under omniplay.profile.v1 as
       { displayName, avatarColor, favoritePlatform, bio }.
     Like games, every load goes through sanitizeProfile(), so a missing,
     broken or old value just falls back to the defaults below.

     ONE DOOR IN, ONE DOOR OUT: the menu and the Edit dialog only ever call
     profile.get(), profile.save() and listen for the 'profile' event. A future
     Firebase account can replace the inside of this module (load from the
     account instead of localStorage) without touching any of the UI code.
     ====================================================================== */
  const PROFILE_LIMITS = Object.freeze({ displayName: 30, bio: 120 });

  const profile = (() => {
    const DEFAULTS = Object.freeze({ displayName: 'Player', avatarColor: 'mint', favoritePlatform: '', bio: '' });
    const COLOR_KEYS = AVATAR_COLORS.map((c) => c.key);
    let current = { ...DEFAULTS };
    let warnedSave = false;

    /** One line of plain text: no control characters, single spaces, trimmed, cut to max. */
    const cleanLine = (value, max) => (typeof value === 'string'
      ? value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
      : '');

    function sanitizeProfile(raw) {
      const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      return {
        displayName: cleanLine(src.displayName, PROFILE_LIMITS.displayName) || DEFAULTS.displayName,
        avatarColor: COLOR_KEYS.includes(src.avatarColor) ? src.avatarColor : DEFAULTS.avatarColor,
        favoritePlatform: PLATFORMS.includes(src.favoritePlatform) ? src.favoritePlatform : '',
        bio: cleanLine(src.bio, PROFILE_LIMITS.bio),
      };
    }

    function readStored() {
      const raw = storage.get(KEYS.profile);
      if (raw === null) return { ...DEFAULTS };
      try { return sanitizeProfile(JSON.parse(raw)); } catch (_) { return { ...DEFAULTS }; } // bad JSON
    }

    function persist() {
      const ok = storage.set(KEYS.profile, JSON.stringify(current));
      if (!ok && !warnedSave) {
        warnedSave = true;
        showToast({
          type: 'error',
          message: "Couldn't save your profile in this browser. It will reset when you close the page.",
          duration: 10000,
        });
      }
      return ok;
    }

    function load() { current = readStored(); }

    /** A copy, so nobody can change the profile without going through save(). */
    const get = () => ({ ...current });

    function save(fields) {
      current = sanitizeProfile({ ...current, ...fields });
      const ok = persist();
      emit('profile', { reason: 'save' });
      return { ok, profile: get() };
    }

    /** Import / undo: replace the whole profile (missing fields fall back to defaults). */
    function replace(raw) {
      current = sanitizeProfile(raw);
      const ok = persist();
      emit('profile', { reason: 'replace' });
      return ok;
    }

    /** Another tab saved a profile (see setupStorageSync). */
    function syncFromStorage() {
      current = readStored();
      emit('profile', { reason: 'sync' });
    }

    /**
     * Placeholder for "Sign in to sync across devices". Firebase Google
     * sign-in will go here later (for example signInWithPopup with a
     * GoogleAuthProvider), then load() can read the account's profile.
     * Until then it always reports "not available yet".
     */
    const signIn = () => Promise.resolve({ ok: false, reason: 'unavailable' });

    return { load, get, save, replace, sanitizeProfile, syncFromStorage, signIn, isSignedIn: () => false };
  })();

  /** "Ada Lovelace" -> "AL", "Player" -> "P". Reuses the same rule as cover tiles. */
  const profileInitials = (name) => initials(name || 'Player');

  /**
   * One avatar circle. Used by the sidebar button, the menu and the Edit
   * dialog's preview, so they always look the same. It is decorative
   * (aria-hidden); the name is always given in text nearby.
   */
  function buildAvatar(p, className = '') {
    return h('span', {
      class: `avatar ${className}`.trim(),
      'aria-hidden': 'true',
      dataset: { avatar: p.avatarColor },
      text: profileInitials(p.displayName),
    });
  }

  function paintAvatar(el, p) {
    if (!el) return;
    el.dataset.avatar = p.avatarColor;
    el.textContent = profileInitials(p.displayName);
  }

  /* ======================================================================
     8. IGDB CLIENT (cover art + game details)
     Everything OmniPlay knows about a game beyond what you typed (cover,
     release date, developers, publishers, genres, summary) comes from IGDB.
     IGDB needs a secret token, which must never be in a web page. So the
     browser asks OUR Cloudflare Worker, and the Worker asks IGDB:

       browser --?search=Hades--> Worker --(secret token)--> IGDB
       browser --?similar=1942--> Worker --(secret token)--> IGDB

     ?search=TITLE finds games by name; ?similar=IGDB_ID lists up to 10
     games like that one ("More like this" in the details dialog). Both
     answer { results: [{ id, name, cover, releaseDate, summary,
     developers, publishers, genres, platforms }] }. Every field is checked
     again here before it is used, because it comes from outside the app.

     Safety rules:
       - 8-second timeout (AbortController)
       - one request per title at a time (a second click reuses the first)
       - search results cached by lower-case title in localStorage;
         similar games cached by IGDB id for 7 days
       - never throws: always resolves to { ok, results } or { ok: false, error }
     The Worker only answers pages from the origins it allows (CORS). From any
     other address the browser blocks the reply, which shows up as 'network'.
     ====================================================================== */
  const igdb = (() => {
    const ENDPOINT = 'https://omniplay-igdb.dav20034.workers.dev/';
    const TIMEOUT_MS = 8000;
    const CACHE_LIMIT = 40;  // summaries are long, so only the newest 40 titles are kept
    const MAX_RESULTS = 5;
    const SIMILAR_MAX = 10;
    const SIMILAR_TTL_MS = 7 * 24 * 60 * 60 * 1000; // reuse a "More like this" list for 7 days
    const SIMILAR_CACHE_LIMIT = 30;

    // Short messages for the inline status line in the details dialog.
    const ERROR_TEXT = {
      offline: "You're offline, so details can't be loaded right now.",
      rate: 'Too many lookups right now. Wait a moment, then try again.',
      timeout: 'The game database took too long to answer.',
      server: 'The game database is having trouble right now.',
      network: "Couldn't reach the game database. Check your connection.",
      none: 'No details were found for this title.',
    };

    const inflight = new Map();
    const cacheKeyFor = (title) => title.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

    /** Keep only what we use from one result, and only if it is safe. */
    function cleanResult(r) {
      if (!r || typeof r !== 'object') return null;
      const id = Number(r.id);
      const name = typeof r.name === 'string' ? r.name.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 120) : '';
      if (!Number.isSafeInteger(id) || id <= 0 || !name) return null;
      const releaseDate = data.cleanReleaseDate(r.releaseDate);
      return {
        id,
        name,
        cover: isHttpsUrl(r.cover) ? r.cover : '',
        releaseDate,
        year: releaseDate.slice(0, 4),
        summary: data.cleanSummary(r.summary),
        developers: data.cleanNameList(r.developers),
        publishers: data.cleanNameList(r.publishers),
        genres: data.cleanNameList(r.genres),
        // IGDB's own platform names ("PlayStation 5", "Nintendo Switch"…).
        // toPlatforms() turns them into OmniPlay's six when a game is added.
        platforms: data.cleanNameList(r.platforms),
      };
    }

    /* ---------- IGDB platform names -> OmniPlay platforms ----------
       IGDB names hundreds of systems; OmniPlay has six. Each rule is tried
       in order and the FIRST that matches wins, which is why Mobile comes
       first ("Windows Phone" is a phone, not a PC) and why "PC Engine" (an
       old NEC console) is kept out of PC. Systems that match no rule are
       ignored when the game is on at least one known platform; a game with
       none at all gets ['Other'] (sanitizeGame() does that). */
    const PLATFORM_RULES = [
      ['Mobile', /\b(ios|android|iphone|ipad|windows phone|windows mobile)\b/i],
      ['PlayStation', /playstation|\bps ?vita\b|\bpsp\b/i],
      ['Xbox', /xbox/i],
      ['Switch', /\bswitch\b/i],
      ['PC', /^pc\b(?! engine)|windows|\bmac\b|macos|linux|\bdos\b/i],
    ];

    function toPlatforms(names) {
      const found = new Set();
      (Array.isArray(names) ? names : []).forEach((name) => {
        const rule = PLATFORM_RULES.find(([, pattern]) => pattern.test(name));
        if (rule) found.add(rule[0]);
      });
      return PLATFORMS.filter((p) => found.has(p)); // [] becomes ['Other'] in sanitizeGame()
    }

    /** The fields for a NEW game built from one result (used by "More like this"). */
    function toGameFields(result, status = 'backlog') {
      return {
        title: result.name,
        platforms: toPlatforms(result.platforms),
        status,
        cover: result.cover,
        igdbId: result.id,
        releaseDate: result.releaseDate,
        developers: result.developers,
        publishers: result.publishers,
        genres: result.genres,
        summary: result.summary,
      };
    }

    /** The library game that IS this result: same IGDB id, or the same title ignoring case. */
    function findOwned(result) {
      if (!result) return null;
      // Saved titles are cut at 80 characters, so compare the same length.
      const want = cacheKeyFor(result.name.slice(0, 80));
      return data.all().find((g) => g.igdbId === result.id || cacheKeyFor(g.title) === want) || null;
    }

    /* ---------- Caches ----------
       Search:  omniplay.igdbCache.v1    { "hades": { r: [results], t: savedAt } }
       Similar: omniplay.similarCache.v1 { "1942":  { r: [results], t: savedAt } }
       Both use the same two helpers. */
    function readCacheFrom(key) {
      try {
        const obj = JSON.parse(storage.get(key) || '{}');
        return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
      } catch (_) {
        return {}; // bad JSON: start an empty cache
      }
    }

    /** Save a cache, keeping only the newest `limit` entries. */
    function writeCacheTo(key, cache, limit) {
      let entries = Object.entries(cache);
      if (entries.length > limit) {
        entries = entries.sort((a, b) => ((b[1] && b[1].t) || 0) - ((a[1] && a[1].t) || 0)).slice(0, limit);
      }
      storage.set(key, JSON.stringify(Object.fromEntries(entries))); // storage full? it just isn't cached
    }

    const readCache = () => readCacheFrom(KEYS.igdbCache);
    const writeCache = (cache) => writeCacheTo(KEYS.igdbCache, cache, CACHE_LIMIT);

    function getCached(title) {
      const entry = readCache()[cacheKeyFor(title)];
      if (!entry || !Array.isArray(entry.r) || !entry.r.length) return null;
      return entry.r.map(cleanResult).filter(Boolean); // re-check: storage can be edited by hand
    }

    /* ---------- One HTTP request ----------
       param is 'search' (value: a title) or 'similar' (value: an IGDB id);
       max is how many results to keep. */
    async function request(param, value, max = MAX_RESULTS) {
      if (navigator.onLine === false) return { ok: false, error: 'offline' };
      const url = new URL(ENDPOINT);
      url.searchParams.set(param, value);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        // A plain GET with no custom headers, so the browser doesn't need a CORS "preflight".
        const res = await fetch(url.toString(), { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (res.status === 429) return { ok: false, error: 'rate' };
        if (!res.ok) return { ok: false, error: 'server' };
        let body;
        try { body = await res.json(); } catch (_) { return { ok: false, error: 'server' }; }
        const list = body && Array.isArray(body.results) ? body.results : [];
        return { ok: true, results: list.map(cleanResult).filter(Boolean).slice(0, max) };
      } catch (err) {
        // Timeout, no connection or a CORS refusal. None of them are bugs, so nothing is logged.
        if (err && err.name === 'AbortError') return { ok: false, error: 'timeout' };
        return { ok: false, error: navigator.onLine === false ? 'offline' : 'network' };
      } finally {
        clearTimeout(timer);
      }
    }

    /**
     * Cached, de-duplicated search. "No results" is NOT cached, so Retry
     * really asks again. useCache: false skips the cache (used by Retry).
     */
    function search(title, { useCache = true } = {}) {
      const clean = String(title || '').trim();
      if (!clean) return Promise.resolve({ ok: false, error: 'none' });
      const key = cacheKeyFor(clean);
      if (useCache) {
        const cached = getCached(clean);
        if (cached) return Promise.resolve({ ok: true, results: cached, fromCache: true });
      }
      if (inflight.has(key)) return inflight.get(key);
      const promise = request('search', clean)
        .then((result) => {
          if (result.ok && result.results.length) {
            const cache = readCache();
            cache[key] = { r: result.results, t: Date.now() };
            writeCache(cache);
          }
          return { ...result, fromCache: false };
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, promise);
      return promise;
    }

    /* ---------- "More like this" ---------- */
    const similarInflight = new Map();

    /** A saved list younger than 7 days, or null. An empty list counts: "none found" is an answer too. */
    function getSimilarCached(igdbId) {
      const entry = readCacheFrom(KEYS.similarCache)[String(igdbId)];
      if (!entry || !Array.isArray(entry.r) || !Number.isFinite(entry.t)) return null;
      const age = Date.now() - entry.t;
      if (age < 0 || age > SIMILAR_TTL_MS) return null; // expired (or the clock was changed)
      return entry.r.map(cleanResult).filter((r) => r && r.id !== igdbId).slice(0, SIMILAR_MAX);
    }

    /**
     * Games like the one with this IGDB id. Same rules as search(): cached,
     * one request per id at a time, never throws. useCache: false (Retry)
     * skips the cache. Resolves to { ok, results, fromCache } or { ok: false, error }.
     */
    function similar(igdbId, { useCache = true } = {}) {
      if (!Number.isSafeInteger(igdbId) || igdbId <= 0) return Promise.resolve({ ok: false, error: 'none' });
      if (useCache) {
        const cached = getSimilarCached(igdbId);
        if (cached) return Promise.resolve({ ok: true, results: cached, fromCache: true });
      }
      if (similarInflight.has(igdbId)) return similarInflight.get(igdbId);
      // One extra, so that dropping the game itself (it is never "like
      // itself") still leaves up to 10.
      const promise = request('similar', String(igdbId), SIMILAR_MAX + 1)
        .then((result) => {
          if (!result.ok) return result;
          const results = result.results.filter((r) => r.id !== igdbId).slice(0, SIMILAR_MAX);
          const cache = readCacheFrom(KEYS.similarCache);
          cache[String(igdbId)] = { r: results, t: Date.now() };
          writeCacheTo(KEYS.similarCache, cache, SIMILAR_CACHE_LIMIT);
          return { ok: true, results, fromCache: false };
        })
        .finally(() => similarInflight.delete(igdbId));
      similarInflight.set(igdbId, promise);
      return promise;
    }

    /**
     * Which result is "this" game? IGDB often lists spin-offs first
     * ("Elden Ring" -> "Elden Ring Nightreign"), so an exact name match wins;
     * otherwise the first result.
     */
    function bestMatch(title, results) {
      const want = cacheKeyFor(title);
      return results.find((r) => cacheKeyFor(r.name) === want) || results[0] || null;
    }

    /* Where did a cover come from? Only covers OmniPlay fetched itself may be
       replaced by a lookup. A link the user pasted is never touched. */
    const isIgdbCover = (url) => /^https:\/\/images\.igdb\.com\//.test(url || '');
    const isRawgCover = (url) => /^https:\/\/media\.rawg\.io\//.test(url || ''); // left over from the old RAWG feature
    const isFetchedCover = (url) => isIgdbCover(url) || isRawgCover(url);

    /**
     * Save one result's details onto a game. The cover changes only when:
     *   - the game has no cover, or
     *   - its cover came from IGDB (an earlier, wrong match), or
     *   - its cover is an old RAWG one AND IGDB has a picture to replace it.
     * So a cover the user pasted is never replaced.
     */
    function applyResult(gameId, result) {
      const game = data.find(gameId);
      if (!game || !result) return null;
      const fields = {
        igdbId: result.id,
        releaseDate: result.releaseDate,
        developers: result.developers,
        publishers: result.publishers,
        genres: result.genres,
        summary: result.summary,
      };
      if (!game.cover || isIgdbCover(game.cover) || (isRawgCover(game.cover) && result.cover)) {
        fields.cover = result.cover;
      }
      // notify: pages re-render their cards (a cover may have arrived).
      return data.update(gameId, fields, { notify: true });
    }

    const errorText = (kind) => ERROR_TEXT[kind] || ERROR_TEXT.network;
    const clearCache = () => storage.remove(KEYS.igdbCache);

    /* ---------- Background lookups (no dialog open) ---------- */
    const BATCH_DELAY_MS = 700;          // pause between real requests in a batch
    const ERROR_COOLDOWN_MS = 60 * 1000; // the same error toast at most once a minute
    const TOAST_TEXT = {
      offline: "You're offline, so cover art and details can't be fetched right now. Your games are still saved.",
      rate: 'Too many lookups right now. Try again in a moment.',
      timeout: 'The game database took too long to answer. Try again in a moment.',
      server: 'The game database is having trouble right now. Try again later.',
      network: "Couldn't reach the game database. Check your internet connection and try again.",
    };
    const lastErrorAt = {};
    let batchRunning = false;

    /** One clear toast per kind of error, never one per game. */
    function reportError(kind) {
      if (!TOAST_TEXT[kind]) return;
      const now = Date.now();
      if (now - (lastErrorAt[kind] || 0) < ERROR_COOLDOWN_MS) return;
      lastErrorAt[kind] = now;
      showToast({ type: 'error', message: TOAST_TEXT[kind], duration: 9000 });
    }

    /**
     * Which result belongs to this game? If the user already picked a match
     * ("Not the right game?"), only that same IGDB game counts, so a batch
     * lookup can never swap their choice for a different game.
     */
    function pickFor(game, results) {
      if (game.igdbId) return results.find((r) => r.id === game.igdbId) || null;
      return bestMatch(game.title, results);
    }

    /** Does this game still need a lookup? (No cover, an old RAWG cover, or no details yet.) */
    const needsLookup = (game) => !game.cover || isRawgCover(game.cover) || !game.igdbId;

    /** Look one game up and save what was found. Resolves to 'found' | 'none' | an error kind. */
    async function fillOne(gameId) {
      const game = data.find(gameId);
      if (!game) return 'none';
      const result = await search(game.title);
      if (!result.ok) return result.error === 'none' ? 'none' : result.error;
      const match = pickFor(game, result.results);
      if (!match) return 'none';
      const current = data.find(gameId); // re-read: it may have been deleted during the request
      if (!current) return 'none';
      // Copy the cover STRING now: data.update() changes the same game object in place.
      const coverBefore = current.cover;
      const updated = applyResult(gameId, match);
      return updated && updated.cover && updated.cover !== coverBefore ? 'found' : 'none';
    }

    /** After saving a game with a blank cover. Never blocks the form. */
    async function autoFill(gameId) {
      const game = data.find(gameId);
      if (!game || game.cover) return;
      const title = game.title;
      announce('Looking for cover art…');
      const outcome = await fillOne(gameId);
      if (outcome === 'found') announce(`Cover found for ${title}`);
      else if (outcome === 'none') announce(`No cover found for ${title}`);
      else reportError(outcome);
    }

    /**
     * Look up several games ONE AT A TIME, with a short pause between real
     * requests. The first error stops the batch, so 6 games never means 6
     * error messages. quiet: no toasts at all (used for the automatic
     * start-up job, which nobody asked for, so it shouldn't complain).
     */
    async function fillMissing(ids, { announceSummary = true, quiet = false } = {}) {
      if (batchRunning) return { started: false, found: 0, tried: 0, error: null };
      const queue = ids.filter((id) => { const g = data.find(id); return g && needsLookup(g); });
      if (!queue.length) return { started: true, found: 0, tried: 0, error: null };

      batchRunning = true;
      emit('coverBatch', { running: true });
      if (!quiet) announce('Looking for cover art…');
      let found = 0;
      let tried = 0;
      let error = null;
      try {
        for (let i = 0; i < queue.length; i += 1) {
          const game = data.find(queue[i]);
          if (!game || !needsLookup(game)) continue; // deleted, or filled in meanwhile
          const wasCached = Boolean(getCached(game.title));
          const outcome = await fillOne(game.id);
          tried += 1;
          if (outcome === 'found') found += 1;
          else if (outcome !== 'none') { error = outcome; if (!quiet) reportError(error); break; }
          if (!wasCached && i < queue.length - 1) await sleep(BATCH_DELAY_MS);
        }
      } finally {
        batchRunning = false;
        emit('coverBatch', { running: false });
      }
      if (!error && announceSummary && !quiet) {
        announce(found ? `Found cover art for ${found} of ${plural(tried, 'game')}` : 'No new cover art found');
      }
      return { started: true, found, tried, error };
    }

    /**
     * Start-up job, run quietly once: covers for the sample games, and IGDB
     * covers in place of any old RAWG ones. Flag values in localStorage:
     *   'igdb-done'       finished, never again (until Reset library)
     *   'running:<time>'  another tab/page is doing it right now
     *   'wait:<time>'     an error happened; don't retry before <time>
     * Any other value (like 'done' from the RAWG days) means "run it once more".
     */
    function maybeAutoFill() {
      const flag = storage.get(KEYS.seedCovers) || '';
      if (flag === 'igdb-done') return;
      const [kind, time] = flag.split(':');
      if (kind === 'running' && Date.now() - Number(time) < 2 * 60 * 1000) return;
      if (kind === 'wait' && Date.now() < Number(time)) return;

      const seedTitles = new Set(SEED_GAMES.map((g) => g.title));
      const ids = data.all()
        .filter((g) => (seedTitles.has(g.title) && !g.cover) || isRawgCover(g.cover))
        .map((g) => g.id);
      if (!ids.length) { storage.set(KEYS.seedCovers, 'igdb-done'); return; }

      storage.set(KEYS.seedCovers, `running:${Date.now()}`);
      fillMissing(ids, { quiet: true }).then((result) => {
        if (!result.started) storage.remove(KEYS.seedCovers);
        else if (!result.error) storage.set(KEYS.seedCovers, 'igdb-done');
        else storage.set(KEYS.seedCovers, `wait:${Date.now() + (result.error === 'rate' ? 60 : 10) * 60 * 1000}`);
      });
    }

    return {
      search, similar, getSimilarCached, bestMatch, applyResult, errorText, clearCache, getCached,
      toPlatforms, toGameFields, findOwned,
      autoFill, fillMissing, maybeAutoFill, needsLookup, isFetchedCover,
      readCacheRaw: () => storage.get(KEYS.igdbCache),
      restoreCache: (raw) => { if (raw) storage.set(KEYS.igdbCache, raw); },
      isBatchRunning: () => batchRunning,
    };
  })();

  /* ======================================================================
     9. NAVIGATION
     The logo button toggles: a drawer on small screens, a rail on large ones.
     ====================================================================== */
  const nav = (() => {
    const desktopQuery = window.matchMedia(DESKTOP_QUERY);
    const ui = { isDesktop: false, navOpen: false, railCollapsed: false };

    const navLinks = () => (els.nav ? [...els.nav.querySelectorAll('a[href]')] : []);

    function setInert(node, onOff) {
      if (!node) return;
      if (onOff) { node.setAttribute('inert', ''); node.setAttribute('aria-hidden', 'true'); } // aria-hidden = fallback
      else { node.removeAttribute('inert'); node.removeAttribute('aria-hidden'); }
    }

    /** Give each link an icon + label span (so the rail can show icons only). */
    function enhanceNavLinks() {
      const links = navLinks();
      links.forEach((link, i) => {
        const label = link.textContent.trim();
        link.dataset.label = label;
        link.textContent = '';
        link.append(
          icon(ICONS[label.toLowerCase()] || ICONS.fallback, 'nav-icon'),
          h('span', { class: 'nav-label', text: label }));
        if (link.parentElement) link.parentElement.style.setProperty('--i', String(i));
      });
      if (els.nav) els.nav.style.setProperty('--n', String(links.length));
    }

    /** Mirror ui.* into the DOM. All visual change happens in CSS via data-* attributes. */
    function applyNavState() {
      if (!els.nav || !els.logo) return;
      const open = ui.navOpen && !ui.isDesktop;
      const expanded = ui.isDesktop ? !ui.railCollapsed : open;
      const collapsedRail = ui.isDesktop && ui.railCollapsed;

      document.body.dataset.layout = ui.isDesktop ? 'desktop' : 'mobile';
      document.body.dataset.rail = ui.railCollapsed ? 'collapsed' : 'expanded';
      els.nav.dataset.state = ui.isDesktop ? 'static' : (open ? 'open' : 'closed');
      if (els.scrim) els.scrim.dataset.state = open ? 'open' : 'closed';
      els.logo.setAttribute('aria-expanded', String(expanded));
      document.documentElement.classList.toggle('nav-locked', open);

      // While the drawer is open, everything behind it is unreachable.
      [els.main, els.footer, els.skip, els.profile, els.themeToggle].forEach((node) => setInert(node, open));

      navLinks().forEach((link) => {
        if (collapsedRail) link.setAttribute('title', link.dataset.label || '');
        else link.removeAttribute('title');
      });
    }

    function openNav() {
      if (ui.isDesktop || ui.navOpen) return;
      ui.navOpen = true;
      applyNavState();
      const target = els.nav.querySelector('a[aria-current="page"]') || navLinks()[0];
      if (target) target.focus({ preventScroll: true });
    }

    function closeNav({ returnFocus = true } = {}) {
      if (!ui.navOpen) return;
      ui.navOpen = false;
      applyNavState();
      if (returnFocus && els.logo) els.logo.focus({ preventScroll: true });
    }

    function setRailCollapsed(collapsed, { save = true, speak = false } = {}) {
      ui.railCollapsed = Boolean(collapsed);
      if (save) storage.set(KEYS.rail, ui.railCollapsed ? 'collapsed' : 'expanded');
      applyNavState();
      if (speak) announce(ui.railCollapsed ? 'Navigation collapsed' : 'Navigation expanded');
      emit('rail', { collapsed: ui.railCollapsed });
    }

    function toggleNav() {
      // State comes from ui.*, not from the DOM, so rapid double-clicks are safe.
      if (ui.isDesktop) setRailCollapsed(!ui.railCollapsed, { speak: true });
      else if (ui.navOpen) closeNav();
      else openNav();
    }

    /** Another tab (or Settings) changed the saved rail state. */
    function syncRail() {
      setRailCollapsed(storage.get(KEYS.rail) === 'collapsed', { save: false });
    }

    function suppressTransitionsBriefly() {
      document.body.classList.add('is-resizing');
      requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('is-resizing')));
    }

    function onBreakpointChange() {
      ui.isDesktop = desktopQuery.matches;
      if (ui.isDesktop) ui.navOpen = false;
      suppressTransitionsBriefly();
      applyNavState();
    }

    /* Focus trap: while the drawer is open, Tab must not escape it. */
    function trapTab(e) {
      const items = [els.logo, ...navLinks()].filter(Boolean);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!items.includes(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }

    /* Optional arrow-key support (Tab still works as normal). */
    function onNavKeydown(e) {
      const links = navLinks();
      const index = links.indexOf(document.activeElement);
      if (index < 0) return;
      let next = -1;
      if (e.key === 'ArrowDown') next = (index + 1) % links.length;
      else if (e.key === 'ArrowUp') next = (index - 1 + links.length) % links.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = links.length - 1;
      if (next >= 0) { e.preventDefault(); links[next].focus(); }
    }

    /** aria-current="page" comes from the address bar. "/" and "/index.html" count as the same page. */
    function syncCurrent() {
      const norm = (path) => path.replace(/\/index\.html$/i, '/');
      const here = norm(window.location.pathname);
      const match = navLinks().find((a) => {
        try { return norm(new URL(a.href, window.location.href).pathname) === here; } catch (_) { return false; }
      });
      if (!match) return; // keep whatever the HTML set
      navLinks().forEach((a) => a.removeAttribute('aria-current'));
      match.setAttribute('aria-current', 'page');
    }

    /* Swipe-left to close (unchanged from script.js). */
    const swipe = { id: null, startX: 0, startY: 0, lastX: 0, lastT: 0, vx: 0, dragging: false, width: 300 };
    const rubber = (d) => 40 * (1 - Math.exp(-d / 120));

    function onSwipeStart(e) {
      if (!ui.navOpen || ui.isDesktop || swipe.id !== null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      Object.assign(swipe, {
        id: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX,
        lastT: e.timeStamp, vx: 0, dragging: false, width: els.nav.offsetWidth || 300,
      });
    }

    function onSwipeMove(e) {
      if (e.pointerId !== swipe.id) return;
      const dx = e.clientX - swipe.startX;
      const dy = e.clientY - swipe.startY;
      if (!swipe.dragging) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) { swipe.id = null; return; }
        swipe.dragging = true;
        try { els.nav.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        els.nav.classList.add('is-dragging');
        if (els.scrim) els.scrim.classList.add('is-dragging');
      }
      const dt = e.timeStamp - swipe.lastT;
      if (dt > 0) swipe.vx = swipe.vx * 0.6 + ((e.clientX - swipe.lastX) / dt) * 0.4;
      swipe.lastX = e.clientX;
      swipe.lastT = e.timeStamp;
      const offset = dx < 0 ? Math.max(dx, -swipe.width) : rubber(dx);
      els.nav.style.transform = `translate3d(${offset}px, 0, 0)`;
      if (els.scrim) els.scrim.style.opacity = String(Math.max(0, 1 + Math.min(0, offset) / swipe.width));
    }

    function onSwipeEnd(e) {
      if (e.pointerId !== swipe.id) return;
      const wasDragging = swipe.dragging;
      const dx = e.clientX - swipe.startX;
      const velocity = swipe.vx;
      swipe.id = null;
      swipe.dragging = false;
      if (!wasDragging) return;
      try { els.nav.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      els.nav.classList.remove('is-dragging');
      if (els.scrim) els.scrim.classList.remove('is-dragging');
      void els.nav.offsetWidth;
      els.nav.style.transform = '';
      if (els.scrim) els.scrim.style.opacity = '';
      const shouldClose = e.type === 'pointerup' && (dx < -swipe.width * 0.35 || velocity < -0.5);
      if (shouldClose) closeNav();
    }

    function setup() {
      if (!els.nav || !els.logo) return;
      ui.isDesktop = desktopQuery.matches;
      ui.railCollapsed = storage.get(KEYS.rail) === 'collapsed';
      if (els.nav.id && els.logo.getAttribute('aria-controls') !== els.nav.id) {
        els.logo.setAttribute('aria-controls', els.nav.id);
      }
      enhanceNavLinks();
      suppressTransitionsBriefly();
      applyNavState();
      syncCurrent();

      els.logo.addEventListener('click', (e) => { e.preventDefault(); toggleNav(); });
      if (els.scrim) els.scrim.addEventListener('click', () => closeNav());

      // Links are real pages now; on mobile, close the drawer as we leave.
      els.nav.addEventListener('click', (e) => {
        if (e.target.closest('a[href]') && !ui.isDesktop) closeNav({ returnFocus: false });
      });
      els.nav.addEventListener('keydown', onNavKeydown);
      els.nav.addEventListener('pointerdown', onSwipeStart);
      els.nav.addEventListener('pointermove', onSwipeMove);
      els.nav.addEventListener('pointerup', onSwipeEnd);
      els.nav.addEventListener('pointercancel', onSwipeEnd);

      if (typeof desktopQuery.addEventListener === 'function') desktopQuery.addEventListener('change', onBreakpointChange);
      // Back/forward cache: a page restored from history may still show the drawer open.
      window.addEventListener('pageshow', (e) => { if (e.persisted) { ui.navOpen = false; applyNavState(); } });
    }

    return {
      setup, closeNav, trapTab, syncRail, setRailCollapsed,
      isOpen: () => ui.navOpen && !ui.isDesktop,
      isRailCollapsed: () => ui.railCollapsed,
    };
  })();

  /* ======================================================================
     10. CARDS
     ====================================================================== */

  /**
   * buildCard(game, { actions }) — actions is a list of 'favorite' | 'edit' | 'delete'.
   * Every control has data-role so focus can be put back on the "same" control
   * after render() rebuilds the grid.
   */
  function buildCard(game, { actions = [] } = {}) {
    const info = STATUS_INFO[game.status];

    // Cover: the gradient + initials always exists underneath, the image sits on top.
    // If the image fails to load we simply remove it and the fallback shows through.
    const cover = h('div', { class: 'card-cover' },
      h('div', { class: `card-fallback hue-${hashString(game.title) % 4}`, 'aria-hidden': 'true', text: initials(game.title) }));
    if (game.cover) {
      // src is set LAST so referrerpolicy/loading are in place before the request starts.
      const img = h('img', { class: 'card-img', alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: game.cover });
      img.addEventListener('error', () => img.remove(), { once: true });
      if (!img.complete) {
        img.addEventListener('load', () => animate(img, [{ opacity: 0 }, { opacity: 1 }], { duration: 320 }), { once: true });
      }
      cover.append(img);
    }

    const bar = h('div', { class: 'card-actions' });
    if (actions.includes('favorite')) {
      bar.append(h('button', {
        type: 'button', class: 'card-icon-btn card-fav',
        'aria-label': `Favorite ${game.title}`, 'aria-pressed': String(game.favorite),
        dataset: { role: 'favorite', action: 'favorite' },
      }, icon(ICONS.star, 'btn-icon')));
    }
    if (actions.includes('edit')) {
      bar.append(h('button', {
        type: 'button', class: 'card-icon-btn card-edit', 'aria-label': `Edit ${game.title}`,
        'aria-haspopup': 'dialog', dataset: { role: 'edit', action: 'edit' },
      }, icon(ICONS.edit, 'btn-icon')));
    }
    if (actions.includes('delete')) {
      bar.append(h('button', {
        type: 'button', class: 'card-icon-btn card-delete', 'aria-label': `Delete ${game.title}`,
        dataset: { role: 'delete', action: 'delete' },
      }, icon(ICONS.close, 'btn-icon')));
    }

    const select = h('select', { class: 'status-select', 'aria-label': `Status for ${game.title}`, dataset: { role: 'status' } });
    STATUS_KEYS.forEach((key) => {
      select.append(h('option', { value: key, text: STATUS_INFO[key].label, selected: key === game.status }));
    });

    const cross = isCrossPlatform(game);
    const body = h('div', { class: 'card-body' },
      // The title is a real <button> (keyboard + screen readers) that opens the
      // details dialog. The <article> itself stays an article, because it
      // already holds other controls (star, edit, delete, status).
      h('h2', { class: 'card-title' },
        h('button', {
          type: 'button', class: 'card-title-btn', 'aria-haspopup': 'dialog',
          dataset: { role: 'details', action: 'details' },
        }, game.title, h('span', { class: 'sr-only', text: ' details' }))),
      h('div', { class: 'card-meta' },
        h('p', { class: 'card-platform' },
          h('span', { class: 'sr-only', text: cross ? 'Platforms: ' : 'Platform: ' }), platformText(game)),
        // A word plus an icon, so it isn't colour alone. Screen readers already
        // hear the platform list, so the badge itself stays quiet.
        cross ? h('span', { class: 'platform-badge', 'aria-hidden': 'true' },
          h('span', { text: '⇄' }), ' Cross-platform') : null,
        // The select already announces the status, so the badge is visual-only.
        h('span', { class: `status-badge status-${game.status}`, 'aria-hidden': 'true' },
          h('span', { text: info.icon }), ` ${info.label}`)),
      select);

    return h('article', { class: 'game-card', dataset: { id: game.id, status: game.status } },
      cover, bar.childElementCount ? bar : null, body);
  }

  /* Keep keyboard focus on the "same" control when a grid is rebuilt. */
  function captureFocus(container) {
    const active = document.activeElement;
    if (!container || !active || !container.contains(active)) return null;
    const card = active.closest('.game-card');
    if (card) return { id: card.dataset.id, role: active.dataset.role };
    if (active.classList.contains('empty-action')) return { empty: true };
    return null;
  }

  function restoreFocus(container, key) {
    if (!key) return;
    let target = null;
    if (key.id && key.role) {
      target = container.querySelector(`.game-card[data-id="${CSS.escape(key.id)}"] [data-role="${CSS.escape(key.role)}"]`);
    } else if (key.empty) {
      target = container.querySelector('.empty-action');
    }
    (target || container).focus({ preventScroll: true }); // card gone? park focus on the list
  }

  // Reveal cards that start below the fold when they scroll into view.
  let revealObserver = null;
  function observeForReveal(card) {
    if (!('IntersectionObserver' in window)) return;
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          revealObserver.unobserve(entry.target);
          animate(entry.target, [
            { opacity: 0, transform: 'translateY(24px)' },
            { opacity: 1, transform: 'none' },
          ], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
        });
      }, { rootMargin: '0px 0px -8% 0px' });
    }
    revealObserver.observe(card);
  }

  /**
   * renderCards(container, list, { build, empty, firstRender })
   *
   * FLIP in plain words (First, Last, Invert, Play):
   *   First  – measure where every card is right now.
   *   Last   – rebuild the grid, then measure where each card ended up.
   *   Invert – with a transform, push each card back to where it started so it LOOKS unmoved.
   *   Play   – animate the transform to "none"; the card glides to its new spot.
   * Only transform + opacity are animated, so it stays smooth.
   */
  function renderCards(container, list, { build, empty, firstRender = false }) {
    if (!container) return;

    // FIRST
    const firstRects = new Map();
    container.querySelectorAll('.game-card').forEach((card) => {
      firstRects.set(card.dataset.id, card.getBoundingClientRect());
    });
    const focusKey = captureFocus(container);
    resetTilt();
    if (revealObserver) revealObserver.disconnect();

    // Rebuild (createElement only, no innerHTML)
    const fragment = document.createDocumentFragment();
    if (list.length) list.forEach((game) => fragment.append(build(game)));
    else if (empty) fragment.append(empty());
    container.replaceChildren(fragment);

    // LAST (all reads together, then all writes)
    const cards = [...container.querySelectorAll('.game-card')];
    const lastRects = cards.map((card) => card.getBoundingClientRect());
    const viewportH = window.innerHeight || document.documentElement.clientHeight;
    let newIndex = 0;

    cards.forEach((card, i) => {
      const last = lastRects[i];
      const first = firstRects.get(card.dataset.id);
      if (first) {
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          animate(card, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
            { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
        }
      } else if (last.top < viewportH && last.bottom > 0) {
        const base = firstRender ? 300 : 0;
        animate(card, [
          { opacity: 0, transform: 'translateY(18px) scale(.97)' },
          { opacity: 1, transform: 'none' },
        ], { duration: 420, delay: base + Math.min(newIndex, 10) * (firstRender ? 60 : 35), easing: 'cubic-bezier(.2,.8,.2,1)' });
        newIndex += 1;
      } else {
        observeForReveal(card);
      }
    });

    restoreFocus(container, focusKey);
  }

  /** The standard empty state. action: { label, dataAction } for a button or { label, href } for a link. */
  function buildEmptyState({ title, text, action }) {
    const control = action.href
      ? h('a', { class: 'btn btn-primary empty-action', href: action.href, text: action.label })
      : h('button', { type: 'button', class: 'btn btn-primary empty-action', dataset: { action: action.dataAction }, text: action.label });
    return h('div', { class: 'empty-state' }, h('h2', { text: title }), h('p', { text }), control);
  }

  /* ----- Stat counters ----- */
  function createCounter(p, { suffix = '' } = {}) {
    if (!p) return null;
    // Visual number animates and is hidden from screen readers; the sr-only
    // copy always holds the final value, so nothing is read mid-count.
    const visual = h('span', { 'aria-hidden': 'true', text: `0${suffix}` });
    const sr = h('span', { class: 'sr-only', text: `0${suffix}` });
    p.textContent = '';
    p.append(visual, sr);
    return { visual, sr, shown: 0, raf: 0, suffix };
  }

  function setCounter(counter, target) {
    if (!counter) return;
    const { suffix } = counter;
    counter.sr.textContent = `${target}${suffix}`;
    cancelAnimationFrame(counter.raf);
    const from = counter.shown;
    if (motion.isReduced() || from === target) {
      counter.shown = target;
      counter.visual.textContent = `${target}${suffix}`;
      return;
    }
    const duration = 450 + Math.min(Math.abs(target - from), 20) * 15;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      counter.shown = t === 1 ? target : Math.round(from + (target - from) * eased);
      counter.visual.textContent = `${counter.shown}${suffix}`;
      if (t < 1) counter.raf = requestAnimationFrame(tick);
    };
    counter.raf = requestAnimationFrame(tick);
  }

  const countByStatus = (status) => data.all().filter((g) => g.status === status).length;

  /* ----- Card pointer-follow tilt (mouse + fine pointer only) ----- */
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  let tiltCard = null;

  function resetTilt() {
    if (tiltCard) { tiltCard.style.transform = ''; tiltCard = null; }
  }

  function onGridPointerMove(e) {
    if (motion.isReduced() || !finePointer.matches || e.pointerType !== 'mouse') return;
    const card = e.target.closest('.game-card');
    if (card !== tiltCard) resetTilt();
    if (!card || card.dataset.removing || card.closest('[data-view="list"]') || e.target.closest('select, button')) {
      resetTilt();
      return;
    }
    tiltCard = card;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    card.style.transform = `perspective(800px) rotateX(${(-py * 6).toFixed(2)}deg) rotateY(${(px * 6).toFixed(2)}deg)`;
  }

  /**
   * Event delegation: ONE listener per event type for a whole grid.
   * handlers: { status(id, value, card), favorite(id, card, btn), edit(id, card, btn),
   *             delete(id, card, btn), empty(action, el) }
   */
  function bindCardGrid(container, handlers) {
    if (!container) return;
    container.setAttribute('tabindex', '-1'); // lets us park focus here when a card disappears
    container.addEventListener('click', (e) => {
      const emptyAction = e.target.closest('.empty-action');
      if (emptyAction) {
        if (emptyAction.dataset.action && handlers.empty) handlers.empty(emptyAction.dataset.action, emptyAction);
        return;
      }
      const card = e.target.closest('.game-card');
      if (!card || card.dataset.removing) return; // ignore clicks on a card that is leaving
      const btn = e.target.closest('button[data-action]');
      if (btn) {
        if (btn.disabled) return;
        if (btn.dataset.action === 'details') { details.open(card.dataset.id, btn); return; }
        const fn = handlers[btn.dataset.action];
        if (fn) fn(card.dataset.id, card, btn);
        return;
      }
      // A click anywhere else on the card opens the details too, EXCEPT on its
      // own controls (the status select, links, ...), which keep their job.
      if (e.target.closest('select, button, a, input, label, textarea')) return;
      if (String(window.getSelection ? window.getSelection() : '').length) return; // they were selecting text
      details.open(card.dataset.id, card.querySelector('[data-role="details"]'));
    });
    container.addEventListener('change', (e) => {
      const select = e.target.closest('[data-role="status"]');
      if (!select || !handlers.status) return;
      const card = select.closest('.game-card');
      if (!card || card.dataset.removing) return;
      // Read everything we need BEFORE the handler runs: it re-renders the
      // grid, so this card (and its select) may be replaced or filtered away.
      const id = card.dataset.id;
      const value = select.value;
      const wasCompleted = card.dataset.status === 'completed';
      const rect = card.getBoundingClientRect();
      handlers.status(id, value, card);
      // Celebrate only if the change really happened (setStatus can refuse).
      const game = data.find(id);
      if (value === 'completed' && !wasCompleted && game && game.status === 'completed') celebrate(rect);
    });
    container.addEventListener('pointermove', onGridPointerMove);
    container.addEventListener('pointerleave', resetTilt);
  }

  /* ----- "Completed" celebration: confetti burst + stamp -----
     celebrate(rect) takes the card's on-screen box (from getBoundingClientRect)
     and draws in a fixed layer on top of the page, NOT inside the card. The
     grid re-renders right after a status change (and a filter may remove the
     card), so anything put inside the card could vanish mid-animation.
     The layer is aria-hidden: setStatus() already announced the change.
     With reduced motion: no confetti, and the stamp only fades in and out. */
  const CONFETTI_COUNT = 18;
  const CONFETTI_SHAPES = ['square', 'circle', 'strip'];
  const CONFETTI_COLORS = ['accent', 'progress', 'slate', 'ink']; // CSS classes -> colour tokens
  const MAX_BURSTS = 3; // rapid changes: stamps always show, confetti is capped
  let activeBursts = 0;

  const randomBetween = (min, max) => min + Math.random() * (max - min);

  function celebrate(rect) {
    if (!rect || !rect.width || !rect.height) return;
    const viewportH = window.innerHeight || document.documentElement.clientHeight;
    if (rect.bottom < 0 || rect.top > viewportH) return; // card is off screen: nothing to see

    const layer = h('div', { class: 'celebrate-layer', 'aria-hidden': 'true' });
    Object.assign(layer.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
    });
    const stamp = h('span', { class: 'complete-stamp' }, h('span', { text: STATUS_INFO.completed.icon }), ' Completed');
    layer.append(stamp);
    document.body.append(layer);

    const jobs = [playStamp(stamp)];
    if (!motion.isReduced() && activeBursts < MAX_BURSTS) jobs.push(burstConfetti(layer, rect));
    // Whatever happens, the layer is removed when every animation has settled.
    Promise.all(jobs).finally(() => layer.remove());
  }

  /**
   * Pop in, hold, fade out. It is three animate() calls rather than one,
   * because reduced motion turns each call into a short fade (animate() keeps
   * only the opacity), so the stamp still stays readable for the hold.
   */
  async function playStamp(stamp) {
    await animate(stamp, [
      { opacity: 0, transform: 'rotate(-12deg) scale(1.8)' },
      { opacity: 1, transform: 'rotate(-12deg) scale(1)' },
    ], { duration: 280, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    await sleep(750);
    await animate(stamp, [
      { opacity: 1, transform: 'rotate(-12deg) scale(1)' },
      { opacity: 0, transform: 'rotate(-12deg) scale(0.92)' },
    ], { duration: 320, easing: 'ease-in', fill: 'forwards' });
  }

  /**
   * Each piece starts at the card's centre, flies up and out, then drifts
   * down while fading. fill: 'forwards' keeps it invisible at the end, so it
   * can't flash back to the centre before the layer is removed.
   */
  async function burstConfetti(layer, rect) {
    activeBursts += 1;
    const spreadX = Math.min(rect.width, 320) * 0.75;
    const pieces = [];
    for (let i = 0; i < CONFETTI_COUNT; i += 1) {
      const shape = CONFETTI_SHAPES[i % CONFETTI_SHAPES.length];
      const colour = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
      const piece = h('span', { class: `confetti confetti-${shape} confetti-${colour}` });
      layer.append(piece);
      const dx = randomBetween(-spreadX, spreadX);
      const dy = randomBetween(-150, -60); // negative = upwards
      const spin = randomBetween(-540, 540);
      pieces.push(animate(piece, [
        { opacity: 1, transform: 'translate(0, 0) rotate(0deg) scale(.6)' },
        { opacity: 1, transform: `translate(${dx}px, ${dy}px) rotate(${spin * 0.7}deg) scale(1)`, offset: 0.55 },
        { opacity: 0, transform: `translate(${dx * 1.15}px, ${dy + 90}px) rotate(${spin}deg) scale(1)` },
      ], { duration: randomBetween(850, 1250), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' }));
    }
    try { await Promise.all(pieces); } finally { activeBursts -= 1; }
  }

  /* ----- Shared card actions ----- */
  function setStatus(id, status) {
    const game = data.find(id);
    if (!game || !STATUS_KEYS.includes(status) || game.status === status) return null;
    data.update(id, { status });
    const ongoing = countByStatus('ongoing');
    announce(`${game.title} marked ${STATUS_INFO[status].label}. ${countByStatus('in-progress')} in progress, `
      + `${ongoing ? `${ongoing} ongoing, ` : ''}${countByStatus('completed')} completed`);
    return game;
  }

  function toggleFavorite(id) {
    const game = data.find(id);
    if (!game) return null;
    data.update(id, { favorite: !game.favorite });
    announce(game.favorite ? `${game.title} added to favorites` : `${game.title} removed from favorites`);
    return game;
  }

  /** Fade + shrink a card (or list row) out. Its controls are disabled first, so repeat clicks do nothing. */
  async function animateOut(el) {
    if (!el || el.dataset.removing) return false;
    el.dataset.removing = 'true';
    el.querySelectorAll('button, select').forEach((c) => { c.disabled = true; });
    await animate(el, [
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: 'scale(.9)' },
    ], { duration: 240, easing: 'ease-in', fill: 'forwards' });
    return true;
  }

  /** After a card leaves, focus the card that took its place (same control), or the empty state. */
  function focusNear(container, index, role, fallback) {
    const cards = [...container.querySelectorAll('.game-card')];
    const next = cards[Math.min(index, cards.length - 1)];
    const target = next
      ? (next.querySelector(`[data-role="${role}"]`) || next.querySelector('[data-role="status"]'))
      : (container.querySelector('.empty-action') || fallback || container);
    if (target) target.focus({ preventScroll: true });
  }

  async function deleteWithUndo(id, card, { container, render, fallback }) {
    if (!card || card.dataset.removing) return;
    const visibleIndex = [...container.querySelectorAll('.game-card')].indexOf(card);
    await animateOut(card);
    const removed = data.remove(id);
    render();
    if (!removed) return;
    focusNear(container, visibleIndex, 'delete', fallback);

    showToast({
      message: `${removed.game.title} deleted.`,
      actionLabel: 'Undo',
      onAction: () => {
        if (!data.insert(removed.game, removed.index)) return;
        render();
        announce(`${removed.game.title} restored`);
        const control = container.querySelector(`.game-card[data-id="${CSS.escape(removed.game.id)}"] [data-role="status"]`);
        (control || fallback || container).focus({ preventScroll: true });
      },
    });
  }

  /* ======================================================================
     11. DIALOGS
     ====================================================================== */

  /* ---------- Add / Edit game dialog (same <dialog>, two modes) ---------- */
  const gameDialog = (() => {
    const d = {};
    const FIELD_KEYS = ['title', 'platforms', 'status', 'cover'];
    let mode = 'add';
    let editingId = null;
    let opener = null;
    let openerCardId = null;
    let returnRole = 'edit'; // which control on the card gets focus back if the opener was rebuilt
    let onSaved = null;
    let chosen = { url: '', result: null }; // the IGDB match the user picked from the list
    let skipAuto = false;                  // "None of these" was picked: don't auto-fetch on save
    let searchSeq = 0;                     // newer searches cancel older ones
    let busy = false;
    let ready = false;

    // For "platforms" the field is the <fieldset> of checkboxes.
    const fieldFor = (key) => ({ title: d.title, platforms: d.platforms, status: d.status, cover: d.cover })[key];
    const platformBoxes = () => (d.platforms ? [...d.platforms.querySelectorAll('input[type="checkbox"]')] : []);
    const checkedPlatforms = () => {
      const picked = new Set(platformBoxes().filter((box) => box.checked).map((box) => box.value));
      return PLATFORMS.filter((p) => picked.has(p)); // keep the standard order
    };
    const errorFor = (key) => d.form.querySelector(`[data-error-for="${key}"]`);

    function linkErrors() {
      FIELD_KEYS.forEach((key) => {
        const field = fieldFor(key);
        const error = errorFor(key);
        if (!field || !error) return;
        if (!error.id) error.id = `game-${key}-error`;
        const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        if (!ids.includes(error.id)) field.setAttribute('aria-describedby', [...ids, error.id].join(' '));
      });
    }

    function setFieldError(key, message) {
      const field = fieldFor(key);
      const error = errorFor(key);
      if (!field) return;
      if (key === 'platforms') {
        // aria-invalid isn't allowed on a fieldset, so each checkbox carries it,
        // and data-invalid on the fieldset drives the red border in CSS.
        platformBoxes().forEach((box) => {
          if (message) box.setAttribute('aria-invalid', 'true');
          else box.removeAttribute('aria-invalid');
        });
        field.toggleAttribute('data-invalid', Boolean(message));
        if (error) { error.textContent = message || ''; error.hidden = !message; }
        return;
      }
      if (message) {
        field.setAttribute('aria-invalid', 'true');
        if (error) { error.textContent = message; error.hidden = false; }
      } else {
        field.removeAttribute('aria-invalid');
        if (error) { error.textContent = ''; error.hidden = true; }
      }
    }

    function validate() {
      const values = {
        title: d.title.value.trim(),
        platforms: checkedPlatforms(),
        status: d.status.value,
        cover: d.cover.value.trim(),
      };
      const errors = {};
      if (!values.title) errors.title = 'Enter a title for the game.';
      else if (values.title.length > 80) errors.title = 'Use 80 characters or fewer.';
      if (!values.platforms.length) errors.platforms = 'Choose at least one platform.';
      if (!STATUS_KEYS.includes(values.status)) errors.status = 'Choose a status.';
      if (values.cover && !isValidCover(values.cover)) {
        errors.cover = 'Enter a full link starting with http:// or https://, or leave this blank.';
      }
      let firstInvalid = null;
      FIELD_KEYS.forEach((key) => {
        setFieldError(key, errors[key] || '');
        // A fieldset can't take focus, so for platforms focus its first checkbox.
        if (errors[key] && !firstInvalid) firstInvalid = key === 'platforms' ? platformBoxes()[0] : fieldFor(key);
      });
      return { ok: !firstInvalid, values, firstInvalid };
    }

    /* ----- "Find cover" picker (results come from IGDB) ----- */
    function setBusy(on) {
      busy = on;
      if (!d.findBtn) return;
      d.findBtn.setAttribute('aria-disabled', String(on)); // not "disabled": that would drop keyboard focus
      d.findBtn.textContent = on ? 'Searching…' : 'Find cover';
      if (d.results) d.results.setAttribute('aria-busy', String(on));
    }

    function showStatus(text) {
      if (!d.coverStatus) return;
      d.coverStatus.textContent = text || '';
      d.coverStatus.hidden = !text;
    }

    function clearResults() {
      searchSeq += 1;
      setBusy(false);
      showStatus('');
      if (d.results) d.results.hidden = true;
      if (d.resultList) d.resultList.replaceChildren();
    }

    function choose(result) {
      d.cover.value = result.cover;
      chosen = { url: result.cover, result };
      skipAuto = false;
      setFieldError('cover', '');
    }

    function chooseNone() {
      d.cover.value = '';
      chosen = { url: '', result: null };
      skipAuto = true;
      setFieldError('cover', '');
    }

    function renderResults(results) {
      const fragment = document.createDocumentFragment();
      results.forEach((r, i) => {
        const id = `cover-choice-${i}`;
        const input = h('input', { type: 'radio', name: 'cover-choice', id, value: String(i), class: 'cover-radio' });
        input.addEventListener('change', () => { if (input.checked) choose(r); });
        if (chosen.url && chosen.url === r.cover) input.checked = true;
        const thumb = h('img', {
          class: 'cover-thumb', alt: '', width: '48', height: '64', decoding: 'async', referrerpolicy: 'no-referrer', src: r.cover,
        });
        thumb.addEventListener('error', () => {
          thumb.replaceWith(h('span', { class: 'cover-thumb cover-thumb-missing', 'aria-hidden': 'true' }));
        }, { once: true });
        fragment.append(h('label', { class: 'cover-option', for: id },
          input, thumb,
          h('span', { class: 'cover-name' },
            h('span', { class: 'cover-title', text: r.name }),
            h('span', { class: 'cover-year', text: r.year ? `Released ${r.year}` : 'Release year unknown' }))));
      });
      const noneInput = h('input', { type: 'radio', name: 'cover-choice', id: 'cover-choice-none', value: 'none', class: 'cover-radio' });
      noneInput.addEventListener('change', () => { if (noneInput.checked) chooseNone(); });
      fragment.append(h('label', { class: 'cover-option cover-option-none', for: 'cover-choice-none' },
        noneInput, h('span', { class: 'cover-name' },
          h('span', { class: 'cover-title', text: 'None of these' }),
          h('span', { class: 'cover-year', text: 'Use the initials tile instead' }))));
      d.resultList.replaceChildren(fragment);
      d.results.hidden = false;
    }

    async function findCovers() {
      if (busy) return; // rapid repeated clicks
      const title = d.title.value.trim();
      if (!title) {
        setFieldError('title', 'Enter a title first, then choose Find cover.');
        d.title.focus();
        return;
      }

      const seq = ++searchSeq;
      setBusy(true);
      showStatus('Looking for cover art…');
      announce('Looking for cover art…');
      const result = await igdb.search(title);
      if (seq !== searchSeq || !d.dialog.open) return; // closed, or title changed meanwhile
      setBusy(false);

      // 'none' (nothing found) is not an error here: it falls through to the message below.
      if (!result.ok && result.error !== 'none') {
        // Inside the dialog we explain inline instead of stacking a toast behind it.
        d.results.hidden = true;
        showStatus(igdb.errorText(result.error));
        announce(igdb.errorText(result.error));
        return;
      }
      // A match without a picture is no use as a cover, so only show ones with one.
      const withCovers = result.ok ? result.results.filter((r) => r.cover) : [];
      if (!withCovers.length) {
        d.results.hidden = true;
        showStatus(`No cover found for “${title}”. Paste a link instead, or leave it blank.`);
        announce(`No cover found for ${title}`);
        return;
      }
      renderResults(withCovers);
      const n = withCovers.length;
      showStatus(`${plural(n, 'match', 'matches')} found. Pick the right game below.`);
      announce(`Found ${plural(n, 'possible cover')} for ${title}. Use the arrow keys to choose one`);
      const checked = d.resultList.querySelector('input:checked') || d.resultList.querySelector('input');
      if (checked) checked.focus();
    }

    /* ----- Open / close ----- */
    function resetForm() {
      d.form.reset();
      FIELD_KEYS.forEach((key) => setFieldError(key, ''));
      chosen = { url: '', result: null };
      skipAuto = false;
      clearResults();
    }

    function show() {
      if (typeof d.dialog.showModal === 'function') d.dialog.showModal();
      else d.dialog.setAttribute('open', '');
      d.title.focus();
    }

    function openAdd(trigger) {
      if (!ready || d.dialog.open) return;
      mode = 'add';
      editingId = null;
      opener = trigger || document.activeElement;
      openerCardId = null;
      resetForm();
      d.heading.textContent = 'Add a game';
      if (d.submit) d.submit.textContent = 'Save game';
      show();
    }

    /** returnTo: 'details' when opened from the details dialog, so focus goes back to the title button. */
    function openEdit(game, trigger, { returnTo = 'edit' } = {}) {
      if (!ready || !game || d.dialog.open) return;
      mode = 'edit';
      editingId = game.id;
      opener = trigger || document.activeElement;
      openerCardId = game.id;
      returnRole = returnTo;
      resetForm();
      d.heading.textContent = 'Edit game';
      if (d.submit) d.submit.textContent = 'Save changes';
      d.title.value = game.title;
      platformBoxes().forEach((box) => { box.checked = game.platforms.includes(box.value); });
      d.status.value = game.status;
      d.cover.value = game.cover;
      chosen = { url: game.cover, result: null };
      show();
      d.title.select();
    }

    function onSubmit(e) {
      e.preventDefault();
      const result = validate();
      if (!result.ok) { result.firstInvalid.focus(); return; }
      const v = result.values;
      const fields = {
        title: v.title,
        platforms: v.platforms,
        status: v.status,
        cover: v.cover,
      };

      let game;
      if (mode === 'edit') {
        game = data.update(editingId, fields);
        if (!game) {
          d.dialog.close('missing');
          showToast({ type: 'error', message: 'That game was deleted, possibly in another tab, so the changes were not saved.' });
          return;
        }
      } else {
        game = data.add(fields);
        if (!game) return;
      }

      // A match picked from the list brings its details too (release date,
      // developers, summary…), so the details dialog won't need to look it up.
      if (chosen.result && v.cover && v.cover === chosen.url) game = igdb.applyResult(game.id, chosen.result) || game;

      const wantAuto = !v.cover && !skipAuto;
      const savedMode = mode;
      d.dialog.close('saved');
      if (onSaved) onSaved(game, savedMode);
      // The game is saved and shown already; the cover arrives later (or never).
      if (wantAuto) igdb.autoFill(game.id);
    }

    function onClose() {
      searchSeq += 1; // forget any search that is still running
      setBusy(false);
      // The Edit button was rebuilt by render(), so find the new one for the same card.
      let target = opener && opener.isConnected ? opener : null;
      if (!target && openerCardId) {
        target = document.querySelector(`.game-card[data-id="${CSS.escape(openerCardId)}"] [data-role="${CSS.escape(returnRole)}"]`);
      }
      if (target) target.focus({ preventScroll: true });
      else focusFallback();
    }

    function setup({ onSaved: callback } = {}) {
      d.dialog = document.getElementById('game-dialog');
      d.form = document.getElementById('game-form');
      if (!d.dialog || !d.form) return false;
      d.heading = document.getElementById('game-dialog-title');
      d.title = document.getElementById('game-title');
      d.platforms = document.getElementById('game-platforms');
      d.status = document.getElementById('game-status');
      d.cover = document.getElementById('game-cover');
      d.cancel = document.getElementById('game-cancel');
      d.submit = d.form.querySelector('button[type="submit"]');
      d.findBtn = document.getElementById('find-cover-btn');
      d.hint = document.getElementById('cover-hint');
      d.coverStatus = document.getElementById('cover-status');
      d.results = document.getElementById('cover-results');
      d.resultList = document.getElementById('cover-result-list');
      if (!d.title || !d.platforms || !d.status || !d.cover || !d.heading) return false;
      onSaved = callback || null;
      ready = true;

      linkErrors();
      d.form.addEventListener('submit', onSubmit);
      FIELD_KEYS.forEach((key) => {
        const field = fieldFor(key);
        if (!field) return;
        // Checkboxes: only clear the error once at least one is ticked again.
        if (key === 'platforms') field.addEventListener('change', () => { if (checkedPlatforms().length) setFieldError(key, ''); });
        else field.addEventListener('input', () => setFieldError(key, ''));
      });
      // A new title makes old search results meaningless.
      d.title.addEventListener('input', () => { if (d.results && !d.results.hidden) clearResults(); skipAuto = false; });
      // Typing your own link un-picks the chosen match.
      d.cover.addEventListener('input', () => {
        if (d.cover.value.trim() !== chosen.url) {
          chosen = { url: '', result: null };
          if (d.resultList) d.resultList.querySelectorAll('input').forEach((r) => { r.checked = false; });
        }
        skipAuto = false;
      });
      if (d.findBtn) d.findBtn.addEventListener('click', findCovers);
      if (d.cancel) d.cancel.addEventListener('click', () => d.dialog.close('cancel'));
      d.dialog.addEventListener('click', (e) => { if (e.target === d.dialog) d.dialog.close('cancel'); });
      d.dialog.addEventListener('close', onClose);
      return true;
    }

    return { setup, openAdd, openEdit, isOpen: () => Boolean(d.dialog && d.dialog.open), isReady: () => ready };
  })();

  /* ---------- Game details dialog ----------
     One native <dialog>, built the first time it is needed and reused.
     Opening it:
       1. shows what we already know (title, platforms, status, cover) at once,
       2. if the game has never been looked up (igdbId is null), shows a
          shimmer and asks IGDB, then SAVES the details onto the game so the
          lookup never happens again for it,
       3. "Not the right game?" lists up to 5 matches as radio buttons;
          picking one replaces the saved details,
       4. once the game has an igdbId, "More like this" lists up to 10
          similar games, each with an "Add to Backlog" button.
     All text goes in with textContent (through h()), never innerHTML.       */
  const details = (() => {
    const ui = {};
    let built = false;
    let gameId = null;
    let opener = null;      // the title button that opened the dialog
    let handoff = false;    // true while Edit takes over, so closing doesn't steal focus back
    let loadSeq = 0;        // bumps on every new load and on close: older answers are then stale
    let matches = [];       // results for "Not the right game?"
    let matchLoading = false;
    let announceTimer = 0;
    // "More like this". similarFor is the IGDB id the row was loaded for (null:
    // nothing loaded yet); similarSeq works like loadSeq, so an answer that
    // arrives after the dialog closed or moved to another game is ignored.
    const similar = { forId: null, seq: 0, results: [], timer: 0 };

    /* ----- Formatting ----- */
    function formatDate(date, opts, timeZone) {
      try { return new Intl.DateTimeFormat('en-US', { ...opts, timeZone }).format(date); } catch (_) { return ''; }
    }

    /** "2022-02-25" -> "February 25, 2022"; "2022-02" -> "February 2022"; "2022" -> "2022". */
    function formatRelease(value) {
      const [y, m, d] = String(value || '').split('-').map(Number);
      if (!y) return '';
      if (!m) return String(y);
      // UTC on both sides, so the day can't shift in time zones west of London.
      const date = new Date(Date.UTC(y, m - 1, d || 1));
      return formatDate(date, d ? { year: 'numeric', month: 'long', day: 'numeric' } : { year: 'numeric', month: 'long' }, 'UTC') || value;
    }

    const formatAdded = (ms) => formatDate(new Date(ms), { year: 'numeric', month: 'long', day: 'numeric' });

    /* ----- Build once ----- */
    function fact(label) {
      const dt = h('dt', { text: label });
      const dd = h('dd');
      return { row: h('div', { class: 'details-fact' }, dt, dd), dt, dd };
    }

    function build() {
      ui.cover = h('div', { class: 'details-cover', 'aria-hidden': 'true' });
      ui.title = h('h2', { id: 'details-title', class: 'details-title', tabindex: '-1' });
      ui.platforms = h('p', { class: 'details-platforms' });
      ui.status = h('span', { class: 'status-badge' });
      ui.favorite = h('span', { class: 'details-fav' }, h('span', { 'aria-hidden': 'true', text: '★' }), ' Favorite');
      ui.facts = {
        released: fact('Released'),
        developers: fact('Developer'),
        publishers: fact('Publisher'),
        genres: fact('Genres'),
        added: fact('Added'),
      };
      ui.factList = h('dl', { class: 'details-facts' }, ...Object.values(ui.facts).map((f) => f.row));
      ui.shimmer = h('div', { class: 'details-shimmer', 'aria-hidden': 'true', hidden: true });
      ui.message = h('p', { class: 'details-message' });
      ui.retry = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Retry' });
      ui.notice = h('div', { class: 'details-notice', hidden: true }, ui.message, ui.retry);
      ui.summaryText = h('p', { class: 'details-summary-text' });
      ui.summary = h('section', { class: 'details-summary', 'aria-labelledby': 'details-about' },
        h('h3', { id: 'details-about', text: 'About' }), ui.summaryText);
      ui.body = h('div', { class: 'details-body' }, ui.factList, ui.shimmer, ui.notice, ui.summary);

      ui.matchBtn = h('button', {
        type: 'button', class: 'btn btn-secondary', 'aria-expanded': 'false', 'aria-controls': 'details-matches',
        text: 'Not the right game?',
      });
      ui.matchStatus = h('p', { class: 'cover-status', hidden: true });
      ui.matchList = h('div', { class: 'cover-result-list' });
      ui.matches = h('fieldset', { id: 'details-matches', class: 'cover-results', hidden: true },
        h('legend', { text: 'Choose the right game' }), ui.matchList);

      // "More like this": heading, a status line (empty / error + Retry), and
      // the row. The row is a scrollable region, so it gets tabindex="0":
      // keyboard users can focus it and scroll it with the arrow keys.
      ui.similarMessage = h('p', { class: 'details-message' });
      ui.similarRetry = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Retry' });
      ui.similarNotice = h('div', { class: 'details-notice', hidden: true }, ui.similarMessage, ui.similarRetry);
      ui.similarList = h('ul', { class: 'similar-list' });
      ui.similarRow = h('div', { class: 'similar-row', role: 'region', tabindex: '0' }, ui.similarList);
      ui.similar = h('section', { class: 'details-similar', 'aria-labelledby': 'details-similar-title', hidden: true },
        h('h3', { id: 'details-similar-title', text: 'More like this' }), ui.similarNotice, ui.similarRow);

      ui.edit = h('button', { type: 'button', class: 'btn btn-secondary', 'aria-haspopup': 'dialog', text: 'Edit' });
      ui.close = h('button', { type: 'button', class: 'btn btn-primary', text: 'Close' });

      ui.dialog = h('dialog', { class: 'details-dialog', 'aria-labelledby': 'details-title' },
        h('div', { class: 'details-inner' },
          h('div', { class: 'details-hero' },
            ui.cover,
            h('div', { class: 'details-head' }, ui.title, ui.platforms,
              h('div', { class: 'details-badges' }, ui.status, ui.favorite))),
          ui.body,
          h('div', { class: 'details-match' }, ui.matchBtn, ui.matchStatus, ui.matches),
          ui.similar,
          // IGDB asks for a visible credit wherever its data is shown.
          h('p', { class: 'details-credit' }, 'Game data from ', h('a', { href: 'https://www.igdb.com', text: 'IGDB.com' })),
          h('div', { class: 'dialog-actions' }, ui.edit, ui.close)));

      ui.close.addEventListener('click', () => ui.dialog.close());
      // The dialog has no padding of its own, so a click whose target is the
      // <dialog> itself landed on the backdrop.
      ui.dialog.addEventListener('click', (e) => { if (e.target === ui.dialog) ui.dialog.close(); });
      ui.dialog.addEventListener('close', onClose);
      ui.edit.addEventListener('click', openEditor);
      ui.retry.addEventListener('click', () => load());
      ui.matchBtn.addEventListener('click', toggleMatches);
      ui.matchList.addEventListener('change', onPickMatch);
      ui.similarRetry.addEventListener('click', () => {
        const game = data.find(gameId);
        if (game && game.igdbId) loadSimilar(game, { useCache: false });
      });
      ui.similarList.addEventListener('click', onSimilarClick); // one listener for every card
      // Data changed (a lookup saved, another tab edited or deleted the game,
      // a "More like this" game was added or undone): refresh or close.
      on('games', () => {
        if (!ui.dialog.open) return;
        const game = data.find(gameId);
        if (!game) { ui.dialog.close(); return; }
        renderGame(game);
        // While the details are still loading, load() starts "More like this" itself when it finishes.
        if (!ui.body.hasAttribute('aria-busy')) syncSimilar(game);
      });

      document.body.append(ui.dialog);
      built = true;
    }

    /* ----- Render ----- */
    function setFact(key, value, label) {
      const f = ui.facts[key];
      f.dd.textContent = value || '';
      if (label) f.dt.textContent = label;
      f.row.hidden = !value; // empty fields are hidden, not shown blank
    }

    function renderCover(game) {
      // Only rebuild when the picture changed, so a refresh doesn't flicker.
      if (ui.cover.dataset.for === `${game.title}|${game.cover}`) return;
      ui.cover.dataset.for = `${game.title}|${game.cover}`;
      // Same idea as the cards: gradient + initials underneath, the image on top.
      ui.cover.replaceChildren(h('div', { class: `card-fallback hue-${hashString(game.title) % 4}`, text: initials(game.title) }));
      if (game.cover) {
        const img = h('img', { class: 'details-img', alt: '', decoding: 'async', referrerpolicy: 'no-referrer', src: game.cover });
        img.addEventListener('error', () => img.remove(), { once: true }); // broken link: the initials show
        ui.cover.append(img);
      }
    }

    function renderGame(game) {
      renderCover(game);
      ui.title.textContent = game.title;
      ui.platforms.replaceChildren(
        h('span', { class: 'sr-only', text: game.platforms.length > 1 ? 'Platforms: ' : 'Platform: ' }), platformText(game));
      const info = STATUS_INFO[game.status];
      ui.status.className = `status-badge status-${game.status}`;
      ui.status.replaceChildren(h('span', { class: 'sr-only', text: 'Status: ' }),
        h('span', { 'aria-hidden': 'true', text: info.icon }), ` ${info.label}`);
      ui.favorite.hidden = !game.favorite;

      setFact('released', formatRelease(game.releaseDate));
      setFact('developers', game.developers.join(', '), game.developers.length > 1 ? 'Developers' : 'Developer');
      setFact('publishers', game.publishers.join(', '), game.publishers.length > 1 ? 'Publishers' : 'Publisher');
      setFact('genres', game.genres.join(', '), game.genres.length === 1 ? 'Genre' : 'Genres');
      setFact('added', formatAdded(game.addedAt));
      ui.summaryText.textContent = game.summary;
      ui.summary.hidden = !game.summary;

      // "Not the right game?" only makes sense once a match was saved.
      ui.matchBtn.hidden = game.igdbId === null;
      // Edit needs the Add/Edit dialog, which a page sets up with gameDialog.setup().
      ui.edit.hidden = !gameDialog.isReady();
    }

    /** Placeholder bars with a moving sheen while details load. The sheen is
        pure movement, so with reduced motion animate() skips it: static bars. */
    function showShimmer(on) {
      ui.shimmer.hidden = !on;
      if (on) ui.body.setAttribute('aria-busy', 'true');
      else ui.body.removeAttribute('aria-busy');
      // Removing the bars also ends their endless animations.
      ui.shimmer.replaceChildren();
      if (!on) return;
      ['70%', '45%', '60%', '100%', '92%', '80%'].forEach((width, i) => {
        const bar = h('span', { class: 'shimmer-line' });
        bar.style.width = width;
        ui.shimmer.append(bar);
        animate(bar, [{ backgroundPosition: '100% 0' }, { backgroundPosition: '-100% 0' }],
          { duration: 1400, delay: i * 60, iterations: Infinity, easing: 'linear', fill: 'none' });
      });
    }

    function setNotice(text, withRetry = false) {
      ui.message.textContent = text || '';
      ui.retry.hidden = !withRetry;
      ui.notice.hidden = !text;
    }

    /* ----- Lookup ----- */
    async function load() {
      const game = data.find(gameId);
      if (!game) return;
      const { id, title } = game;
      const seq = ++loadSeq;
      setNotice('');
      showShimmer(true);
      announce(`Loading details for ${title}`);

      // igdb.search() reuses a request that is already running for the same
      // title, so repeated clicks never send the same request twice.
      const result = await igdb.search(title);

      // Save first, even if the dialog was closed meanwhile, so this game is never looked up again.
      if (result.ok && result.results.length) {
        const current = data.find(id);
        if (current && current.igdbId === null) igdb.applyResult(id, igdb.bestMatch(title, result.results));
      }
      if (seq !== loadSeq || !ui.dialog.open || gameId !== id) return; // stale: the dialog moved on

      showShimmer(false);
      if (!result.ok || !result.results.length) {
        const message = igdb.errorText(result.ok ? 'none' : result.error);
        setNotice(message, true);
        announce(`Couldn't load details. ${message}`);
        return;
      }
      matches = result.results;
      const saved = data.find(id);
      announce('Details loaded');
      if (saved) { renderGame(saved); syncSimilar(saved); } // details are ready: "More like this" may start
    }

    /* ----- "Not the right game?" ----- */
    function renderMatches(game) {
      ui.matchList.replaceChildren(...matches.map((r, i) => {
        const id = `details-match-${i}`;
        const input = h('input', {
          type: 'radio', name: 'details-match', id, value: String(r.id), class: 'cover-radio', checked: r.id === game.igdbId,
        });
        let thumb = h('span', { class: 'cover-thumb cover-thumb-missing', 'aria-hidden': 'true' });
        if (r.cover) {
          thumb = h('img', { class: 'cover-thumb', alt: '', width: '48', height: '64', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: r.cover });
          thumb.addEventListener('error', () => {
            thumb.replaceWith(h('span', { class: 'cover-thumb cover-thumb-missing', 'aria-hidden': 'true' }));
          }, { once: true });
        }
        return h('label', { class: 'cover-option', for: id }, input, thumb,
          h('span', { class: 'cover-name' },
            h('span', { class: 'cover-title', text: r.name }),
            h('span', { class: 'cover-year', text: r.year ? `Released ${r.year}` : 'Release year unknown' })));
      }));
    }

    async function toggleMatches() {
      if (matchLoading) return; // a lookup for the list is already running
      if (ui.matchBtn.getAttribute('aria-expanded') === 'true') {
        ui.matches.hidden = true;
        ui.matchStatus.hidden = true;
        ui.matchBtn.setAttribute('aria-expanded', 'false');
        return;
      }
      const game = data.find(gameId);
      if (!game) return;
      ui.matchBtn.setAttribute('aria-expanded', 'true');
      if (!matches.length) matches = igdb.getCached(game.title) || [];
      if (!matches.length) {
        const { id } = game;
        const seq = loadSeq;
        matchLoading = true;
        ui.matchBtn.setAttribute('aria-disabled', 'true');
        ui.matchStatus.textContent = 'Looking for other matches…';
        ui.matchStatus.hidden = false;
        announce('Looking for other matches');
        const result = await igdb.search(game.title);
        matchLoading = false;
        ui.matchBtn.removeAttribute('aria-disabled');
        if (seq !== loadSeq || !ui.dialog.open || gameId !== id) return;
        if (!result.ok || !result.results.length) {
          // The button itself works as "try again": press it twice.
          ui.matchBtn.setAttribute('aria-expanded', 'false');
          ui.matchStatus.textContent = igdb.errorText(result.ok ? 'none' : result.error);
          announce(ui.matchStatus.textContent);
          return;
        }
        matches = result.results;
      }
      ui.matchStatus.hidden = true;
      renderMatches(data.find(gameId) || game);
      ui.matches.hidden = false;
      const first = ui.matchList.querySelector('input:checked') || ui.matchList.querySelector('input');
      if (first) first.focus();
      announce(`${plural(matches.length, 'possible match', 'possible matches')}. Use the arrow keys to choose one`);
    }

    function onPickMatch(e) {
      const input = e.target.closest('input[type="radio"]');
      if (!input || !input.checked) return;
      const result = matches.find((r) => String(r.id) === input.value);
      if (!result || !igdb.applyResult(gameId, result)) return;
      // Arrow keys pick as they move, so wait until they settle before speaking.
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => announce(`Details updated to ${result.name}`), 500);
    }

    /* ----- "More like this" -----
       Flow: syncSimilar(game) decides what to do whenever the dialog shows a
       game (on open, after a lookup, after any data change):
         - no igdbId          -> the whole section is hidden
         - same igdbId as now -> only the Add / "In your library" parts change
         - a new igdbId       -> loadSimilar(): saved list, or shimmer + request
       Every card's button is handled by ONE click listener on the <ul>. */

    /** Short inline text for a failed request (the toasts are for background jobs). */
    const similarError = (kind) => (kind === 'offline'
      ? "You're offline, so similar games can't be loaded right now."
      : igdb.errorText(kind));

    function setSimilarNotice(text, withRetry = false) {
      ui.similarMessage.textContent = text || '';
      ui.similarRetry.hidden = !withRetry;
      ui.similarNotice.hidden = !text;
      ui.similarRow.hidden = Boolean(text); // a message replaces the row
    }

    /** Forget everything about the row and hide it. Also makes any request still running stale. */
    function hideSimilar() {
      similar.seq += 1;
      clearTimeout(similar.timer);
      similar.forId = null;
      similar.results = [];
      ui.similarList.replaceChildren(); // removing the placeholders also ends their endless shimmer
      ui.similarRow.removeAttribute('aria-busy');
      setSimilarNotice('');
      ui.similar.hidden = true;
    }

    function syncSimilar(game) {
      if (!game.igdbId) { hideSimilar(); return; }
      ui.similarRow.setAttribute('aria-label', `Games similar to ${game.title}`);
      if (similar.forId === game.igdbId) { refreshOwned(); return; }
      // First load for this dialog: right away. A different match picked in
      // "Not the right game?": the arrow keys pick as they move, so wait until
      // they settle instead of sending a request for every step.
      loadSimilar(game, { delay: similar.forId === null ? 0 : 600 });
    }

    /** Four grey cards with a moving sheen. With reduced motion animate() skips the sheen. */
    function showSimilarPlaceholders() {
      ui.similarRow.setAttribute('aria-busy', 'true');
      ui.similarList.replaceChildren(...[0, 1, 2, 3].map((i) => {
        const card = h('li', { class: 'similar-card is-placeholder', 'aria-hidden': 'true' },
          h('span', { class: 'similar-cover shimmer-line' }),
          h('span', { class: 'shimmer-line' }),
          h('span', { class: 'shimmer-line is-short' }));
        card.querySelectorAll('.shimmer-line').forEach((bar) => {
          animate(bar, [{ backgroundPosition: '100% 0' }, { backgroundPosition: '-100% 0' }],
            { duration: 1400, delay: i * 80, iterations: Infinity, easing: 'linear', fill: 'none' });
        });
        return card;
      }));
    }

    async function loadSimilar(game, { useCache = true, delay = 0 } = {}) {
      const { igdbId } = game;
      const seq = ++similar.seq;
      clearTimeout(similar.timer);
      // Retry is about to disappear: if it had focus, keep focus in this section.
      const retryHadFocus = ui.similarNotice.contains(document.activeElement);
      similar.forId = igdbId;
      similar.results = [];
      ui.similar.hidden = false;
      setSimilarNotice('');
      if (retryHadFocus) ui.similarRow.focus({ preventScroll: true });

      // A list saved in the last 7 days shows at once: no shimmer, no "Loading".
      const cached = useCache ? igdb.getSimilarCached(igdbId) : null;
      let result = cached ? { ok: true, results: cached } : null;
      if (!result) {
        showSimilarPlaceholders();
        announce('Loading similar games');
        if (delay) await sleep(delay);
        if (seq !== similar.seq) return; // another match was picked during the wait
        // igdb.similar() reuses a request already running for the same id.
        result = await igdb.similar(igdbId, { useCache });
      }

      // Stale? The dialog closed, opened another game, or this game's match changed.
      const current = data.find(gameId);
      if (seq !== similar.seq || !ui.dialog.open || !current || current.igdbId !== igdbId) return;

      ui.similarRow.removeAttribute('aria-busy');
      if (!result.ok) {
        ui.similarList.replaceChildren();
        const message = similarError(result.error);
        setSimilarNotice(message, true);
        announce(`Couldn't load similar games. ${message}`);
        return;
      }
      if (!result.results.length) {
        ui.similarList.replaceChildren();
        setSimilarNotice('No similar games found.');
        announce('No similar games found');
        return;
      }
      similar.results = result.results;
      renderSimilar();
      announce(plural(result.results.length, 'similar game'));
    }

    function renderSimilar() {
      const cards = similar.results.map(similarCard);
      ui.similarList.replaceChildren(...cards);
      ui.similarRow.scrollLeft = 0;
      // Short stagger: each card starts 45ms after the one before it. With
      // reduced motion, animate() keeps only the fade and drops the delay.
      cards.forEach((card, i) => {
        animate(card, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
          { duration: 220, delay: i * 45 });
      });
    }

    function similarCard(r) {
      // Same idea as the game cards: gradient + initials underneath, the cover on top.
      const cover = h('div', { class: 'similar-cover', 'aria-hidden': 'true' },
        h('div', { class: `card-fallback hue-${hashString(r.name) % 4}`, text: initials(r.name) }));
      if (r.cover) {
        const img = h('img', { class: 'similar-img', alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: r.cover });
        img.addEventListener('error', () => img.remove(), { once: true }); // broken link: the initials show
        cover.append(img);
      }
      const year = r.year
        ? h('p', { class: 'similar-year' }, h('span', { class: 'sr-only', text: 'Released ' }), r.year)
        : h('p', { class: 'similar-year', text: 'Release year unknown' });
      return h('li', { class: 'similar-card', dataset: { igdbId: String(r.id) } },
        cover,
        h('p', { class: 'similar-name', text: r.name }),
        year,
        h('div', { class: 'similar-action' }, similarAction(r)));
    }

    /** "Add to Backlog", or "In your library" (icon + words) when it's already there. */
    function similarAction(r) {
      if (igdb.findOwned(r)) {
        // tabindex="-1": not a Tab stop, but focus can be parked here after
        // the button it replaces is pressed, so keyboard users don't lose their place.
        return h('span', { class: 'similar-owned', tabindex: '-1', dataset: { state: 'owned' } },
          icon(ICONS.check, 'btn-icon'), 'In your library');
      }
      return h('button', {
        type: 'button', class: 'btn btn-secondary similar-add', 'aria-label': `Add ${r.name} to Backlog`,
        dataset: { state: 'add', igdbId: String(r.id) },
      }, 'Add to Backlog');
    }

    /** Swap each card's button / "In your library" if the library changed. Focus follows the swap. */
    function refreshOwned() {
      ui.similarList.querySelectorAll('.similar-card[data-igdb-id]').forEach((card) => {
        const r = similar.results.find((x) => String(x.id) === card.dataset.igdbId);
        const slot = card.querySelector('.similar-action');
        if (!r || !slot) return;
        const want = igdb.findOwned(r) ? 'owned' : 'add';
        const shown = slot.firstElementChild;
        if (shown && shown.dataset.state === want) return;
        const hadFocus = slot.contains(document.activeElement);
        const next = similarAction(r);
        slot.replaceChildren(next);
        if (hadFocus) next.focus({ preventScroll: true });
      });
    }

    function onSimilarClick(e) {
      const btn = e.target.closest('button.similar-add');
      if (!btn || btn.dataset.state !== 'add') return; // 'adding': a rapid second click
      const result = similar.results.find((r) => String(r.id) === btn.dataset.igdbId);
      if (!result) return;
      // Added meanwhile (in another tab, or by hand)? Just show "In your library".
      if (igdb.findOwned(result)) { refreshOwned(); return; }
      btn.dataset.state = 'adding';
      const game = data.add(igdb.toGameFields(result, 'backlog'));
      if (!game) { btn.dataset.state = 'add'; return; }
      // data.add() tells nobody, so emit 'games': the page re-renders its
      // cards, and this dialog's listener swaps the button (refreshOwned).
      emit('games', { reason: 'update', id: game.id });
      showToast({
        message: `${game.title} added to Backlog.`,
        actionLabel: 'Undo',
        onAction: () => undoAdd(game.id, result.id, game.title),
      });
    }

    function undoAdd(id, igdbId, title) {
      if (!data.remove(id)) return; // already deleted, maybe in another tab
      emit('games', { reason: 'update', id });
      announce(`${title} removed from your library`);
      if (!ui.dialog.open) return;
      // If Undo was pressed in the toast, focus went to the fallback when the
      // toast closed. Put it on this game's "Add to Backlog" button instead.
      const active = document.activeElement;
      const fromToast = !active || active === document.body || active === overlayFallback() || els.toasts.contains(active);
      const btn = ui.similarList.querySelector(`.similar-card[data-igdb-id="${igdbId}"] .similar-add`);
      if (fromToast && btn) btn.focus({ preventScroll: true });
    }

    /** Where focus goes when a focused toast closes while this dialog is open. */
    const overlayFallback = () => (!ui.similar.hidden && !ui.similarRow.hidden ? ui.similarRow : ui.title);

    /* ----- Open / close ----- */
    function open(id, trigger) {
      const game = data.find(id);
      if (!game) return;
      if (!built) build();
      // Already open (a fast double click), or a very old browser.
      if (ui.dialog.open || typeof ui.dialog.showModal !== 'function') return;
      gameId = id;
      opener = trigger || null;
      handoff = false;
      matches = [];
      ui.matches.hidden = true;
      ui.matchStatus.hidden = true;
      ui.matchList.replaceChildren();
      ui.matchBtn.setAttribute('aria-expanded', 'false');
      setNotice('');
      showShimmer(false);
      hideSimilar(); // a fresh start: nothing from the last game shows
      renderGame(game);

      ui.dialog.showModal();
      // Toasts (Undo) and announcements must live inside the open modal dialog.
      hostOverlays(ui.dialog, overlayFallback);
      ui.dialog.scrollTop = 0;
      ui.title.focus(); // screen readers start at the game's name
      // Fade + slight scale (a plain fade with reduced motion), and fade the blurred backdrop.
      animate(ui.dialog, [{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 240 });
      animate(ui.dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, pseudoElement: '::backdrop' });

      // "More like this" waits for the game's own details: right away if it
      // has them, otherwise load() starts it once they are saved.
      if (game.igdbId === null) load();
      else syncSimilar(game);
    }

    /** The title button for the open game. The grid may have been rebuilt
        (a lookup saved a cover), so the original button can be gone. */
    function titleButton() {
      if (opener && opener.isConnected) return opener;
      return document.querySelector(`.game-card[data-id="${CSS.escape(gameId)}"] [data-role="details"]`);
    }

    function openEditor() {
      const game = data.find(gameId);
      if (!game || !gameDialog.isReady()) return;
      // Hand over to the Edit dialog. When it closes, focus returns to this
      // game's title button, even if saving rebuilds the cards again.
      handoff = true;
      ui.dialog.close();
      gameDialog.openEdit(game, titleButton(), { returnTo: 'details' });
    }

    function onClose() {
      loadSeq += 1; // a lookup still running will save its data, but won't touch the closed dialog
      clearTimeout(announceTimer);
      showShimmer(false);
      hideSimilar(); // makes a "More like this" request still running stale
      hostOverlays(null);
      if (handoff) { handoff = false; return; }
      // The cards may have been rebuilt while the dialog was open, so look the button up again.
      const target = gameId ? titleButton() : null;
      if (target) target.focus({ preventScroll: true });
      else focusFallback();
    }

    return { open, isOpen: () => Boolean(built && ui.dialog.open) };
  })();

  /* ---------- Confirm dialog (built on demand, removed after use) ---------- */
  let confirmOpen = false;
  function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
    if (confirmOpen) return Promise.resolve(false);
    const probe = document.createElement('dialog');
    if (typeof probe.showModal !== 'function') return Promise.resolve(window.confirm(`${title}\n\n${message}`));

    confirmOpen = true;
    return new Promise((resolve) => {
      const opener = document.activeElement;
      let answer = false;
      const cancel = h('button', { type: 'button', class: 'btn btn-secondary', text: cancelLabel });
      const ok = h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, text: confirmLabel });
      const dialog = h('dialog', {
        class: 'game-dialog confirm-dialog', 'aria-labelledby': 'confirm-title', 'aria-describedby': 'confirm-message',
      }, h('div', { class: 'confirm-body' },
        h('h2', { id: 'confirm-title', text: title }),
        h('p', { id: 'confirm-message', text: message }),
        h('div', { class: 'dialog-actions' }, cancel, ok)));

      cancel.addEventListener('click', () => dialog.close());
      ok.addEventListener('click', () => { answer = true; dialog.close(); });
      dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
      dialog.addEventListener('close', () => {
        dialog.remove();
        confirmOpen = false;
        if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
        else focusFallback();
        resolve(answer);
      }, { once: true });

      document.body.append(dialog);
      dialog.showModal();
      cancel.focus(); // the safe choice has focus first
    });
  }

  /* ---------- Edit profile dialog (built the first time it is needed) ----------
     Same validation pattern as the Add Game dialog: every field has an error
     line linked with aria-describedby, invalid fields get aria-invalid, and
     focus jumps to the first problem. The avatar at the top is a live preview. */
  const profileDialog = (() => {
    const ui = {};
    let built = false;
    let opener = null;
    let atLimit = false; // so "at the limit" is announced once, not on every key

    const colorRadios = () => [...ui.colors.querySelectorAll('input[type="radio"]')];
    const errorEl = {};

    function field(labelText, control, { required = false, hint = null, key }) {
      const error = h('p', { class: 'field-error', id: `profile-${key}-error`, hidden: true });
      errorEl[key] = error;
      const ids = [hint && hint.id, error.id].filter(Boolean).join(' ');
      control.setAttribute('aria-describedby', ids);
      return h('div', { class: 'field' },
        h('label', { for: control.id }, labelText, ' ',
          h('span', { class: required ? 'req' : 'opt', text: required ? '(required)' : '(optional)' })),
        control, hint, error);
    }

    function build() {
      ui.preview = buildAvatar(profile.get(), 'avatar-lg');
      ui.name = h('input', {
        type: 'text', id: 'profile-name', name: 'displayName', maxlength: String(PROFILE_LIMITS.displayName),
        autocomplete: 'nickname', required: true, spellcheck: 'false',
      });
      const nameHint = h('p', { class: 'field-hint', id: 'profile-name-hint', text: `Up to ${PROFILE_LIMITS.displayName} characters. Your initials make the avatar.` });

      // Radio group: each swatch has its colour name written next to it.
      ui.colors = h('fieldset', { class: 'choice-group avatar-group', id: 'profile-colors' },
        h('legend', { text: 'Avatar color' }),
        h('div', { class: 'avatar-options' }, ...AVATAR_COLORS.map((c) => h('label', { class: 'choice' },
          h('input', { type: 'radio', name: 'avatarColor', value: c.key }),
          h('span', { class: 'avatar avatar-swatch', 'aria-hidden': 'true', dataset: { avatar: c.key } }),
          h('span', { text: c.label })))));
      errorEl.avatarColor = h('p', { class: 'field-error', id: 'profile-avatarColor-error', hidden: true });
      ui.colors.setAttribute('aria-describedby', errorEl.avatarColor.id);
      ui.colors.append(errorEl.avatarColor);

      ui.platform = h('select', { id: 'profile-platform', name: 'favoritePlatform' },
        h('option', { value: '', text: 'No favorite' }),
        ...PLATFORMS.map((p) => h('option', { value: p, text: p })));

      ui.bio = h('textarea', { id: 'profile-bio', name: 'bio', rows: '3', maxlength: String(PROFILE_LIMITS.bio) });
      ui.count = h('p', { class: 'field-hint char-count', id: 'profile-bio-count' });

      ui.cancel = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Cancel' });
      ui.form = h('form', { class: 'dialog-form', novalidate: true },
        h('div', { class: 'profile-dialog-head' }, ui.preview, h('h2', { id: 'profile-dialog-title', text: 'Edit profile' })),
        field('Display name', ui.name, { required: true, hint: nameHint, key: 'displayName' }),
        h('div', { class: 'field' }, ui.colors),
        field('Favorite platform', ui.platform, { key: 'favoritePlatform' }),
        field('Bio', ui.bio, { hint: ui.count, key: 'bio' }),
        h('div', { class: 'dialog-actions' }, ui.cancel,
          h('button', { type: 'submit', class: 'btn btn-primary', text: 'Save profile' })));

      ui.dialog = h('dialog', { class: 'game-dialog profile-dialog', 'aria-labelledby': 'profile-dialog-title' }, ui.form);
      document.body.append(ui.dialog);

      ui.form.addEventListener('submit', onSubmit);
      ui.name.addEventListener('input', () => { setError('displayName', ''); updatePreview(); });
      ui.colors.addEventListener('change', () => { setError('avatarColor', ''); updatePreview(); });
      ui.bio.addEventListener('input', () => { setError('bio', ''); updateCount(); });
      ui.cancel.addEventListener('click', () => ui.dialog.close('cancel'));
      ui.dialog.addEventListener('click', (e) => { if (e.target === ui.dialog) ui.dialog.close('cancel'); });
      ui.dialog.addEventListener('close', onClose);
      built = true;
    }

    function setError(key, message) {
      const error = errorEl[key];
      if (error) { error.textContent = message || ''; error.hidden = !message; }
      if (key === 'avatarColor') {
        // aria-invalid isn't allowed on a fieldset, so the radios carry it (same as Platforms).
        colorRadios().forEach((r) => (message ? r.setAttribute('aria-invalid', 'true') : r.removeAttribute('aria-invalid')));
        ui.colors.toggleAttribute('data-invalid', Boolean(message));
        return;
      }
      const control = { displayName: ui.name, favoritePlatform: ui.platform, bio: ui.bio }[key];
      if (!control) return;
      if (message) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
    }

    const checkedColor = () => { const r = colorRadios().find((x) => x.checked); return r ? r.value : ''; };

    function updatePreview() {
      paintAvatar(ui.preview, {
        displayName: ui.name.value.trim() || 'Player',
        avatarColor: checkedColor() || 'mint',
      });
    }

    function updateCount() {
      const n = ui.bio.value.length;
      ui.count.textContent = `${n} of ${PROFILE_LIMITS.bio} characters`;
      const full = n >= PROFILE_LIMITS.bio;
      if (full && !atLimit) announce(`Bio is at the ${PROFILE_LIMITS.bio} character limit`);
      atLimit = full;
    }

    function validate() {
      const values = {
        displayName: ui.name.value.replace(/\s+/g, ' ').trim(),
        avatarColor: checkedColor(),
        favoritePlatform: ui.platform.value,
        bio: ui.bio.value.trim(),
      };
      const errors = {};
      if (!values.displayName) errors.displayName = 'Enter a display name.';
      else if (values.displayName.length > PROFILE_LIMITS.displayName) errors.displayName = `Use ${PROFILE_LIMITS.displayName} characters or fewer.`;
      if (!AVATAR_COLORS.some((c) => c.key === values.avatarColor)) errors.avatarColor = 'Choose an avatar color.';
      if (values.favoritePlatform && !PLATFORMS.includes(values.favoritePlatform)) errors.favoritePlatform = 'Choose a platform from the list.';
      if (values.bio.length > PROFILE_LIMITS.bio) errors.bio = `Use ${PROFILE_LIMITS.bio} characters or fewer.`;

      const order = [['displayName', ui.name], ['avatarColor', colorRadios()[0]], ['favoritePlatform', ui.platform], ['bio', ui.bio]];
      let firstInvalid = null;
      order.forEach(([key, control]) => {
        setError(key, errors[key] || '');
        if (errors[key] && !firstInvalid) firstInvalid = control;
      });
      return { ok: !firstInvalid, values, firstInvalid };
    }

    function onSubmit(e) {
      e.preventDefault();
      const result = validate();
      if (!result.ok) { result.firstInvalid.focus(); return; }
      const { ok } = profile.save(result.values);
      ui.dialog.close('saved');
      // If saving failed, profile.save() already showed an error toast that explains it.
      if (ok) showToast({ message: 'Profile saved.', key: 'profile', duration: 4000 });
    }

    function onClose() {
      const target = opener && opener.isConnected ? opener : null;
      opener = null;
      if (target) target.focus({ preventScroll: true });
      else focusFallback();
    }

    function open(trigger) {
      if (!built) build();
      if (ui.dialog.open || typeof ui.dialog.showModal !== 'function') return;
      opener = trigger || null;
      const p = profile.get();
      ['displayName', 'avatarColor', 'favoritePlatform', 'bio'].forEach((key) => setError(key, ''));
      ui.name.value = p.displayName;
      colorRadios().forEach((r) => { r.checked = r.value === p.avatarColor; });
      ui.platform.value = p.favoritePlatform;
      ui.bio.value = p.bio;
      atLimit = p.bio.length >= PROFILE_LIMITS.bio;
      updateCount();
      updatePreview();
      ui.dialog.showModal();
      ui.name.focus();
      ui.name.select();
      animate(ui.dialog, [{ opacity: 0, transform: 'translateY(16px) scale(0.98)' }, { opacity: 1, transform: 'none' }],
        { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }

    return { open, isOpen: () => Boolean(built && ui.dialog.open) };
  })();

  /* ---------- Profile menu (the avatar button at the bottom of the sidebar) ----------
     A menu button (aria-haspopup="menu") that opens a small panel:
       - next to the button on desktop (a popover),
       - as a bottom sheet on small screens.
     The panel shows the profile and some stats (plain text), then a list of
     menu items. Only the items are in role="menu"; the menu is labelled by the
     name and described by a one-sentence summary of the stats, so screen
     readers hear it all when focus lands on the first item.
     Keyboard: Up/Down/Home/End move, Escape or Tab closes, focus returns to
     the button. Only one item is ever reachable with Tab ("roving tabindex"). */
  const profileMenu = (() => {
    const desktopQuery = window.matchMedia(DESKTOP_QUERY);
    const ui = {};
    let built = false;
    let open = false;
    let closeSeq = 0; // a newer open cancels an older close animation

    const items = () => (ui.menu ? [...ui.menu.querySelectorAll('[role="menuitem"]')] : []);
    const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

    /* ----- The sidebar button ----- */
    function renderButton() {
      if (!els.profile) return;
      const p = profile.get();
      els.profile.setAttribute('aria-label', `Profile menu for ${p.displayName}`);
      paintAvatar(ui.btnAvatar, p);
      if (ui.btnName) ui.btnName.textContent = p.displayName;
    }

    function setupButton() {
      let btn = els.profile;
      if (!btn) return false;
      // Older page markup had a link here; swap it for a real button.
      if (btn.tagName !== 'BUTTON') {
        const replacement = h('button', { type: 'button', class: btn.className || 'profile-btn' });
        btn.replaceWith(replacement);
        btn = replacement;
        els.profile = btn;
      }
      btn.type = 'button';
      btn.setAttribute('aria-haspopup', 'menu');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', 'profile-menu');
      ui.btnAvatar = buildAvatar(profile.get(), 'profile-btn-avatar');
      ui.btnName = h('span', { class: 'profile-btn-name', 'aria-hidden': 'true' });
      btn.replaceChildren(ui.btnAvatar, ui.btnName);
      renderButton();

      // State lives in `open`, not the DOM, so rapid double-clicks just toggle cleanly.
      btn.addEventListener('click', () => (open ? close() : show()));
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!open) show({ focus: e.key === 'ArrowUp' ? 'last' : 'first' });
          else focusItem(e.key === 'ArrowUp' ? items().length - 1 : 0);
        }
      });
      return true;
    }

    /* ----- The panel ----- */
    function stat(label) {
      const value = h('dd', { text: '0' });
      return { value, node: h('div', { class: 'profile-stat' }, h('dt', { text: label }), value) };
    }

    function menuItem(tag, label, pathData, props = {}) {
      return h(tag, { role: 'menuitem', tabindex: '-1', class: 'profile-item', ...props },
        icon(pathData, 'nav-icon'), h('span', { class: 'profile-item-text', text: label }));
    }

    function build() {
      ui.backdrop = h('div', { class: 'profile-backdrop', hidden: true, 'aria-hidden': 'true' });
      ui.avatar = buildAvatar(profile.get(), 'avatar-lg');
      ui.name = h('p', { class: 'profile-menu-name', id: 'profile-menu-name' });
      ui.bio = h('p', { class: 'profile-menu-bio', hidden: true });
      ui.fav = h('p', { class: 'profile-menu-fav', hidden: true });
      ui.summary = h('p', { class: 'sr-only', id: 'profile-menu-summary' });

      ui.stats = {
        total: stat('Games'), completed: stat('Completed'), pct: stat('Completion'), favs: stat('Favorites'),
      };

      ui.edit = menuItem('button', 'Edit profile', ICONS.edit, { type: 'button' });
      ui.signInNote = h('span', { class: 'profile-item-note', id: 'profile-signin-note', text: 'Not available yet' });
      // Firebase Google sign-in will hook in here: profile.signIn() is the only call this row makes.
      ui.signIn = h('button', {
        type: 'button', role: 'menuitem', tabindex: '-1', class: 'profile-item profile-item-signin',
        'aria-disabled': 'true', 'aria-describedby': 'profile-signin-note',
      }, icon(ICONS.cloud, 'nav-icon'),
      h('span', { class: 'profile-item-text' }, h('span', { text: 'Sign in to sync across devices' }), ui.signInNote));

      ui.menu = h('div', {
        role: 'menu', id: 'profile-menu', class: 'profile-menu-items',
        'aria-labelledby': 'profile-menu-name', 'aria-describedby': 'profile-menu-summary',
      },
      ui.edit,
      menuItem('a', 'Settings', ICONS.settings, { href: 'settings.html' }),
      menuItem('a', 'About', ICONS.about, { href: 'about.html' }),
      h('div', { role: 'separator', class: 'profile-sep' }),
      ui.signIn);

      ui.panel = h('div', { class: 'profile-panel', id: 'profile-panel', hidden: true },
        h('div', { class: 'profile-menu-head' }, ui.avatar,
          h('div', { class: 'profile-menu-who' }, ui.name, ui.bio, ui.fav)),
        h('dl', { class: 'profile-stats', 'aria-hidden': 'true' }, // spoken via the summary instead
          ...Object.values(ui.stats).map((s) => s.node)),
        ui.summary,
        ui.menu);

      document.body.append(ui.backdrop, ui.panel);

      ui.panel.addEventListener('keydown', onMenuKeydown);
      ui.menu.addEventListener('click', onMenuClick);
      ui.backdrop.addEventListener('click', () => close());
      built = true;
    }

    function render() {
      if (!built) return;
      const p = profile.get();
      paintAvatar(ui.avatar, p);
      ui.name.textContent = p.displayName;
      ui.bio.textContent = p.bio;
      ui.bio.hidden = !p.bio;
      ui.fav.textContent = p.favoritePlatform ? `Favorite platform: ${p.favoritePlatform}` : '';
      ui.fav.hidden = !p.favoritePlatform;

      const games = data.all();
      const total = games.length;
      const completed = games.filter((g) => g.status === 'completed').length;
      const pct = total ? Math.round((completed / total) * 100) : 0;
      const favs = games.filter((g) => g.favorite).length;
      ui.stats.total.value.textContent = String(total);
      ui.stats.completed.value.textContent = String(completed);
      ui.stats.pct.value.textContent = `${pct}%`;
      ui.stats.favs.value.textContent = String(favs);
      ui.summary.textContent = `${plural(total, 'game')}, ${completed} completed (${pct}%), ${plural(favs, 'favorite')}.`
        + (p.bio ? ` ${p.bio}` : '');
    }

    /** Popover: just right of the sidebar, bottom edges lined up with the button. Sheet: CSS pins it to the bottom. */
    function position() {
      const style = ui.panel.style;
      if (ui.panel.dataset.layout === 'sheet') { style.left = ''; style.bottom = ''; return; }
      const btn = els.profile.getBoundingClientRect();
      const side = els.sidebar ? els.sidebar.getBoundingClientRect() : btn;
      style.left = `${Math.round(Math.max(side.right, btn.right) + 12)}px`;
      style.bottom = `${Math.max(12, Math.round(window.innerHeight - btn.bottom))}px`;
    }

    function focusItem(index) {
      const list = items();
      if (!list.length) return;
      const i = (index + list.length) % list.length;
      list.forEach((el, n) => el.setAttribute('tabindex', n === i ? '0' : '-1'));
      list[i].focus({ preventScroll: true });
    }

    function show({ focus = 'first' } = {}) {
      if (open || !els.profile) return;
      if (!built) build();
      open = true;
      closeSeq += 1;
      ui.panel.getAnimations().forEach((a) => a.cancel()); // a half-finished close must not win
      ui.backdrop.getAnimations().forEach((a) => a.cancel());

      const sheet = !desktopQuery.matches;
      ui.panel.dataset.layout = sheet ? 'sheet' : 'popover';
      render();
      ui.panel.hidden = false;
      ui.backdrop.hidden = !sheet;
      position();
      els.profile.setAttribute('aria-expanded', 'true');
      document.addEventListener('click', onOutsideClick, true);
      window.addEventListener('resize', onResize);

      // Movement plus fade; animate() keeps only the fade under reduced motion.
      const ease = 'cubic-bezier(.2,.8,.2,1)';
      if (sheet) {
        animate(ui.backdrop, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
        animate(ui.panel, [{ opacity: 0.6, transform: 'translateY(100%)' }, { opacity: 1, transform: 'none' }], { duration: 340, easing: ease });
      } else {
        animate(ui.panel, [{ opacity: 0, transform: 'translateX(-10px) scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: ease });
      }
      items().forEach((el, i) => animate(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 220, delay: 60 + i * 30, easing: ease }));

      focusItem(focus === 'last' ? items().length - 1 : 0);
    }

    function close({ returnFocus = true } = {}) {
      if (!open) return;
      open = false;
      const seq = ++closeSeq;
      els.profile.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', onOutsideClick, true);
      window.removeEventListener('resize', onResize);
      if (returnFocus) els.profile.focus({ preventScroll: true });

      const sheet = ui.panel.dataset.layout === 'sheet';
      const out = sheet
        ? [{ opacity: 1, transform: 'none' }, { opacity: 0.6, transform: 'translateY(100%)' }]
        : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-6px) scale(0.97)' }];
      Promise.all([
        animate(ui.panel, out, { duration: sheet ? 220 : 140, easing: 'ease-in', fill: 'forwards' }),
        sheet ? animate(ui.backdrop, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }) : null,
      ]).then(() => {
        if (seq !== closeSeq) return; // reopened in the meantime
        ui.panel.hidden = true;
        ui.backdrop.hidden = true;
        ui.panel.getAnimations().forEach((a) => a.cancel());
        ui.backdrop.getAnimations().forEach((a) => a.cancel());
      });
    }

    /* ----- Events ----- */
    function onOutsideClick(e) {
      if (ui.panel.contains(e.target) || (els.profile && els.profile.contains(e.target))) return;
      // Clicked something you can use (a link, a button)? Let it keep focus. Otherwise return focus to the button.
      const usable = e.target.closest && e.target.closest(FOCUSABLE);
      close({ returnFocus: !usable });
    }

    function onResize() {
      if (!open) return;
      const sheet = !desktopQuery.matches;
      if ((ui.panel.dataset.layout === 'sheet') !== sheet) close(); // crossed the 800px line
      else position();
    }

    function onMenuKeydown(e) {
      const list = items();
      const index = list.indexOf(document.activeElement);
      switch (e.key) {
        case 'ArrowDown': e.preventDefault(); focusItem(index + 1); break;
        case 'ArrowUp': e.preventDefault(); focusItem(index < 0 ? -1 : index - 1); break;
        case 'Home': e.preventDefault(); focusItem(0); break;
        case 'End': e.preventDefault(); focusItem(list.length - 1); break;
        case 'Escape': e.preventDefault(); e.stopPropagation(); close(); break;
        case 'Tab': e.preventDefault(); close(); break;
        case ' ':
          // Space activates buttons natively, but not links.
          if (document.activeElement && document.activeElement.tagName === 'A') { e.preventDefault(); document.activeElement.click(); }
          break;
        default:
      }
    }

    function onMenuClick(e) {
      const item = e.target.closest('[role="menuitem"]');
      if (!item) return;
      if (item === ui.signIn) {
        e.preventDefault();
        profile.signIn().then((result) => {
          if (result.ok) return; // Firebase: close the menu and refresh here.
          ui.signInNote.textContent = 'Coming soon';
          announce('Sign in to sync across devices is coming soon');
        });
        return; // a "disabled" row doesn't close the menu
      }
      if (item === ui.edit) {
        close({ returnFocus: false });
        profileDialog.open(els.profile); // the dialog returns focus to the button when it closes
        return;
      }
      close({ returnFocus: false }); // a link: the browser is about to leave this page
    }

    function setup() {
      if (!setupButton()) return;
      on('profile', () => { renderButton(); render(); });
      on('games', () => { if (open) render(); });
    }

    return { setup, close, isOpen: () => open };
  })();

  /* ======================================================================
     12. PAGE HELPERS
     ====================================================================== */

  /** Page-load entrance: everything in <main> marked data-enter, plus extras, in page order. */
  function runEntrance(extra = []) {
    const items = [...new Set([...document.querySelectorAll('main [data-enter]'), ...extra].filter(Boolean))];
    items.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    items.forEach((el, i) => {
      animate(el, [
        { opacity: 0, transform: 'translateY(16px)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 500, delay: Math.min(i, 8) * 70, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  }

  /** A soft dark ripple for mint buttons. */
  function addRipple(button) {
    if (!button) return;
    button.addEventListener('pointerdown', (e) => {
      if (motion.isReduced() || e.button > 0) return;
      const rect = button.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2;
      const dot = h('span', { class: 'ripple', 'aria-hidden': 'true' });
      dot.style.width = `${size}px`;
      dot.style.height = `${size}px`;
      dot.style.left = `${e.clientX - rect.left}px`;
      dot.style.top = `${e.clientY - rect.top}px`;
      button.append(dot);
      animate(dot, [
        { transform: 'translate(-50%, -50%) scale(0)', opacity: 0.7 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
      ], { duration: 550, easing: 'ease-out' }).then(() => dot.remove());
    });
  }

  function setupGlobalKeys() {
    document.addEventListener('keydown', (e) => {
      const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]');
      const dialogOpen = Boolean(document.querySelector('dialog[open]'));

      if (e.key === 'Escape') {
        if (nav.isOpen()) { e.preventDefault(); nav.closeNav(); return; }
        if (profileMenu.isOpen()) { e.preventDefault(); profileMenu.close(); return; }
        const toasts = els.toasts ? els.toasts.querySelectorAll('.toast') : [];
        if (!typing && !dialogOpen && toasts.length) {
          const newest = toasts[toasts.length - 1];
          if (newest.closeToast) newest.closeToast();
        }
      } else if (e.key === 'Tab' && nav.isOpen()) {
        nav.trapTab(e);
      } else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        // Ctrl/Cmd+Z runs the newest Undo, so keyboard users don't have to hunt for the toast.
        // Inside a dialog, only when that dialog is showing the toasts itself (see hostOverlays).
        const toastsInDialog = Boolean(els.toasts && els.toasts.closest('dialog[open]'));
        if (typing || (dialogOpen && !toastsInDialog) || !els.toasts) return;
        const withUndo = [...els.toasts.querySelectorAll('.toast')].filter((t) => t.runAction);
        const newest = withUndo[withUndo.length - 1];
        if (newest) { e.preventDefault(); newest.runAction(); }
      }
    });
  }

  /**
   * The sun/moon button in the sidebar, next to Profile. It is built here so
   * no page's HTML has to change. It is a toggle button: the label stays
   * "Dark mode" and aria-pressed says whether it is on. The icon shows the
   * current mode, so the state is never shown by colour alone.
   */
  function setupThemeToggle() {
    if (!els.sidebar || els.themeToggle) return;
    const btn = h('button', { type: 'button', class: 'theme-toggle', 'aria-label': 'Dark mode' },
      icon(ICONS.moon, 'theme-icon theme-icon-moon'),
      icon(ICONS.sun, 'theme-icon theme-icon-sun'));

    const sync = () => {
      const dark = theme.get() === 'dark';
      btn.setAttribute('aria-pressed', String(dark));
      btn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    };

    btn.addEventListener('click', () => {
      theme.toggle();
      announce(theme.get() === 'dark' ? 'Dark mode on' : 'Light mode on');
    });
    on('theme', sync); // Settings page, the device, or another tab changed it
    sync();

    if (els.profile && els.profile.parentElement === els.sidebar) els.sidebar.insertBefore(btn, els.profile);
    else els.sidebar.append(btn);
    els.themeToggle = btn;
  }

  function setupStorageSync() {
    window.addEventListener('storage', (e) => {
      try { if (e.storageArea && e.storageArea !== window.localStorage) return; } catch (_) { return; }
      const all = e.key === null; // localStorage.clear() in another tab
      if (all || e.key === KEYS.games) data.syncFromStorage();
      if (all || e.key === KEYS.rail) nav.syncRail();
      if (all || e.key === KEYS.motion) motion.apply();
      if (all || e.key === KEYS.theme || e.key === KEYS.mode) theme.apply();
      if (all || e.key === KEYS.view) emit('view', {});
      if (all || e.key === KEYS.profile) profile.syncFromStorage();
    });
  }

  /* ======================================================================
     13. START + PUBLIC API
     Each page calls OmniPlay.start(init). Shared setup runs first, then the page.
     ====================================================================== */
  let started = false;
  function start(pageInit) {
    if (started) return;
    started = true;
    const run = () => {
      safe('connect', connect);
      safe('legacy keys', () => LEGACY_KEYS.forEach((key) => storage.remove(key)));
      safe('motion', motion.apply);
      safe('theme', theme.apply);
      safe('profile', profile.load);
      safe('profile menu', profileMenu.setup); // before nav, which makes the button inert under the drawer
      safe('theme toggle', setupThemeToggle); // before nav, so the drawer can make it inert
      const info = safe('load', data.load) || { firstRun: false, recovered: false };
      safe('navigation', nav.setup);
      safe('keys', setupGlobalKeys);
      safe('storage sync', setupStorageSync);
      if (info.recovered) {
        showToast({
          type: 'error',
          message: "Your saved library couldn't be read, so the sample games were loaded. A backup of the old data was kept in this browser.",
          duration: 12000,
        });
      }
      if (typeof pageInit === 'function') safe('page', () => pageInit(info));
      // Sample covers (and replacing old RAWG covers): after the entrance animation.
      setTimeout(() => safe('auto covers', igdb.maybeAutoFill), 1200);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
    else run();
  }

  window.OmniPlay = Object.freeze({
    KEYS, PLATFORMS, STATUS_KEYS, STATUS_INFO, SEED_GAMES, ICONS, UNDO_MS, AVATAR_COLORS, PROFILE_LIMITS,
    h, icon, uid, debounce, sleep, storage, isValidCover, safe, plural, on,
    platformText, platformWords, isCrossPlatform, onPlatform, platformMatches,
    animate, motion, theme, announce, showToast, setFocusFallback,
    data,
    profile: Object.freeze({
      get: profile.get, save: profile.save, replace: profile.replace, sanitize: profile.sanitizeProfile,
      signIn: profile.signIn, isSignedIn: profile.isSignedIn,
    }),
    nav: { setRailCollapsed: nav.setRailCollapsed, isRailCollapsed: nav.isRailCollapsed },
    buildCard, renderCards, buildEmptyState, createCounter, setCounter, countByStatus, bindCardGrid,
    actions: { setStatus, toggleFavorite, deleteWithUndo, animateOut },
    celebrate, gameDialog, details, igdb, confirmDialog, runEntrance, addRipple, start,
  });
})();
