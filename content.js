(() => {
  'use strict';

  const root = document.documentElement;

  // Pages under /feed/ that hold the user's own things. Every other feed is blocked.
  const OWN_FEEDS = new Set(['you', 'library', 'history', 'playlists', 'downloads', 'channels']);
  const FEED_PAGES = new Set(['/', '/shorts', '/gaming', '/podcasts', '/playables', '/live']);

  // Assume "on" until storage answers, so a feed never flashes on screen.
  let enabled = true;
  // Until then, only hide things: never redirect or touch autoplay on a guess.
  let settingsLoaded = false;

  /* ---------------------------------------------------------------- routes */

  function isFeedPage(path) {
    const clean = path.replace(/\/+$/, '') || '/';
    if (FEED_PAGES.has(clean)) return true;
    const feed = clean.match(/^\/feed\/([^/]+)/);
    return Boolean(feed) && !OWN_FEEDS.has(feed[1]);
  }

  // "RD…" lists are endless mixes YouTube generates. "RDCLAK…" are real, fixed playlists.
  const isMix = (listId) => /^RD(?!CLAK)/.test(listId || '');

  // Some URLs carry a feed with them. Returns where to go instead, or null.
  function feedFreeUrl(url) {
    // Bare /shorts opens a random Short, so go to the focus screen instead.
    if (/^\/shorts\/?$/.test(url.pathname)) return '/';

    const short = url.pathname.match(/^\/shorts\/([\w-]+)/);
    if (short) return `/watch?v=${short[1]}`;

    if (url.pathname === '/watch' && isMix(url.searchParams.get('list'))) {
      const clean = new URL(url);
      ['list', 'start_radio', 'index', 'pp'].forEach((key) => clean.searchParams.delete(key));
      return clean.pathname + clean.search;
    }
    return null;
  }

  function apply() {
    const url = new URL(location.href);

    if (enabled && settingsLoaded) {
      const target = feedFreeUrl(url);
      if (target) {
        location.replace(target);
        return;
      }
    }

    const home = enabled && isFeedPage(url.pathname);
    root.toggleAttribute('data-yf-on', enabled);
    root.toggleAttribute('data-yf-home', home);
    root.toggleAttribute('data-yf-playlist', url.pathname === '/watch' && url.searchParams.has('list'));

    if (home) focusScreen.show();
    else focusScreen.hide();
    syncAutoplay();
  }

  /* -------------------------------------------------------------- autoplay */

  // Autoplay would jump to a recommended video. Switch it off while focus mode is on, and
  // put it back afterwards if it was this extension that switched it off.
  let restoreAutoplay = false;

  function syncAutoplay() {
    const toggle = document.querySelector('.ytp-autonav-toggle-button');
    if (!toggle || !settingsLoaded) return;
    const isOn = toggle.getAttribute('aria-checked') === 'true';

    if (enabled && isOn) {
      toggle.click();
      setRestoreAutoplay(true);
    } else if (!enabled && restoreAutoplay) {
      if (!isOn) toggle.click();
      setRestoreAutoplay(false);
    }
  }

  function setRestoreAutoplay(value) {
    if (restoreAutoplay === value) return;
    restoreAutoplay = value;
    chrome.storage.local.set({ restoreAutoplay: value });
  }

  // Media events don't bubble, but they can be captured. "timeupdate" repeats during playback,
  // which matters because the switch ignores clicks until the player has finished loading.
  document.addEventListener('timeupdate', syncAutoplay, true);

  // Shift+N is YouTube's shortcut for "next recommended video".
  window.addEventListener('keydown', (event) => {
    if (!enabled || !event.shiftKey || event.code !== 'KeyN') return;
    if (location.pathname !== '/watch' || root.hasAttribute('data-yf-playlist')) return;
    if (event.target.closest?.('input, textarea, [contenteditable]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  /* ------------------------------------------------------------- playlists */

  // Read from the user's own Playlists page, using the YouTube session already in this tab.
  async function loadPlaylists() {
    const response = await fetch('/feed/playlists', { credentials: 'include' });
    if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
    const html = await response.text();
    if (/"LOGGED_IN":\s*false/.test(html)) return { signedIn: false, playlists: [] };

    const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    if (!match) throw new Error('Playlist data not found in page');
    return { signedIn: true, playlists: parsePlaylists(JSON.parse(match[1])) };
  }

  function parsePlaylists(data) {
    const found = new Map();
    const text = (node) => node?.simpleText ?? node?.runs?.map((run) => run.text).join('') ?? '';

    const add = (id, title, image, count) => {
      if (id && title && !isMix(id) && !found.has(id)) found.set(id, { id, title, image, count });
    };

    (function walk(node) {
      if (!node || typeof node !== 'object') return;

      const card = node.lockupViewModel;
      if (card && /PLAYLIST|COURSE|PODCAST/.test(card.contentType || '')) {
        const thumb = card.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel
          ?? card.contentImage?.thumbnailViewModel;
        const badges = (thumb?.overlays ?? []).flatMap((overlay) =>
          Object.values(overlay).flatMap((v) => v?.thumbnailBadges ?? v?.badges ?? []));
        add(
          card.contentId,
          card.metadata?.lockupMetadataViewModel?.title?.content,
          thumb?.image?.sources?.at(-1)?.url,
          badges.map((badge) => badge.thumbnailBadgeViewModel?.text).find(Boolean),
        );
        return;
      }

      const old = node.gridPlaylistRenderer ?? node.playlistRenderer;
      if (old) {
        const thumbs = old.thumbnail?.thumbnails ?? old.thumbnails?.[0]?.thumbnails;
        add(old.playlistId, text(old.title), thumbs?.at(-1)?.url, text(old.videoCountText));
        return;
      }

      Object.values(node).forEach(walk);
    })(data);

    return [...found.values()];
  }

  /* ---------------------------------------------------------- focus screen */

  const focusScreen = (() => {
    let host, input, body;

    // Small DOM builder. YouTube forbids innerHTML, and this keeps titles as plain text.
    function el(tag, props = {}, ...children) {
      const node = Object.assign(document.createElement(tag), props);
      node.append(...children);
      return node;
    }

    const STYLE = `
      :host { all: initial; position: absolute; inset: 56px 0 auto 0; z-index: 1;
        --text: #0f0f0f; --muted: #606060; --line: #d3d3d3; --fill: #f2f2f2; --page: #fff;
        font-family: Roboto, Arial, sans-serif; color: var(--text); }
      :host([dark]) { --text: #f1f1f1; --muted: #aaa; --line: #3a3a3a; --fill: #222; --page: #0f0f0f; }
      :host([hidden]) { display: none; }
      * { box-sizing: border-box; }
      main { max-width: 960px; margin: 0 auto; padding: 14vh 24px 80px; }
      form { display: flex; max-width: 640px; margin: 0 auto; }
      input { flex: 1; min-width: 0; height: 52px; padding: 0 22px; font: inherit; font-size: 17px;
        color: var(--text); background: var(--page); border: 1px solid var(--line); border-right: 0;
        border-radius: 26px 0 0 26px; outline: none; }
      input::placeholder { color: var(--muted); opacity: 1; }
      input:focus { border-color: #3ea6ff; box-shadow: inset 0 0 0 1px #3ea6ff; }
      button { height: 52px; padding: 0 26px 0 22px; font: inherit; font-size: 15px; font-weight: 500; cursor: pointer;
        color: var(--text); background: var(--fill); border: 1px solid var(--line); border-radius: 0 26px 26px 0; }
      button:hover { background: var(--line); }
      header { display: flex; align-items: baseline; justify-content: space-between; margin: 72px 0 16px; }
      h2 { margin: 0; font-size: 18px; font-weight: 600; }
      a { color: inherit; text-decoration: none; }
      header a, p a { color: var(--muted); font-size: 14px; }
      header a:hover, p a:hover { color: var(--text); text-decoration: underline; }
      p a { color: var(--text); text-decoration: underline; }
      a:focus-visible, button:focus-visible { outline: 2px solid #3ea6ff; outline-offset: 3px; border-radius: 8px; }
      p { margin: 0; color: var(--muted); font-size: 14px; line-height: 1.5; }
      ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 28px 16px;
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
      .thumb { position: relative; display: block; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden;
        background: var(--fill); }
      .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .count { position: absolute; right: 6px; bottom: 6px; padding: 3px 6px; border-radius: 4px;
        font-size: 12px; font-weight: 500; color: #fff; background: rgb(0 0 0 / .8); }
      .title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
        margin-top: 10px; font-size: 14px; font-weight: 500; line-height: 1.4; }
      li a:hover .title { text-decoration: underline; }
      @media (max-width: 560px) { main { padding: 8vh 16px 48px; } header { margin-top: 48px; }
        ul { grid-template-columns: repeat(2, 1fr); } }
    `;

    function build() {
      input = el('input', { type: 'text', name: 'search_query', placeholder: 'Search YouTube', autocomplete: 'off' });
      input.setAttribute('aria-label', 'Search YouTube');
      const form = el('form', { action: '/results' }, input, el('button', { type: 'submit', textContent: 'Search' }));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const query = input.value.trim();
        if (query) location.assign(`/results?search_query=${encodeURIComponent(query)}`);
      });

      body = el('div');
      host = el('div', { id: 'yf-focus-screen' });
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.append(
        el('style', { textContent: STYLE }),
        el('main', {}, form,
          el('header', {},
            el('h2', { textContent: 'Your playlists' }),
            el('a', { href: '/feed/playlists', textContent: 'View all' })),
          body),
      );

      // Typing here must not trigger YouTube's player and page shortcuts.
      ['keydown', 'keyup', 'keypress'].forEach((type) =>
        host.addEventListener(type, (event) => event.stopPropagation()));

      const syncTheme = () => host.toggleAttribute('dark', root.hasAttribute('dark'));
      new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ['dark'] });
      syncTheme();
      root.append(host);
    }

    const message = (...content) => body.replaceChildren(el('p', {}, ...content));

    function card({ id, title, image, count }) {
      const thumb = el('span', { className: 'thumb' });
      if (image) thumb.append(el('img', { src: image, alt: '', loading: 'lazy' }));
      if (count) thumb.append(el('span', { className: 'count', textContent: count }));
      return el('li', {},
        el('a', { href: `/playlist?list=${encodeURIComponent(id)}` },
          thumb, el('span', { className: 'title', textContent: title, title })));
    }

    async function refresh() {
      if (!body.hasChildNodes()) message('Loading your playlists…');
      try {
        const { signedIn, playlists } = await loadPlaylists();
        if (!signedIn) {
          message('Sign in to YouTube with the button at the top right to see your playlists here. Search works without signing in.');
        } else if (!playlists.length) {
          message('No playlists yet. Save a video to a playlist and it will show up here.');
        } else {
          body.replaceChildren(el('ul', {}, ...playlists.map(card)));
        }
      } catch (error) {
        console.warn('[Focus for YouTube]', error);
        message('Couldn’t load your playlists here. ',
          el('a', { href: '/feed/playlists', textContent: 'Open them on YouTube' }));
      }
    }

    return {
      show() {
        if (!host) build();
        else if (!host.hidden) return;
        host.hidden = false;
        input.value = '';
        input.focus({ preventScroll: true });
        refresh();
      },
      hide() {
        if (host) host.hidden = true;
      },
    };
  })();

  /* ----------------------------------------------------------------- start */

  apply();

  chrome.storage.local.get({ enabled: true, restoreAutoplay: false }).then((saved) => {
    restoreAutoplay = saved.restoreAutoplay;
    enabled = saved.enabled;
    settingsLoaded = true;
    apply();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.restoreAutoplay) restoreAutoplay = Boolean(changes.restoreAutoplay.newValue);
    if (changes.enabled) {
      enabled = changes.enabled.newValue !== false;
      apply();
      // Let YouTube lay out anything that was hidden until now.
      window.dispatchEvent(new Event('resize'));
    }
  });

  // YouTube swaps pages without reloading, so re-check whenever the address changes.
  window.navigation?.addEventListener('currententrychange', apply);
  document.addEventListener('yt-navigate-finish', apply);
})();
