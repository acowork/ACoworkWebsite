/* ==========================================================
   ACowork landing — interactions
   ========================================================== */

(function () {
  'use strict';

  // --- Nav scroll state ---
  const nav = document.getElementById('nav');
  const onScroll = () => {
    if (!nav) return;
    if (window.scrollY > 8) nav.classList.add('is-scrolled');
    else nav.classList.remove('is-scrolled');
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // --- Mobile menu toggle ---
  const toggle = document.getElementById('nav-toggle');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('is-menu-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    // Close menu on link tap
    nav.querySelectorAll('.nav__links a').forEach((a) => {
      a.addEventListener('click', () => {
        nav.classList.remove('is-menu-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // --- Year stamp ---
  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // --- Which site is this? ---
  // One repo serves both edges: acowork.ai (Cloudflare) and acowork.cn
  // (Aliyun ESA). Only the mainland host carries the ICP filing line, and it
  // is the one place where a browser-side call to api.github.com is not going
  // to come back in time. Everything else on the page is host-independent.
  const IS_CN = /\.cn$/i.test(location.hostname);
  const icpEl = document.querySelector('[data-site-role="icp"]');
  if (icpEl) icpEl.hidden = !IS_CN;

  // --- GitHub stars (graceful) ---
  // Icon-only nav: surface the count on the GitHub link title/aria-label.
  const githubLink = document.getElementById('github-link');
  const REPO = 'acowork/acowork';
  if (githubLink && !IS_CN) {
    fetch('https://api.github.com/repos/' + REPO, { headers: { Accept: 'application/vnd.github+json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.stargazers_count === 'number') {
          const n = data.stargazers_count;
          const label = n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
          githubLink.title = 'GitHub · ★ ' + label;
          githubLink.setAttribute('aria-label', 'GitHub repository, ' + label + ' stars');
        }
      })
      .catch(() => { /* keep default title */ });
  }

  // --- Download cards: one card per software type, one button per platform ---
  // The cards are grouped by what a person is installing (desktop client,
  // headless Gateway, phone), not by OS, because the three ship different
  // artifacts for the same OS and a visitor's question is "which program do I
  // need?", not "which chip does my laptop have?". The primary button carries
  // the platform the browser reports; the chevron re-picks it. Everything the
  // JS needs is in the markup (`data-dl-*` on the menu items), so the page
  // still downloads something sensible with scripting off: the authored
  // default href is the first item of each card.
  const DL_DEFAULT = { desktop: 'windows-msi', gateway: 'linux', mobile: 'android' };

  function detectPlatform() {
    const ua = navigator.userAgent || '';
    const data = navigator.userAgentData;
    const name = ((data && data.platform) || '').toLowerCase();
    // iPadOS reports as "Macintosh" unless it is asked for the mobile UA.
    if (/ipad|iphone|ipod/.test(ua.toLowerCase())) return 'ios';
    if (/android/.test(ua.toLowerCase())) return 'android';
    if (name === 'windows' || /windows/.test(ua)) return 'windows';
    if (name === 'macos' || /macintosh|mac os x/.test(ua)) return 'macos';
    if (name === 'linux' || /x11|linux/.test(ua)) return 'linux';
    return null;
  }

  const dlState = new Map();   // card -> {items, primary, osEl, key}

  function dlPick(card, want) {
    const st = dlState.get(card);
    if (!st) return;
    const live = st.items.filter((el) => !el.hasAttribute('aria-disabled'));
    // `want` is either an artifact key (a remembered choice) or a platform name
    // (what the browser reports), and the two only agree by accident.
    const picked = live.find((el) => el.dataset.dlKey === want)
      || live.find((el) => el.dataset.dlPlatform === want)
      || live.find((el) => el.classList.contains('is-active'))
      || live[0];
    if (!picked) return;
    st.items.forEach((el) => el.classList.toggle('is-active', el === picked));
    st.primary.href = picked.dataset.url || picked.getAttribute('href') || st.primary.href;
    st.osEl.textContent = picked.dataset.dlLabel || '';
    st.key = picked.dataset.dlKey;
    return picked;
  }

  function dlOpen(card, open) {
    const st = dlState.get(card);
    if (!st) return;
    st.menu.hidden = !open;
    st.toggle.setAttribute('aria-expanded', String(open));
    card.classList.toggle('is-open', open);
  }

  (function downloadCards() {
    // The menus ship open in the markup so that a script-less visitor still
    // sees every artifact; once the toggles exist, collapse them.
    document.documentElement.classList.add('js-dl');
    const detected = detectPlatform();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('acowork-dl') || 'null'); } catch (e) { saved = null; }

    document.querySelectorAll('.dl-card[data-dl-type]').forEach((card) => {
      const type = card.dataset.dlType;
      const items = Array.from(card.querySelectorAll('.dl-menu__item'));
      const primary = card.querySelector('[data-dl-role="primary"]');
      const menu = card.querySelector('[data-dl-role="menu"]');
      const toggle = card.querySelector('[data-dl-role="toggle"]');
      const osEl = card.querySelector('[data-dl-role="os"]');
      if (!primary || !menu || !toggle || !items.length) return;
      dlState.set(card, { items, primary, menu, toggle, osEl, key: null });
      dlOpen(card, false);

      // Windows-first for desktop, Linux-first for a server: a phone browser
      // has no desktop artifact to detect, and iOS has no build yet.
      const want = (saved && saved[type]) || (detected === 'ios' ? 'android' : detected) || DL_DEFAULT[type];
      dlPick(card, want);

      toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        dlOpen(card, menu.hidden);
      });
      items.forEach((item) => {
        if (item.tagName !== 'A') return;
        item.addEventListener('click', () => {
          dlPick(card, item.dataset.dlKey);
          dlOpen(card, false);
          try {
            const next = JSON.parse(localStorage.getItem('acowork-dl') || '{}');
            next[type] = item.dataset.dlKey;
            localStorage.setItem('acowork-dl', JSON.stringify(next));
          } catch (e) { /* private mode: the choice just does not persist */ }
        });
      });
    });

    document.addEventListener('click', () => dlState.forEach((st) => dlOpen(st.menu.closest('.dl-card'), false)));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      dlState.forEach((st) => {
        if (!st.menu.hidden) { dlOpen(st.menu.closest('.dl-card'), false); st.toggle.focus(); }
      });
    });
  })();

  // --- Latest release (graceful) ---
  // The version badge and every platform option inside the three cards follow
  // the newest published release, so shipping a release no longer needs a
  // website edit.
  // /api/release is an edge route — edge/cf.js on Cloudflare, edge/esa.js on
  // Aliyun ESA, both wrapping edge/release.js — that caches the GitHub answer,
  // so the browser never spends api.github.com's 60 calls/hour/IP. A missing
  // endpoint (local preview) or a failed call leaves the values authored in
  // the HTML untouched.
  (function latestRelease() {
    fetch('/api/release', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((rel) => {
        if (!rel) return;
        if (rel.version) {
          document.querySelectorAll('.rel-version').forEach((el) => {
            el.textContent = rel.version;
          });
        }
        const groups = rel.downloads || {};
        dlState.forEach((st, card) => {
          const urls = groups[card.dataset.dlType];
          if (!urls) return;
          st.items.forEach((item) => {
            const url = urls[item.dataset.dlKey];
            if (!url) return;
            item.dataset.url = url;
            // The menu entries are <a> too: leaving their authored href (the
            // version the HTML was written with) makes every option except the
            // primary button download last release's file.
            if (item.tagName === 'A') item.href = url;
          });
          dlPick(card, st.key);
        });
      })
      .catch(() => { /* keep the authored version and links */ });
  })();

  // --- Smooth-scroll for in-page anchors (fallback for browsers without :focus-visible support) ---
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const href = a.getAttribute('href');
      if (!href || href === '#' || href === '#top') return;
      const target = document.querySelector(href);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // --- Platform tabs (macOS / Windows / Linux) ---
  // Multiple .ptabs on the page can share a single platform state by
  // declaring the same data-ptabs-group. Switching Windows in the
  // Download block also switches Windows in every Get Started mode
  // card, so the user picks the OS once. Implemented with event
  // delegation on document + a one-time group index.
  const tabGroups = new Map();
  document.querySelectorAll('[data-ptabs-group]').forEach((el) => {
    const g = el.dataset.tabsGroup;
    if (!tabGroups.has(g)) tabGroups.set(g, []);
    tabGroups.get(g).push(el);
  });

  const activateTab = (group, target) => {
    const members = tabGroups.get(group);
    if (!members) return;
    members.forEach((root) => {
      root.querySelectorAll('[data-ptab]').forEach((btn) => {
        const on = btn.dataset.ptab === target;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', String(on));
      });
      root.querySelectorAll('[data-ptab-pane]').forEach((pane) => {
        const on = pane.dataset.ptabPane === target;
        pane.classList.toggle('is-active', on);
        if (on) pane.removeAttribute('hidden');
        else pane.setAttribute('hidden', '');
      });
    });
  };

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ptab]');
    if (!btn) return;
    const root = btn.closest('[data-ptabs-group]');
    if (!root) return;
    activateTab(root.dataset.tabsGroup, btn.dataset.ptab);
  });

  // Arrow-key navigation between tab buttons (W3C ARIA tab pattern,
  // light version: just left/right wrap, no Home/End).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const btn = e.target.closest('[data-ptab]');
    if (!btn) return;
    const root = btn.closest('[data-ptabs-group]');
    if (!root) return;
    e.preventDefault();
    const all = Array.from(root.querySelectorAll('[data-ptab]'));
    const i = all.indexOf(btn);
    const next = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length];
    activateTab(root.dataset.tabsGroup, next.dataset.ptab);
    next.focus();
  });
})();
