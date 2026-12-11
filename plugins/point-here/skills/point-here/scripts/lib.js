'use strict';
// Shared helpers for the point-here scripts. No dependencies.
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

function parseArgs(argv, bools) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if ((bools || []).includes(k) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) out[k] = true;
      else out[k] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

function fail(msg, extra) {
  process.stderr.write('point-here: ' + msg + '\n');
  if (extra) process.stderr.write(extra + '\n');
  process.exit(1);
}

// Find Playwright wherever it is installed: the project, this skill, or a global tools folder.
function loadPlaywright() {
  const roots = [process.cwd(), __dirname, '/opt/node-tools', path.join(os.homedir(), '.npm-global', 'lib')];
  for (const name of ['playwright', 'playwright-core']) {
    try { return require(require.resolve(name, { paths: roots })); } catch (e) { /* next */ }
    try { return require(name); } catch (e) { /* next */ }
  }
  return null;
}

async function launchBrowser(pw) {
  const tries = [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  if (fs.existsSync('/opt/pw-browsers/chromium')) tries.push({ executablePath: '/opt/pw-browsers/chromium' });
  let last;
  for (const opt of tries) {
    try { return await pw.chromium.launch(opt); } catch (e) { last = e; }
  }
  throw last;
}

function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), type: 'png' };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5), type: 'jpg' };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const f = buf.toString('ascii', 12, 16);
    if (f === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3), type: 'webp' };
    if (f === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, type: 'webp' };
    if (f === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1, type: 'webp' }; }
  }
  return null;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

// Serve one session folder under /<prefix>/. onSubmit receives the parsed POST body of /<prefix>/submit.
function serveDir(dir, opts, onSubmit) {
  const prefix = '/' + (opts.prefix || '') + (opts.prefix ? '/' : '');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith(prefix)) { res.writeHead(404); res.end(); return; }
    const rel = url.pathname.slice(prefix.length) || 'index.html';
    if (req.method === 'POST' && rel === 'submit') {
      const chunks = []; let size = 0;
      req.on('data', (c) => { size += c.length; if (size > 80e6) req.destroy(); else chunks.push(c); });
      req.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
          if (onSubmit) onSubmit(body);
        } catch (e) { res.writeHead(400); res.end(); }
      });
      return;
    }
    if (!/^[\w.-]+$/.test(rel) || !['index.html', 'bundle.json'].includes(rel) && !/^shot\.(png|jpg|webp)$/.test(rel)) { res.writeHead(404); res.end(); return; }
    fs.readFile(path.join(dir, rel), (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(rel)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((ok, no) => {
    server.once('error', no);
    server.listen(Number(opts.port) || 0, opts.host || '127.0.0.1', () => ok({ server, port: server.address().port, prefix }));
  });
}

function saveDataUrl(dataUrl, file) {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return false;
  fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
  return true;
}

// Pull a submission out of whatever it arrived in: a JSON file, a db listing, or text pasted from the copy dialog.
function extractPayload(text) {
  const found = [];
  const dig = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    if (Array.isArray(o.marks) && typeof o.text === 'string') { found.push(o); return; }
    for (const v of Array.isArray(o) ? o : Object.values(o)) dig(v, depth + 1);
  };
  const tryParse = (s) => { try { dig(JSON.parse(s), 0); } catch (e) { /* not json */ } };
  tryParse(text);
  if (!found.length) for (const line of text.split(/\r?\n/)) { const i = line.indexOf('{'); if (i >= 0) tryParse(line.slice(i)); }
  if (!found.length) {
    for (let i = text.indexOf('{'); i >= 0 && !found.length; i = text.indexOf('{', i + 1)) {
      let depth = 0, str = false, escp = false;
      for (let j = i; j < text.length; j++) {
        const c = text[j];
        if (str) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') str = false; continue; }
        if (c === '"') str = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { tryParse(text.slice(i, j + 1)); break; }
      }
    }
  }
  if (!found.length) return null;
  found.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  return found[found.length - 1];          // newest
}

const SHAPE = { rect: 'box', ellipse: 'circle', arrow: 'arrow', free: 'freehand stroke', pin: 'point' };

function elLine(e) {
  if (!e) return '(no element data)';
  const parts = ['`' + e.sel + '`'];
  if (e.text) parts.push('text ' + JSON.stringify(e.text));
  if (e.label) parts.push('label ' + JSON.stringify(e.label));
  if (e.role) parts.push('role=' + e.role);
  if (e.comp) parts.push('component <' + e.comp + '>');
  if (e.src) parts.push('source ' + e.src);
  if (e.box) parts.push('at ' + e.box.map(Math.round).join(','));
  return parts.join(' · ');
}

// The text Claude reads: the user's message in their own order, then what each number points at.
function summarize(p, files) {
  const L = [];
  L.push('# point-here: marks from the user');
  L.push('');
  if (p.source) L.push('Screen: ' + p.source);
  L.push('Page size: ' + p.page.width + '×' + p.page.height + ' CSS px. Coordinates below are x,y,w,h in page px from the top-left. Input: ' + (p.input || 'unknown') + '.');
  L.push('');
  L.push('## Message (verbatim; the circled numbers sit exactly where the user made each mark while typing)');
  L.push('');
  L.push(p.text.trim() ? p.text.split('\n').map((l) => '> ' + l).join('\n') : '> (no text; marks only)');
  L.push('');
  L.push('## Marks');
  L.push('');
  const byId = new Map(p.marks.map((m) => [m.id, m]));
  const ids = (p.order || []).filter((id) => byId.has(id));
  for (const m of p.marks) if (!ids.includes(m.id)) ids.push(m.id);
  if (!ids.length) L.push('(none)');
  for (const id of ids) {
    const m = byId.get(id);
    if (m.shape === 'arrow') {
      L.push(`${id}. arrow from (${Math.round(m.x1)},${Math.round(m.y1)}) to (${Math.round(m.x2)},${Math.round(m.y2)})`);
      if (m.from || m.to) { L.push('   - starts on: ' + elLine(m.from)); L.push('   - ends on: ' + elLine(m.to)); }
    } else if (m.shape === 'pin') {
      L.push(`${id}. point at (${Math.round(m.x)},${Math.round(m.y)})`);
    } else {
      const how = m.tap ? 'tapped element' : SHAPE[m.shape] + (m.snapped ? ' (snapped to the element it outlined)' : '');
      L.push(`${id}. ${how} at ${[m.x, m.y, m.w, m.h].map(Math.round).join(',')}`);
      if (m.target) L.push('   - ' + (m.within ? 'a region inside: ' : 'element: ') + elLine(m.target));
      if (m.contains && m.contains.length) { L.push('   - covers:'); for (const e of m.contains) L.push('     - ' + elLine(e)); }
    }
  }
  L.push('');
  if (files && (files.annotated || files.focus)) {
    L.push('## Images (Read these before acting)');
    L.push('');
    if (files.focus) L.push('- close-up of the marked area: ' + files.focus);
    if (files.annotated) L.push('- whole screen with marks: ' + files.annotated);
    L.push('');
  }
  return L.join('\n');
}

module.exports = { parseArgs, fail, loadPlaywright, launchBrowser, imageSize, serveDir, saveDataUrl, extractPayload, summarize };
