# ACowork Website

The official marketing site for the **[ACowork](https://github.com/tranxon/ACowork)** open-source project — an AI bots collaboration platform.

## Stack

- Pure static site: HTML5 + native CSS + vanilla JavaScript
- No build step, no framework lock-in, no npm dependencies
- Two edges from one repo: **acowork.ai** on Cloudflare Pages (git-integrated,
  branch `main` → production) and **acowork.cn** on Aliyun ESA for the mainland.
  The only per-site differences (canonical, ICP filing line) are resolved by
  `scripts/deploy.mjs`; see [deploy/aliyun-esa.md](deploy/aliyun-esa.md).

## Local preview

Just open `index.html` in a browser, or run any static server:

```bash
# Python
python3 -m http.server 8080

# Node
npx serve -l 8080 ./

# PowerShell (Windows) — uses .NET HttpListener
$h=[System.Net.HttpListener]::new(); $h.Prefixes.Add('http://localhost:8080/'); $h.Start();
while ($h.IsListening) { $c=$h.GetContext(); $r=$c.Response; $p=Join-Path (Get-Location) ($c.Request.Url.LocalPath.TrimStart('/')); if ($p -and (Test-Path $p) -and (Get-Item $p).PSIsContainer -eq $false) { $b=[IO.File]::ReadAllBytes($p); $r.ContentLength64=$b.Length; $r.OutputStream.Write($b,0,$b.Length) } else { $r.StatusCode=404 }; $r.Close() }
```

Then visit <http://localhost:8080>.

## File layout

```
.
├── index.html         # Single-page site (Hero / Download / Features / Get Started / CTA)
├── styles.css         # All styles, color tokens, responsive, dark+light
├── main.js            # Nav scroll, mobile menu, year stamp, GitHub stars fetch
├── i18n.js            # Locale detection, loading, DOM application, language switcher
├── locales/           # One file per language (en / zh-CN / ja / ko)
├── edge/
│   ├── release.js       # /api/release logic, shared by both edges
│   ├── cf.js            # Cloudflare entry (env.ASSETS, caches.default)
│   └── esa.js           # Aliyun ESA entry (env is arg 3, no Cache API)
├── scripts/
│   └── deploy.mjs       # node scripts/deploy.mjs <cf|esa> — see deploy/aliyun-esa.md
├── deploy/
│   └── aliyun-esa.md    # Two-edge runbook: ESA setup, mirror, acceptance list
├── esa.jsonc            # Aliyun ESA project config (entry + assets + routing)
├── wrangler.jsonc       # Cloudflare Workers/Pages config
├── _headers           # Cloudflare Pages response headers (security only)
├── assets/
│   ├── logo.svg         # Brand mark (warm yellow → orange gradient)
│   ├── logo-gray.svg    # Footer-friendly monochrome logo
│   ├── architecture.svg # System architecture diagram (from the ACowork repo)
│   ├── hero-1.jpg       # Product screenshot — multi-bot collaboration
│   ├── hero-2.jpg       # Product screenshot — debug panel & context snapshots
│   └── fonts/             # Self-hosted Inter + JetBrains Mono variable woff2
├── research/            # Market research write-ups
├── README.md
├── LICENSE
└── .gitignore
```

## Localization (en · zh-CN · ja · ko)

The site ships four languages. There is still no build step: every locale is a
plain script in `locales/` that defines `window.ACOWORK_I18N`, and `i18n.js`
loads the one it needs at runtime.

| File | Purpose |
|---|---|
| `locales/<code>.js` | The strings for one language. `en.js` is the source of truth for the key set. |
| `i18n.js` | Detects the locale, loads the file, applies it to the markup, owns the switcher. |

How it works:

- `index.html` keeps the **English** copy inline, so the page still reads
  correctly with JavaScript disabled. Translatable nodes carry a
  `data-i18n` (text), `data-i18n-html` (markup) or `data-i18n-attr`
  (`attr:key` pairs) attribute; `i18n.js` overwrites them once the locale
  file has arrived.
- Locale choice: `?lang=zh-CN` wins, then the visitor's saved choice
  (`localStorage`), then the browser language. A choice made with the
  switcher is remembered under `acowork-lang`.
- A non-English visitor must not see the English copy first, so the page
  hides itself briefly (`html[data-i18n-pending]`) until the locale is
  applied — with a 1.5 s failsafe in case a locale file fails to load.
- The hero artwork is an SVG with hard-coded English labels. `i18n.js`
  rewrites the labels and re-inlines the graphic as a data URI, so the
  diagram is localised too.
- `document.title`, the description/OG meta tags and `<html lang>` follow
  the active language.

Adding a language: copy `locales/en.js`, translate the values, register the
code in the `LOCALES` array in `i18n.js` (plus the `OK` list in the inline
detection script in `index.html`), and add a button to the switcher menu.

## Bots & Apps

There is no bot or app catalog page on this site. The registries live on
sibling Cloudflare sites, so the marketing homepage only links out:

| Registry | URL |
|---|---|
| Bot Hub (`.bot` packages) | <https://hub.acowork.ai> |
| App Gallery (hosted apps) | <https://gallery.acowork.ai> |

```html
<a href="https://hub.acowork.ai">Bot Hub</a>
<a href="https://gallery.acowork.ai">App Gallery</a>
```

Bots are published via [ACoworkBotHub](https://github.com/acowork/ACoworkBotHub);
apps are registered in [ACoworkAppGallery](https://github.com/acowork/ACoworkAppGallery).
Nothing here mirrors those catalogs, so there is no second copy to go stale.

## Editing content

- **Hero copy and sections**: edit `index.html`. Sections are marked with clear comments (`<!-- ============ HERO ============ -->` etc.).
- **Colors**: tweak the CSS custom properties at the top of `styles.css` (`--brand-1`, `--brand-2`, `--bg`, etc.).
- **GitHub stars**: `main.js` reads `tranxon/ACowork` — change `REPO` to point at a fork or to also display stars for this site repo.

## Deployment (Cloudflare Pages)

The project is already connected to this repo; a push to `main` builds and publishes.

1. Cloudflare dashboard → **Workers & Pages** → this project.
2. Build settings: *Root directory* `/`, *Build command* empty, *Output directory* `/`
   — what you commit is what gets served, there is no build step.
3. Every branch and PR gets a `*.pages.dev` preview URL automatically.

`_headers` is read by Pages at the edge. It now only sets
`X-Content-Type-Options: nosniff`; the rule that forced `Content-Disposition:
attachment` on `/agents/downloads/*` went away with that directory, because bot
packages are served by the Bot Hub, not by this site.

> Note: `*.pages.dev` has no mainland-China PoP and cannot be ICP-filed. Serve the
> site from a custom domain if mainland users matter. Reachability has four names
> to weigh here: this site, `hub.acowork.ai` (bots), `gallery.acowork.ai` (apps),
> and GitHub Releases (Desktop binaries) — a user can reach one and not the others.

The previous instructions here described a GitHub Pages setup; the site has since moved
to Cloudflare Pages.

## Contributing

Issues and PRs are welcome. For project-level conventions, see [`AGENTS.md`](https://github.com/tranxon/ACowork/blob/develop/AGENTS.md) in the upstream repo.

## License

[Apache-2.0](./LICENSE) © ACowork contributors.

