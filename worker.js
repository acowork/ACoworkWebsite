/**
 * Cloudflare Worker for acoworkwebsite: the static site plus one route.
 *
 *   GET /api/release -> { "version": "v0.1.4",
 *                         "downloads": { "windows": "…msi", "macos": "…dmg", "linux": "…AppImage" } }
 *
 * Everything else is served straight from the static assets by Cloudflare
 * (wrangler.jsonc only routes /api/release through this script), so the page
 * never talks to api.github.com from the browser — 60 calls/hour/IP
 * unauthenticated is spent by one office NAT before lunch.
 *
 * Cached at the edge for an hour: GitHub is hit once per hour per PoP, not
 * once per visitor. Optional env.GITHUB_TOKEN (read-only) buys the
 * authenticated 5000/hour budget.
 */

const REPO = 'acowork/ACowork';
const CACHE_SECONDS = 3600;

// Asset names come from dev/common/release_assets.mjs and the release workflow:
//   acowork-desktop-<ver>-windows-x86_64.msi / -darwin-aarch64.dmg / -linux-x86_64.AppImage
//   acowork-mobile-<ver>-android-arm64.apk
const PICK = {
  windows: /-windows-x86_64\.msi$/,
  macos: /-darwin-[a-z0-9_]+\.dmg$/,
  linux: /-linux-x86_64\.AppImage$/,
  android: /-android-arm64\.apk$/,
};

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

async function release(request, env, ctx) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'acowork-website',
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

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
      { error: `github ${upstream.status}`, detail, token: Boolean(env.GITHUB_TOKEN) },
      502,
      0,
    );
  }

  const rel = await upstream.json();
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const downloads = {};
  for (const [platform, re] of Object.entries(PICK)) {
    const asset = assets.find((a) => re.test(a.name));
    downloads[platform] = asset ? asset.browser_download_url : null;
  }

  const response = json(
    { version: rel.tag_name || null, downloads },
    200,
    CACHE_SECONDS,
  );
  ctx.waitUntil(cache.put(request, response.clone()));
  return response;
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/api/release') {
      return release(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
