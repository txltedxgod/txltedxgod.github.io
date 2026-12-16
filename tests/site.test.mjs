import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const docsHtmlPath = path.join(ROOT, 'docs', 'index.html');
const rootHtmlPath = path.join(ROOT, 'index.html');

const docsHtml = fs.readFileSync(docsHtmlPath, 'utf8');
const rootHtml = fs.readFileSync(rootHtmlPath, 'utf8');

test('docs/index.html and root index.html stay in sync', () => {
  assert.equal(docsHtml, rootHtml, 'docs/index.html differs from root index.html');
});

test('required static assets exist in docs/ and root', () => {
  for (const rel of ['docs/favicon.svg', 'docs/og.png', 'favicon.svg']) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing static asset: ${rel}`);
    assert.ok(fs.statSync(full).size > 0, `Static asset is empty: ${rel}`);
  }
  const png = fs.readFileSync(path.join(ROOT, 'docs/og.png'));
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  const version = createHash('sha256').update(png).digest('hex').slice(0, 10);
  const image = 'https://prosefy.me/og.png?v=' + version;
  assert.ok(docsHtml.includes('<meta property="og:image" content="' + image + '">'));
  assert.ok(docsHtml.includes('<meta name="twitter:image" content="' + image + '">'));
  assert.match(docsHtml, /<link\s+rel="icon"[^>]+href="favicon\.svg"\s*\/?>/);
});

test('all static SVG <use> icon references resolve to defined symbols', () => {
  const symbolIds = new Set([...docsHtml.matchAll(/<symbol\s+id="([^"]+)"/g)].map(m => m[1]));
  assert.ok(symbolIds.size > 0, 'No SVG symbols found');

  for (const match of docsHtml.matchAll(/<use\s+href="#([^"${}]+)"\s*\/?>/g)) {
    const targetId = match[1];
    assert.ok(symbolIds.has(targetId), `Missing SVG <symbol id="${targetId}">`);
  }
  assert.ok(symbolIds.has('icon-down'));
  assert.ok(symbolIds.has('icon-out'));
  assert.ok(symbolIds.has('icon-back'));
  assert.ok(symbolIds.has('icon-forward'));
});

test('inline JavaScript parses cleanly and i18n dictionaries share matching keys', () => {
  const scripts = [...docsHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length > 0, 'Expected at least one inline <script> block');

  for (const code of scripts) {
    assert.doesNotThrow(() => new vm.Script(code), 'Inline JS syntax error detected');
  }

  // Evaluate dict definition in isolation to verify translation key parity
  const mainScript = scripts[scripts.length - 1];
  const dictMatch = mainScript.match(/const copy = (\{[\s\S]*?\n\});/);
  assert.ok(dictMatch, 'Could not locate i18n dict object in script');

  const box = {};
  vm.runInNewContext(`result = (${dictMatch[1]});`, box);
  const enKeys = Object.keys(box.result.en).sort();
  assert.deepEqual(Object.keys(box.result).sort(), ['en', 'uk']);
  assert.deepEqual([...docsHtml.matchAll(/data-lang="([^"]+)"/g)].map(m => m[1]), ['en', 'uk']);
  const ukKeys = Object.keys(box.result.uk).sort();
  assert.deepEqual(ukKeys, enKeys, 'English and Ukrainian i18n keys should match');
});

test('canonical origin matches the Pages domain', () => {
  const domain = fs.readFileSync(path.join(ROOT, 'docs', 'CNAME'), 'utf8').trim();
  assert.equal(domain, 'prosefy.me');
  assert.ok(docsHtml.includes('<link rel="canonical" href="https://' + domain + '/">'));
});

test('reload clears the anchor and scrolls home without changing normal navigation', () => {
  const script = docsHtml.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)[1];
  for (const type of ['reload', 'navigate', 'back_forward']) {
    const history = { scrollRestoration: 'auto', replaceState: (_, __, url) => { history.url = url; } };
    const window = {
      addEventListener: (name, fn) => { window[name] = fn; },
      scrollTo: ({top}) => { window.top = top; }
    };
    vm.runInNewContext(script, {
      performance: { getEntriesByType: () => [{type}] },
      location: {href: 'https://prosefy.me/?a=1#projects', hash: '#projects'},
      history, window, requestAnimationFrame: fn => fn()
    });
    if (type === 'reload') {
      assert.equal(history.url, 'https://prosefy.me/?a=1');
      assert.equal(history.scrollRestoration, 'manual');
      window.pageshow();
      assert.equal(window.top, 0);
    } else {
      assert.equal(history.url, undefined);
      assert.equal(window.pageshow, undefined);
    }
    assert.equal(history.scrollRestoration, 'auto');
  }
});
