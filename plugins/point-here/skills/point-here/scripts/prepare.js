#!/usr/bin/env node
'use strict';
// Build a point-here session folder: index.html (the marking page), shot.<ext>, bundle.json.
//
//   node prepare.js --url http://localhost:3000/settings [--viewport mobile|desktop|WxH] [--viewport-only]
//                   [--wait ms] [--before steps.js] [--dark] [--title "..."] [--lang ko|en] [--out dir]
//   node prepare.js --html path/to/file.html   (same options)
//   node prepare.js --image screenshot.png     (no element data; marks resolve to coordinates only)
const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseArgs, fail, loadPlaywright, launchBrowser, imageSize } = require('./lib');

const args = parseArgs(process.argv.slice(2), ['viewport-only', 'dark']);
const ANNOTATOR = path.join(__dirname, '..', 'assets', 'annotator.html');
const MAX_HEIGHT = 9000;

function sessionDir() {
  const id = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6);
  const dir = path.resolve(args.out || path.join(os.tmpdir(), 'point-here', id));
  fs.mkdirSync(dir, { recursive: true });
  return { id, dir };
}

function viewport() {
  const v = String(args.viewport || 'desktop');
  if (v === 'mobile') return { width: 390, height: 844, mobile: true };
  if (v === 'tablet') return { width: 820, height: 1180, mobile: true };
  if (v === 'desktop') return { width: 1280, height: 800, mobile: false };
  const m = /^(\d+)x(\d+)$/.exec(v);
  if (!m) fail('bad --viewport (use mobile, tablet, desktop or WIDTHxHEIGHT)');
  return { width: +m[1], height: +m[2], mobile: +m[1] <= 820 };
}

// Runs inside the page. Returns every visible element's box plus the best handle we can find back to the code.
function collect(maxHeight) {
  const SKIP = { script: 1, style: 1, noscript: 1, template: 1, br: 1, wbr: 1, head: 1, meta: 1, link: 1, title: 1, option: 1 };
  const out = [], index = new Map();
  const sx = window.scrollX, sy = window.scrollY;
  const clean = (s, n) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const cssId = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
  const count = (sel) => { try { return document.querySelectorAll(sel).length; } catch (e) { return 99; } };

  function segment(el) {
    const tag = el.tagName.toLowerCase();
    const tid = el.getAttribute('data-testid') || el.getAttribute('data-test');
    if (tid) return tag + '[data-testid="' + tid.replace(/"/g, '\\"') + '"]';
    let s = tag;
    const cls = Array.from(el.classList).filter((c) => /^[A-Za-z_][\w-]*$/.test(c) && c.length < 40).slice(0, 2);
    if (cls.length) s += '.' + cls.join('.');
    const p = el.parentElement;
    if (p) {
      const same = Array.from(p.children).filter((c) => c.tagName === el.tagName);
      if (same.length > 1 && (!cls.length || same.filter((c) => cls.every((k) => c.classList.contains(k))).length > 1)) s += ':nth-of-type(' + (same.indexOf(el) + 1) + ')';
    }
    return s;
  }
  function selector(el) {
    if (el.id && /^[A-Za-z_][\w-]*$/.test(el.id) && count('#' + cssId(el.id)) === 1) return '#' + el.id;
    let sel = segment(el), cur = el.parentElement, depth = 0;
    while (cur && cur !== document.documentElement && depth < 7 && count(sel) !== 1) {
      if (cur.id && /^[A-Za-z_][\w-]*$/.test(cur.id) && count('#' + cssId(cur.id)) === 1) { sel = '#' + cur.id + ' > ' + sel; break; }
      sel = segment(cur) + ' > ' + sel; cur = cur.parentElement; depth++;
    }
    return sel;
  }
  function origin(el) {
    const o = {};
    try {
      const fk = Object.keys(el).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (fk) {
        for (let f = el[fk], i = 0; f && i < 40; f = f.return, i++) {
          if (!o.src && f._debugSource && f._debugSource.fileName) o.src = f._debugSource.fileName + ':' + f._debugSource.lineNumber;
          const t = f.type;
          if (!o.comp && t && typeof t !== 'string') {
            const n = t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || (t.type && (t.type.displayName || t.type.name));
            if (n && n.length > 1 && !/^(Fragment|Suspense|Provider|Consumer)$/.test(n)) o.comp = n;
          }
          if (o.comp && o.src) break;
        }
      }
      const vue = el.__vueParentComponent;
      if (vue && vue.type) { o.comp = o.comp || vue.type.__name || vue.type.name; if (vue.type.__file) o.src = o.src || vue.type.__file; }
      const sv = el.__svelte_meta;
      if (sv && sv.loc) o.src = o.src || sv.loc.file + ':' + sv.loc.line;
      for (const a of ['data-source', 'data-source-file', 'data-loc', 'data-inspector-relative-path', 'data-sentry-source-file', 'data-astro-source-file']) {
        const v = el.getAttribute(a);
        if (v && !o.src) o.src = v;
      }
      const dc = el.getAttribute('data-component') || el.getAttribute('data-sentry-component');
      if (dc && !o.comp) o.comp = dc;
    } catch (e) { /* best effort */ }
    return o;
  }

  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (const el of all) {
    if (out.length >= 4000) break;
    const tag = el.tagName.toLowerCase();
    if (SKIP[tag] || (el.ownerSVGElement && tag !== 'svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) continue;
    const y = r.top + sy, x = r.left + sx;
    if (y > maxHeight || x + r.width < 0 || y + r.height < 0) continue;
    if (el.checkVisibility) { if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue; }
    else { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue; }
    const rec = { i: out.length, tag, sel: selector(el), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    let p = el.parentElement;
    while (p && !index.has(p)) p = p.parentElement;
    rec.p = p ? index.get(p) : -1;
    let text = '';
    if (tag === 'input' || tag === 'textarea') text = el.placeholder || (el.type === 'password' ? '' : el.value) || '';
    else if (tag === 'img') text = el.alt || '';
    else if (tag === 'select') text = (el.selectedOptions[0] && el.selectedOptions[0].text) || '';
    else text = el.innerText || el.textContent || '';
    text = clean(text, 70); if (text) rec.text = text;
    const label = clean(el.getAttribute('aria-label') || el.getAttribute('title'), 60); if (label && label !== text) rec.label = label;
    const role = el.getAttribute('role'); if (role) rec.role = role;
    Object.assign(rec, origin(el));
    index.set(el, rec.i); out.push(rec);
  }
  const de = document.documentElement;
  return {
    elements: out, title: document.title,
    width: Math.max(de.scrollWidth, de.clientWidth), height: Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0, de.clientHeight),
  };
}

async function fromPage(target, out) {
  const pw = loadPlaywright();
  if (!pw) fail('Playwright is not installed, so the page cannot be captured.', 'Either run `npm i -D playwright` (then `npx playwright install chromium` if no Chrome is installed), or take a screenshot another way and pass it with --image.');
  const vp = viewport();
  const dpr = args.dpr ? Number(args.dpr) : (vp.width <= 820 ? 2 : 1);
  const browser = await launchBrowser(pw);
  try {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: dpr, isMobile: vp.mobile, hasTouch: vp.mobile,
      colorScheme: args.dark ? 'dark' : 'light', ignoreHTTPSErrors: true,
    });
    const page = await ctx.newPage();
    await page.goto(target, { waitUntil: 'load', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    if (args.before) await require(path.resolve(args.before))(page);
    if (args.wait) await page.waitForTimeout(Number(args.wait));
    await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    const full = !args['viewport-only'];
    let info = await page.evaluate(collect, full ? MAX_HEIGHT : vp.height);
    const pageW = full ? Math.max(info.width, vp.width) : vp.width;
    const pageH = full ? Math.min(Math.max(info.height, vp.height), MAX_HEIGHT) : vp.height;
    const clip = { x: 0, y: 0, width: pageW, height: pageH };
    let file = 'shot.png';
    let buf = await page.screenshot({ fullPage: full, clip, type: 'png', animations: 'disabled' });
    if (buf.length > 3.5e6) { file = 'shot.jpg'; buf = await page.screenshot({ fullPage: full, clip, type: 'jpeg', quality: 88, animations: 'disabled' }); }
    fs.writeFileSync(path.join(out.dir, file), buf);
    const cwd = process.cwd() + path.sep;
    const elements = info.elements.filter((e) => e.x < pageW && e.y < pageH);
    for (const e of elements) if (e.src) e.src = e.src.replace(/^file:\/\//, '').replace(cwd, '').replace(/^webpack-internal:\/\/\/(\.\/)?/, '');
    return { image: file, page: { width: pageW, height: pageH }, dpr, viewport: { width: vp.width, height: vp.height }, elements, pageTitle: info.title };
  } finally { await browser.close(); }
}

function fromImage(file, out) {
  const buf = fs.readFileSync(file);
  const size = imageSize(buf);
  if (!size) fail('could not read the image size; use a PNG, JPEG or WebP file');
  const dpr = args.dpr ? Number(args.dpr) : 1;
  const name = 'shot.' + size.type;
  fs.writeFileSync(path.join(out.dir, name), buf);
  return { image: name, page: { width: Math.round(size.width / dpr), height: Math.round(size.height / dpr) }, dpr, elements: [] };
}

(async () => {
  if (!args.url && !args.html && !args.image) fail('give one of --url, --html or --image');
  const out = sessionDir();
  let data, source;
  if (args.image) { source = path.resolve(String(args.image)); data = fromImage(source, out); }
  else {
    source = args.url ? String(args.url) : 'file://' + path.resolve(String(args.html));
    data = await fromPage(source, out);
    if (args.html) source = path.relative(process.cwd(), path.resolve(String(args.html)));
  }
  const bundle = Object.assign({ version: 1, session: out.id, source, title: args.title || '', lang: args.lang || '' }, data);
  delete bundle.pageTitle;
  fs.writeFileSync(path.join(out.dir, 'bundle.json'), JSON.stringify(bundle));
  fs.copyFileSync(ANNOTATOR, path.join(out.dir, 'index.html'));
  const files = ['index.html', 'bundle.json', data.image].map((f) => ({ as: f, path: path.join(out.dir, f) }));
  process.stdout.write(JSON.stringify({
    dir: out.dir, session: out.id, source, pageTitle: data.pageTitle || '', page: data.page, elements: data.elements.length,
    withSource: data.elements.filter((e) => e.src).length, files,
  }, null, 2) + '\n');
})().catch((e) => fail(e && e.message ? e.message : String(e)));
