#!/usr/bin/env node
'use strict';
// Cloud mode: turn a saved submission into the same report serve.js prints, and redraw the marks on the screenshot.
//
//   node result.js <session-dir> <file-with-the-submission>
//   node result.js <session-dir> -        (read it from stdin)
//
// The submission may be raw JSON, a database listing that contains it, or the text the user pasted from the
// page's copy dialog. When several are present the newest is used.
const fs = require('fs');
const path = require('path');
const { parseArgs, fail, loadPlaywright, launchBrowser, serveDir, saveDataUrl, extractPayload, summarize } = require('./lib');

const args = parseArgs(process.argv.slice(2), []);
const dir = path.resolve(args._[0] || '');
const input = args._[1];
if (!args._[0] || !input) fail('usage: node result.js <session-dir> <submission-file | ->');

async function redraw(payload) {
  const pw = loadPlaywright();
  if (!pw || !fs.existsSync(path.join(dir, 'index.html'))) return {};
  const { server, port } = await serveDir(dir, { prefix: 'r' });
  const browser = await launchBrowser(pw);
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    await page.goto(`http://127.0.0.1:${port}/r/`, { waitUntil: 'load' });
    await page.waitForFunction(() => { const i = document.getElementById('shot'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 });
    const img = await page.evaluate((p) => { window.__pointHere.load(p); return window.__pointHere.exportImages(); }, payload);
    const files = {};
    if (saveDataUrl(img.annotated, path.join(dir, 'annotated.jpg'))) files.annotated = path.join(dir, 'annotated.jpg');
    if (saveDataUrl(img.focus, path.join(dir, 'focus.png'))) files.focus = path.join(dir, 'focus.png');
    return files;
  } finally { await browser.close(); server.close(); }
}

(async () => {
  const text = input === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(input), 'utf8');
  const payload = extractPayload(text);
  if (!payload) fail('no point-here submission found in the input');
  if (!payload.page || !payload.page.width) fail('the submission has no page size');
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(payload, null, 2));
  let files = {};
  try { files = await redraw(payload); } catch (e) { process.stderr.write('point-here: could not redraw the marks (' + e.message + '); coordinates below are still exact.\n'); }
  process.stdout.write(summarize(payload, files) + '\n');
})().catch((e) => fail(e.message));
