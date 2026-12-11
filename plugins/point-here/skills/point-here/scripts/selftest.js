#!/usr/bin/env node
'use strict';
// End-to-end check: capture the demo page, draw wobbly shapes with a simulated hand while typing,
// press Send, and verify what serve.js reports.  node selftest.js [--keep] [--shot file.png]
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { parseArgs, loadPlaywright, launchBrowser } = require('./lib');

const args = parseArgs(process.argv.slice(2), ['keep']);
const here = __dirname;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

(async () => {
  const prep = JSON.parse(execFileSync('node', [path.join(here, 'prepare.js'), '--html', path.join(here, '..', 'assets', 'demo.html'), '--viewport', 'mobile'], { encoding: 'utf8' }));
  const srv = spawn('node', [path.join(here, 'serve.js'), prep.dir, '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  srv.stdout.on('data', (d) => { out += d; });
  const url = await new Promise((ok, no) => {
    const t = setInterval(() => { const m = /Open: (\S+)/.exec(out); if (m) { clearInterval(t); ok(m[1]); } }, 50);
    setTimeout(() => no(new Error('server did not start')), 8000);
  });
  const exited = new Promise((ok) => srv.on('exit', ok));

  const browser = await launchBrowser(loadPlaywright());
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById('wrap').offsetWidth > 50);
  const bundle = JSON.parse(fs.readFileSync(path.join(prep.dir, 'bundle.json'), 'utf8'));
  const box = await page.evaluate(() => { const r = document.getElementById('wrap').getBoundingClientRect(); return { x: r.left, y: r.top, z: r.width / 390 }; });
  const P = (x, y) => [box.x + x * box.z, box.y + y * box.z];
  const el = (sel) => bundle.elements.find((e) => e.sel === sel);
  async function draw(points, jitter) {
    const j = jitter == null ? 2.2 : jitter;
    const pts = points.map(([x, y]) => P(x + rnd() * j, y + rnd() * j));
    await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(p[0], p[1]);
    await page.mouse.up();
  }
  const roughRect = (x, y, w, h) => { const p = []; const n = 14;
    for (let i = 0; i <= n; i++) p.push([x + w * i / n, y]); for (let i = 1; i <= n; i++) p.push([x + w, y + h * i / n]);
    for (let i = 1; i <= n; i++) p.push([x + w - w * i / n, y + h]); for (let i = 1; i < n; i++) p.push([x, y + h - h * i / n]); return p; };
  const roughOval = (cx, cy, rx, ry) => { const p = []; for (let i = 0; i <= 44; i++) { const a = i / 42 * Math.PI * 2 + 0.3; p.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return p; };
  const line = (x1, y1, x2, y2) => { const p = []; for (let i = 0; i <= 20; i++) p.push([x1 + (x2 - x1) * i / 20, y1 + (y2 - y1) * i / 20]); return p; };

  const login = el('#login'), cta = el('#cta'), card2 = el('article[data-testid="book-2"]');
  const type = (t) => page.keyboard.type(t);
  await page.click('#msg');
  await draw([[login.x + login.w / 2, login.y + login.h / 2]], 0);                                  // 1: tap = pick element
  await type(' 버튼을 ');
  await draw(roughRect(cta.x - 5, cta.y - 5, cta.w + 9, cta.h + 11));                                 // 2: rough box around the CTA, snaps to it
  await type(' 처럼 노랗게 하고, ');
  await draw(roughOval(card2.x + card2.w / 2, card2.y + card2.h / 2, card2.w / 2 - 6, card2.h / 2 + 4)); // 3: rough oval
  await type(' 카드는 ');
  await draw(line(card2.x + 60, card2.y + card2.h / 2, card2.x + 60, card2.y - 150));                // 4: straight stroke = arrow
  await type(' 위로 올려줘');
  await draw([[30, 640], [60, 655], [40, 670], [80, 680], [55, 695], [100, 702]], 0);                // 5: zigzag stays freehand
  await page.keyboard.press('Home');
  await draw(roughRect(120, 20, 150, 26));                                                           // 6: made last, inserted first
  if (args.shot) await page.screenshot({ path: path.resolve(String(args.shot)) });
  const text = await page.inputValue('#msg');
  await page.click('#send');
  await exited;
  await browser.close();

  const result = JSON.parse(fs.readFileSync(path.join(prep.dir, 'result.json'), 'utf8'));
  const shapes = result.marks.map((m) => m.id + ':' + (m.tap ? 'tap' : m.shape)).join(' ');
  const checks = [
    ['no page errors', errors.length === 0, errors.join('; ')],
    ['shapes', shapes === '1:tap 2:rect 3:ellipse 4:arrow 5:free 6:rect', shapes],
    ['text', text === '⑥① 버튼을 ② 처럼 노랗게 하고, ③ 카드는 ④ 위로 올려줘⑤', text],
    ['order follows the text', result.order.join(',') === '6,1,2,3,4,5', result.order.join(',')],
    ['tap resolved to #login', result.marks[0].target && result.marks[0].target.sel === '#login', JSON.stringify(result.marks[0].target)],
    ['box snapped to #cta', result.marks[1].snapped && result.marks[1].target.sel === '#cta' && result.marks[1].w === cta.w, JSON.stringify(result.marks[1])],
    ['oval found the card', result.marks[2].target && result.marks[2].target.sel === card2.sel, JSON.stringify(result.marks[2].target)],
    ['arrow starts in the card', result.marks[3].from && /book-2/.test(result.marks[3].from.sel), JSON.stringify(result.marks[3].from)],
    ['images written', fs.existsSync(path.join(prep.dir, 'annotated.jpg')), ''],
    ['report printed', /## Marks/.test(out) && /#login/.test(out), ''],
  ];
  let bad = 0;
  for (const [name, ok, detail] of checks) { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + detail)); }
  console.log(out.slice(out.indexOf('# point-here')));
  console.log('session: ' + prep.dir);
  if (!args.keep && !bad) fs.rmSync(prep.dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
