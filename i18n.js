/* ==========================================================
   ACowork landing — runtime localisation
   ------------------------------------------------------
   Languages: en (default) · zh-CN · ja · ko.
   No build step: every locale is a plain script in /locales
   that defines window.ACOWORK_I18N. The needed one is fetched
   on demand and applied to the markup through data-i18n
   attributes, so the HTML keeps working without JavaScript
   (it ships with the English copy as the fallback).
   ========================================================== */

(function () {
  'use strict';

  var LOCALES = [
    { code: 'en',    htmlLang: 'en',    label: 'English', short: 'EN' },
    { code: 'zh-CN', htmlLang: 'zh-CN', label: '中文',    short: '中文' },
    { code: 'ja',    htmlLang: 'ja',    label: '日本語',  short: '日本語' },
    { code: 'ko',    htmlLang: 'ko',    label: '한국어',  short: '한국어' }
  ];
  var STORAGE_KEY = 'acowork-lang';
  var DEFAULT_CODE = 'en';

  /* HTML entities used by the locale files. Text and attribute
     values are decoded before they are written into the DOM
     (textContent does not decode entities); values that carry
     markup are injected as HTML and keep their entities. */
  var ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    mdash: '—', ndash: '–', middot: '·', lsquo: '‘', rsquo: '’',
    ldquo: '“', rdquo: '”', hellip: '…', copy: '©', rarr: '→',
    larr: '←', times: '×'
  };

  function decode(str) {
    return String(str).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (m, g) {
      if (g.charAt(0) === '#') {
        var code = (g.charAt(1) === 'x' || g.charAt(1) === 'X')
          ? parseInt(g.slice(2), 16)
          : parseInt(g.slice(1), 10);
        return isNaN(code) ? m : String.fromCodePoint(code);
      }
      var key = g.toLowerCase();
      return Object.prototype.hasOwnProperty.call(ENTITIES, key) ? ENTITIES[key] : m;
    });
  }

  function escapeXml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function localeFor(code) {
    for (var i = 0; i < LOCALES.length; i++) if (LOCALES[i].code === code) return LOCALES[i];
    return LOCALES[0];
  }

  function isSupported(code) {
    for (var i = 0; i < LOCALES.length; i++) if (LOCALES[i].code === code) return true;
    return false;
  }

  /* --- locale detection: ?lang= → saved choice → browser --- */
  function detect() {
    if (window.ACOWORK_I18N_PREF && isSupported(window.ACOWORK_I18N_PREF)) {
      return window.ACOWORK_I18N_PREF;
    }
    var param = null;
    try { param = new URLSearchParams(location.search).get('lang'); } catch (e) {}
    if (param && isSupported(param)) return param;

    var saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (saved && isSupported(saved)) return saved;

    var langs = (navigator.languages && navigator.languages.length)
      ? navigator.languages
      : [navigator.language || ''];
    for (var i = 0; i < langs.length; i++) {
      var l = (langs[i] || '').toLowerCase();
      if (l.indexOf('zh') === 0) return 'zh-CN';
      if (l.indexOf('ja') === 0) return 'ja';
      if (l.indexOf('ko') === 0) return 'ko';
      if (l.indexOf('en') === 0) return 'en';
    }
    return DEFAULT_CODE;
  }

  /* --- locale files ---
     They are fetched with the same version marker as the page's own assets:
     the script tag carries ?v=, so a translation change lands on a new URL
     instead of a warm cache. */
  function assetVersion() {
    var tag = document.querySelector('script[src*="i18n.js"]');
    if (!tag) return '';
    var m = /[?&]v=([^&]+)/.exec(tag.src);
    return m ? '?v=' + m[1] : '';
  }

  /* --- locale files --- */
  var loaded = {};
  function load(code) {
    if (loaded[code]) return Promise.resolve(loaded[code]);
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'locales/' + code + '.js' + assetVersion();
      s.async = false;
      s.onload = function () {
        loaded[code] = window.ACOWORK_I18N || null;
        resolve(loaded[code]);
      };
      s.onerror = function () { resolve(loaded[code] || null); };
      document.head.appendChild(s);
    });
  }

  /* --- apply --- */
  function setMeta(selector, value) {
    if (!value) return;
    var el = document.querySelector(selector);
    if (el) el.setAttribute('content', decode(value));
  }

  function stampYear() {
    var y = document.getElementById('year');
    if (y) y.textContent = String(new Date().getFullYear());
  }

  function applyDict(dict, code) {
    if (!dict) return;
    var loc = localeFor(code);
    document.documentElement.setAttribute('lang', loc.htmlLang);

    var titleEl = document.querySelector('[data-i18n-title]');
    if (titleEl) document.title = decode(dict['meta.title'] || document.title);
    setMeta('meta[name="description"]', dict['meta.description']);
    setMeta('meta[property="og:title"]', dict['meta.title']);
    setMeta('meta[property="og:description"]', dict['meta.ogDescription']);

    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var v = dict[el.getAttribute('data-i18n')];
      if (typeof v === 'string') el.textContent = decode(v);
    });

    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var v = dict[el.getAttribute('data-i18n-html')];
      if (typeof v === 'string') el.innerHTML = v;
    });

    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var idx = pair.indexOf(':');
        if (idx < 0) return;
        var attr = pair.slice(0, idx).trim();
        var key = pair.slice(idx + 1).trim();
        var v = dict[key];
        if (attr && typeof v === 'string') el.setAttribute(attr, decode(v));
      });
    });

    stampYear();
    localizeHeroArt(dict, code);
    syncSwitcher(code);
    propagateLang(code);
    if (typeof window.ACoworkApplyThemeLabel === 'function') window.ACoworkApplyThemeLabel();
  }

  /* --- the language travels to the other two sites ---
     localStorage is per origin, so a choice made here cannot reach
     hub.acowork.ai or gallery.acowork.ai. The shared bar's links carry
     the code in ?lang=, and each site reads it back on arrival. */
  function propagateLang(code) {
    document.querySelectorAll('a[data-crosssite]').forEach(function (a) {
      var href = a.getAttribute('href');
      if (!href) return;
      var base = href.split('?')[0].split('#')[0];
      var hash = href.indexOf('#') !== -1 ? href.slice(href.indexOf('#')) : '';
      a.setAttribute('href', base + '?lang=' + encodeURIComponent(code) + hash);
    });
  }

  /* --- hero artwork: the collaboration map is an SVG with
     hard-coded English labels, so it is re-rendered with the
     translated strings and inlined as a data URI --- */
  var ART = [
    { id: 'hero-art-light', src: 'assets/collab-map.svg' },
    { id: 'hero-art-dark', src: 'assets/collab-map-dark.svg' }
  ];
  var ART_TEXT = {
    'Your AI colleague runs on your own devices — you drive it from anywhere.': 'svg.tagline',
    'HUMAN': 'svg.human',
    'you': 'svg.you',
    'APP': 'svg.app',
    'desktop · mobile': 'svg.desktopMobile',
    'CHAT': 'svg.chat',
    'talk': 'svg.talk',
    'PM': 'svg.pm',
    'plan & track': 'svg.planTrack',
    'DOC': 'svg.doc',
    'write & share': 'svg.writeShare',
    'BOTS': 'svg.bot',
    'PC': 'svg.pc',
    'desktops': 'svg.desktops',
    'PHONE': 'svg.phone',
    'mobile': 'svg.mobile',
    'DEVICE': 'svg.device',
    'embedded': 'svg.embedded',
    'use': 'svg.use',
    'control': 'svg.control',
    'runs on': 'svg.runsOn'
  };
  var artCache = {};

  function fetchArt(url) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    if (artCache[url]) return Promise.resolve(artCache[url]);
    return fetch(url).then(function (r) { return r.ok ? r.text() : null; })
      .then(function (t) { if (t) artCache[url] = t; return t; })
      .catch(function () { return null; });
  }

  function localizeHeroArt(dict, code) {
    ART.forEach(function (item) {
      var img = document.getElementById(item.id);
      if (!img) return;
      if (code === DEFAULT_CODE) { img.src = item.src; return; }
      fetchArt(item.src).then(function (svg) {
        if (!svg) return;
        var out = svg.replace(/<text([^>]*)>([\s\S]*?)<\/text>/g, function (m, attrs, body) {
          var key = ART_TEXT[decode(body.trim())];
          if (!key) return m;
          var value = dict[key];
          if (typeof value !== 'string') return m;
          return '<text' + attrs + '>' + escapeXml(decode(value)) + '</text>';
        });
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out);
      });
    });
  }

  /* --- language switcher --- */
  var current = DEFAULT_CODE;

  function syncSwitcher(code) {
    current = code;
    var label = document.getElementById('lang-current');
    if (label) label.textContent = localeFor(code).short;
    document.querySelectorAll('[data-lang-option]').forEach(function (btn) {
      var on = btn.getAttribute('data-lang-option') === code;
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.classList.toggle('is-active', on);
    });
  }

  function setLocale(code, persist) {
    if (!isSupported(code)) return;
    if (persist) { try { localStorage.setItem(STORAGE_KEY, code); } catch (e) {} }
    document.documentElement.setAttribute('lang', localeFor(code).htmlLang);
    load(code).then(function (dict) { applyDict(dict, code); });
  }

  function initSwitcher() {
    var wrap = document.getElementById('lang-switch');
    if (!wrap) return;
    var btn = document.getElementById('lang-btn');
    var menu = document.getElementById('lang-menu');
    if (!btn || !menu) return;

    var open = false;
    function setOpen(next) {
      open = next;
      menu.hidden = !next;
      btn.setAttribute('aria-expanded', String(next));
      wrap.classList.toggle('is-open', next);
    }

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      setOpen(!open);
    });
    menu.addEventListener('click', function (e) {
      var option = e.target.closest('[data-lang-option]');
      if (!option) return;
      setOpen(false);
      setLocale(option.getAttribute('data-lang-option'), true);
    });
    document.addEventListener('click', function (e) {
      if (open && !wrap.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && open) { setOpen(false); btn.focus(); }
    });
  }

  /* --- boot --- */
  function boot() {
    initSwitcher();
    var code = detect();
    current = code;
    document.documentElement.setAttribute('lang', localeFor(code).htmlLang);
    load(code).then(function (dict) {
      applyDict(dict, code);
      document.documentElement.removeAttribute('data-i18n-pending');
    }).catch(function () {
      document.documentElement.removeAttribute('data-i18n-pending');
    });
  }

  window.ACoworkI18n = {
    t: function (key) {
      var dict = loaded[current];
      return dict && typeof dict[key] === 'string' ? decode(dict[key]) : '';
    },
    setLocale: setLocale,
    get locale() { return current; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
