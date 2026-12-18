/**
 * Shared /api/release logic — the one dynamic route of the site.
 *
 *   GET /api/release -> { "version": "v0.1.4",
 *                         "downloads": {
 *                           "desktop": { "windows-msi": "…", "macos": "…", … },
 *                           "gateway": { "linux": "…", … },
 *                           "mobile":  { "android": "…" } } }
 *
 * This file is deliberately platform-neutral: it uses no Cloudflare-only
 * binding (env.ASSETS, caches.default) and no ESA-only API, so the same
 * source runs on both edges. The thin entries edge/cf.js and edge/esa.js
 * adapt it to each runtime — see deploy/aliyun-esa.md.
 *
 * Why it exists at all: the page must not talk to api.github.com from the
 * browser — 60 calls/hour/IP unauthenticated is spent by one office NAT
 * before lunch. Cached for an hour, GitHub is hit once per cache node per
 * hour, not once per visitor. Optional env.GITHUB_TOKEN (read-only) buys the
 * authenticated 5000/hour budget.
 */

export const REPO = 'acowork/ACowork';
export const RELEASE_PATH = '/api/release';
export const CACHE_SECONDS = 3600;

// Asset names come from dev/common/release_assets.mjs and the release workflow.
// Grouped by what the visitor installs, not by OS: one release carries a
// desktop installer, a headless core bundle (Gateway / Node on a machine
// without the desktop app) and the mobile APK — several artifacts per OS.
// The keys are the `data-dl-key` values of the cards in index.html.
//   acowork-desktop-<ver>-windows-x86_64.msi / -setup.exe
//   acowork-desktop-<ver>-darwin-aarch64.dmg
//   acowork-desktop-<ver>-linux-x86_64.AppImage / .deb / .rpm
//   acowork-core-<os>-<arch>.tar.gz
//   acowork-mobile-<ver>-android-arm64.apk
export const PICK = {
  desktop: {
    'windows-msi': /^acowork-desktop-.*-windows-x86_64\.msi$/,
    'windows-exe': /^acowork-desktop-.*-windows-x86_64-setup\.exe$/,
    'macos': /^acowork-desktop-.*-darwin-aarch64\.dmg$/,
    'linux-appimage': /^acowork-desktop-.*-linux-x86_64\.AppImage$/,
    'linux-deb': /^acowork-desktop-.*-linux-x86_64\.deb$/,
    'linux-rpm': /^acowork-desktop-.*-linux-x86_64\.rpm$/,
  },
  gateway: {
    'windows': /^acowork-core-windows-x86_64\.tar\.gz$/,
    'macos': /^acowork-core-darwin-aarch64\.tar\.gz$/,
    'linux': /^acowork-core-linux-x86_64\.tar\.gz$/,
  },
  mobile: {
    'android': /^acowork-mobile-.*-android-arm64\.apk$/,
  },
};

export function isReleaseRequest(url) {
  return new URL(url).pathname === RELEASE_PATH;
}

function json(body, status, cacheSeconds) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheSeconds
        ? `public, max-age=0, s-maxage=${cacheSeconds}`
        : 'no-store',
    },
  });
}

/**
 * The URL a visitor should actually be handed for one asset.
 *
 * acowork.ai keeps downloading straight from GitHub. acowork.cn serves the
 * mainland, where a 100 MB installer off github.com is the real failure point
 * of the page. Two ways to fix that, both opt-in through the function's env:
 *
 *   MIRROR_BASE  a mirror we own, laid out as <base>/releases/<tag>/<name>
 *                (OSS + CDN). Takes precedence when both are set.
 *   GITHUB_PROXY a prefix accelerator: the whole github.com URL is appended
 *                to it, e.g. https://proxy.example/ + https://github.com/...
 *                Zero hosting cost, but the package travels through a third
 *                party. See the note below.
 *
 * Neither set — the default — is a plain GitHub link on both hosts.
 *
 * Whichever is used, the URL is rebuilt from tag + asset name rather than by
 * rewriting browser_download_url, so a change in GitHub's URL shape cannot
 * silently produce 404s.
 */
export function downloadUrl(name, tag, host, env) {
  const github = `https://github.com/${REPO}/releases/download/${tag}/${name}`;
  const domestic = /\.cn$/i.test(String(host || '').split(':')[0]);
  if (!domestic || !tag) return github;

  const base = (env && env.MIRROR_BASE) || '';
  if (base) return `${base.replace(/\/+$/, '')}/releases/${tag}/${name}`;

  const proxy = (env && env.GITHUB_PROXY) || '';
  if (proxy) return `${proxy.replace(/\/+$/, '')}/${github}`;

  return github;
}

/**
 * @param {Request} request
 * @param {object} env  bindings: GITHUB_TOKEN (optional), MIRROR_BASE (optional)
 * @param {{waitUntil?: Function}} ctx
 * @param {{match: Function, put: Function}|null} cache  Cloudflare's
 *        caches.default; on ESA this stays null and the cache-control header
 *        below is what the ESA cache rules act on.
 */
export async function handleRelease(request, env, ctx, cache) {
  if (cache) {
    const hit = await cache.match(request);
    if (hit) return hit;
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'acowork-website',
  };
  if (env && env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

  const upstream = await fetch(
    `https://api.github.com/repos/${REPO}/releases/latest`,
    { headers },
  );
  // Never cache a failure: the next request should try again — the upstream
  // message rides along because "github 403" alone does not say whether the
  // token is missing, under-scoped, or merely rate-limited.
  if (!upstream.ok) {
    const detail = (await upstream.text().catch(() => '')).slice(0, 200);
    return json(
      { error: `github ${upstream.status}`, detail, token: Boolean(env && env.GITHUB_TOKEN) },
      502,
      0,
    );
  }

  const rel = await upstream.json();
  const tag = rel.tag_name || null;
  const host = new URL(request.url).host;
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const downloads = {};
  for (const [kind, keys] of Object.entries(PICK)) {
    downloads[kind] = {};
    for (const [key, re] of Object.entries(keys)) {
      const asset = assets.find((a) => re.test(a.name));
      downloads[kind][key] = asset ? downloadUrl(asset.name, tag, host, env) : null;
    }
  }

  const response = json({ version: tag, downloads }, 200, CACHE_SECONDS);
  if (cache && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(cache.put(request, response.clone()));
  }
  return response;
}
