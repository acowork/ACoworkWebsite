/**
 * Cloudflare Pages Function: GET /api/release
 *
 * One origin-local endpoint that answers "what is the newest release and
 * where do I download it", so the landing page never talks to
 * api.github.com from the browser (60 calls/hour/IP unauthenticated — a
 * shared office NAT exhausts that before lunch).
 *
 * Payload:
 *   { "version": "v0.1.4",
 *     "downloads": { "windows": "…msi", "macos": "…dmg", "linux": "…AppImage" } }
 * A platform with no matching asset comes back null (the page keeps its
 * authored fallback link).
 *
 * Cached at the edge for an hour, so GitHub is hit once per hour per PoP
 * instead of once per visitor. Set GITHUB_TOKEN in the Pages project env
 * (read-only, public_repo) to spend the authenticated 5000/hour budget.
 */

const REPO = 'acowork/ACowork';
const CACHE_SECONDS = 3600;

// Asset names come from dev/common/release_assets.mjs:
//   acowork-desktop-<ver>-windows-x86_64.msi / -darwin-aarch64.dmg / -linux-x86_64.AppImage
const PICK = {
  windows: /-windows-x86_64\.msi$/,
  macos: /-darwin-[a-z0-9_]+\.dmg$/,
  linux: /-linux-x86_64\.AppImage$/,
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

export async function onRequestGet(context) {
  const { request, env, waitUntil } = context;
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
  if (!upstream.ok) {
    // Never cache a failure: the next request should try again.
    return json({ error: `github ${upstream.status}` }, 502, 0);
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
  waitUntil(cache.put(request, response.clone()));
  return response;
}
