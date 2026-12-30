#!/usr/bin/env node
/**
 * One repo, two edges.
 *
 *   node scripts/deploy.mjs cf                 → acowork.ai on Cloudflare Pages
 *   node scripts/deploy.mjs esa                → acowork.cn on Aliyun ESA
 *   node scripts/deploy.mjs esa --env staging  → ESA 预发环境
 *   node scripts/deploy.mjs esa --dry          → 只生成 dist/，不部署
 *
 * Cloudflare serves the repo directly and honours .assetsignore, so `cf` needs
 * no staging step. Aliyun ESA has no ignore file — it uploads whatever
 * `assets.directory` points at — so `esa` first stages dist/ from the same
 * .assetsignore rules. That keeps design mockups, agent logs and the deploy
 * configs off both edges without maintaining two lists.
 *
 * dist/index.html also gets the two mainland-only edits (see applySite).
 *
 * Requires Node 18+. Credentials stay with each vendor CLI: wrangler reads
 * CLOUDFLARE_API_TOKEN, `npx esa-cli login` stores the Aliyun AccessKey profile.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const IGNORE_FILE = path.join(ROOT, '.assetsignore');
// Never staged regardless of .assetsignore: repo plumbing, not site content.
const ALWAYS_SKIP = ['.git', '.github', '.acowork', 'node_modules', 'dist', '.cache', '.tmp', '.assets', '.assetsignore', '.gitignore'];

function readIgnore() {
  if (!fs.existsSync(IGNORE_FILE)) return [];
  return fs.readFileSync(IGNORE_FILE, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((pattern) => {
      const dir = pattern.endsWith('/');
      const body = dir ? pattern.slice(0, -1) : pattern;
      if (body.includes('*')) {
        const re = new RegExp('^' + body.split('/').map(escapeRe).join('/').replace(/\\\*/g, '[^/]*') + '$');
        return { kind: 'glob', re };
      }
      return { kind: dir ? 'dir' : 'exact', body };
    });
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function isIgnored(rel, rules) {
  for (const r of rules) {
    if (r.kind === 'exact' && (rel === r.body || rel.startsWith(r.body + '/'))) return true;
    if (r.kind === 'dir' && rel.split('/')[0] === r.body) return true;
    if (r.kind === 'glob' && r.re.test(rel)) return true;
  }
  return false;
}

/**
 * The markup is authored for acowork.ai. The mainland copy repoints the
 * canonical and un-hides the ICP filing line, because the filing number has
 * to be in the served HTML — not only in the DOM after main.js runs — for the
 * regulator and for crawlers that do not execute JavaScript.
 *
 * The sibling sites (Bot Hub, App Gallery) get the same treatment: they have
 * their own acowork.cn aliases, so a visitor on the mainland is never handed
 * a link back out to a .ai host.
 *
 * The hreflang block is deliberately identical on both edges: it declares the
 * pair of alternates, not the current page.
 */
function applySite(html) {
  let out = html.replace(/(<link rel="canonical" href=")[^"]*(")/, '$1https://acowork.cn/$2');
  out = out.replace(/<p class="footer__icp"([^>]*)\s+hidden>/, '<p class="footer__icp"$1>');
  out = out.replace(/href="https:\/\/acowork\.ai"/g, 'href="https://acowork.cn"');
  out = out.replace(/href="https:\/\/hub\.acowork\.ai"/g, 'href="https://hub.acowork.cn"');
  out = out.replace(/href="https:\/\/gallery\.acowork\.ai"/g, 'href="https://gallery.acowork.cn"');
  return out;
}

function stage() {
  const rules = readIgnore();
  fs.rmSync(DIST, { recursive: true, force: true });
  let files = 0;
  let bytes = 0;

  const walk = (dir, relBase = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (!relBase && ALWAYS_SKIP.includes(entry.name)) continue;
      if (isIgnored(rel, rules)) continue;
      const from = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(from, rel); continue; }
      if (!entry.isFile()) continue;
      const to = path.join(DIST, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (rel === 'index.html') {
        const html = applySite(fs.readFileSync(from, 'utf8'));
        fs.writeFileSync(to, html);
        bytes += Buffer.byteLength(html);
      } else {
        fs.copyFileSync(from, to);
        bytes += fs.statSync(from).size;
      }
      files += 1;
    }
  };
  walk(ROOT);

  console.log(`staged ${files} files, ${(bytes / 1024).toFixed(0)} KB → ${path.relative(ROOT, DIST)}`);
  // ESA counts files against a 2000-per-project limit; warn long before it bites.
  if (files > 1500) console.warn(`WARNING: ${files} files is close to the ESA Pages limit of 2000`);
  if (!fs.existsSync(path.join(DIST, 'index.html'))) console.error('WARNING: dist/index.html missing — check .assetsignore');
  return files;
}

const TARGETS = {
  cf: {
    label: 'Cloudflare Pages (acowork.ai)',
    stage: false,
    run: () => ['npx', ['--yes', 'wrangler', 'deploy']],
  },
  esa: {
    label: 'Aliyun ESA 函数和 Pages (acowork.cn)',
    stage: true,
    run: (env) => ['npx', ['--yes', 'esa-cli@latest', 'deploy', '--environment', env || 'production']],
  },
  // `node scripts/deploy.mjs stage` produces dist/ and stops. This is what
  // esa.jsonc's buildCommand runs, so the console's GitHub/Gitee integration
  // builds the same artifact the CLI uploads instead of a second definition
  // of "what is public".
  stage: { label: '只暂存 dist/', stage: true, run: null },
};

function main() {
  const args = process.argv.slice(2);
  const target = args.shift();
  if (!target || !TARGETS[target]) {
    console.error('usage: node scripts/deploy.mjs <cf|esa|stage> [--env production|staging] [--dry]');
    process.exit(2);
  }
  const envFlag = (() => {
    const i = args.indexOf('--env');
    return i >= 0 ? args[i + 1] : '';
  })();
  const dry = args.includes('--dry');
  const spec = TARGETS[target];

  if (spec.stage) {
    if (!stage()) { console.error('nothing staged'); process.exit(1); }
    if (!spec.run || dry) { console.log(`${spec.run ? '--dry' : 'stage'}: dist/ ready, not deploying`); return; }
  } else if (dry) {
    console.log(`${target}: no staging step (Cloudflare reads .assetsignore), nothing to do`);
    return;
  }

  const [cmd, argv] = spec.run(envFlag);
  console.log(`deploying to ${spec.label}: ${cmd} ${argv.join(' ')}`);
  const res = spawnSync(cmd, argv, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (res.error) { console.error(res.error.message); process.exit(1); }
  process.exit(res.status ?? 1);
}

main();
