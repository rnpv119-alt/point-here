#!/usr/bin/env node
'use strict';
// Local mode: serve a session folder, wait for the user to press Send, print what they marked, exit.
//
//   node serve.js <session-dir> [--port 0] [--lan] [--no-open] [--timeout 3600]
//
// --lan also listens on the local network so a phone on the same Wi-Fi can open the page and mark by touch.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { parseArgs, fail, serveDir, saveDataUrl, summarize } = require('./lib');

const args = parseArgs(process.argv.slice(2), ['lan', 'no-open']);
const dir = path.resolve(args._[0] || '');
if (!args._[0] || !fs.existsSync(path.join(dir, 'bundle.json'))) fail('usage: node serve.js <session-dir>  (the folder prepare.js printed)');

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  return null;
}
function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { const c = spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }); c.on('error', () => {}); c.unref(); } catch (e) { /* user opens it by hand */ }
}

(async () => {
  const prefix = crypto.randomBytes(6).toString('hex');
  let closing = false;
  const { server, port } = await serveDir(dir, { port: args.port, host: args.lan ? '0.0.0.0' : '127.0.0.1', prefix }, (body) => {
    if (closing || !body || !body.payload) return;
    closing = true;
    const files = {};
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(body.payload, null, 2));
    const img = body.images || {};
    if (saveDataUrl(img.annotated, path.join(dir, 'annotated.jpg'))) files.annotated = path.join(dir, 'annotated.jpg');
    if (saveDataUrl(img.focus, path.join(dir, 'focus.png'))) files.focus = path.join(dir, 'focus.png');
    process.stdout.write('\n' + summarize(body.payload, files) + '\n');
    setTimeout(() => { server.close(); process.exit(0); }, 300);
  });
  const local = `http://127.0.0.1:${port}/${prefix}/`;
  process.stdout.write('point-here is waiting for marks.\nOpen: ' + local + '\n');
  if (args.lan) { const ip = lanAddress(); if (ip) process.stdout.write(`On a phone (same Wi-Fi): http://${ip}:${port}/${prefix}/\n`); }
  if (!args['no-open']) openBrowser(local);
  const limit = (Number(args.timeout) || 3600) * 1000;
  setTimeout(() => { if (!closing) { process.stdout.write('\npoint-here: timed out with no marks sent.\n'); process.exit(2); } }, limit).unref();
})().catch((e) => fail(e.message));
