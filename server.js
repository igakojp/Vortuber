// VorTuber local server. No npm packages needed: run `node server.js`.
//  - Serves the app from ./public
//  - Forwards /vortex/... to https://playvortex.io/... (Vortex sends no CORS headers, so the browser can't fetch it directly)
//  - Downloads the MediaPipe tracking models once and serves them from ./cache (/mp/...)
//  - Relays live tracking data from the control page to every OBS overlay over a WebSocket at /ws
//  - Reads key presses for the avatar's keyboard while that is turned on (keys.ps1)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = Number(process.env.PORT) || 7420;
const PUBLIC = path.join(__dirname, 'public');
const VORTEX = 'https://playvortex.io';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.glb': 'model/gltf-binary',
};

// ---------- Vortex proxy ----------
// Only the read-only endpoints the avatar needs are forwarded.
const ALLOWED = [
  /^assets\/(male|female)\.glb$/,
  /^api\/users\/\d+\/outfit$/,
  /^api\/users\/search$/,
  /^api\/clothing\/image\/\d+$/,
  /^api\/meshes$/,
];
const cache = new Map(); // url -> { at, status, type, body }
const CACHE_MAX = 300;
const ttlFor = (p) => (p.includes('/outfit') || p.includes('/search') ? 15 * 1000 : 6 * 60 * 60 * 1000);

// Vortex's face list for the talking-face picker, cut out of its (large) public catalog.
let faceList = null; // { at, body }
async function faces(res) {
  try {
    if (!faceList || Date.now() - faceList.at > 60 * 60 * 1000) {
      const r = await fetch(`${VORTEX}/api/catalog/init`, { headers: { 'User-Agent': 'VorTuber/1.0 (local avatar overlay)' } });
      if (!r.ok) throw new Error(`Vortex answered ${r.status}`);
      const { items } = await r.json();
      const list = items.filter((it) => it.type === 'face').map((it) => ({ id: it.id, name: it.name }));
      faceList = { at: Date.now(), body: JSON.stringify(list) };
    }
    send(res, 200, 'application/json', faceList.body);
  } catch (err) {
    send(res, 502, 'text/plain', `Couldn't get the face list: ${err.message}`);
  }
}

async function proxy(req, res, rest, search) {
  if (!ALLOWED.some((re) => re.test(rest))) return send(res, 404, 'text/plain', 'Not allowed');
  const url = `${VORTEX}/${rest}${search}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlFor(rest)) return send(res, hit.status, hit.type, hit.body);
  try {
    const get = () => fetch(url, { headers: { 'User-Agent': 'VorTuber/1.0 (local avatar overlay)' } });
    let r;
    try { r = await get(); } catch { await new Promise((ok) => setTimeout(ok, 800)); r = await get(); }
    if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 1500)); r = await get(); }
    const body = Buffer.from(await r.arrayBuffer());
    const type = r.headers.get('content-type') || 'application/octet-stream';
    if (r.ok) {
      cache.set(url, { at: Date.now(), status: r.status, type, body });
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    }
    send(res, r.status, type, body);
  } catch (err) {
    send(res, 502, 'text/plain', `Couldn't reach Vortex: ${err.message}`);
  }
}

// ---------- Tracking models (MediaPipe), kept on disk ----------
// Downloaded once from the official CDNs, then served from ./cache so tracking starts fast and works offline.
const MP_VERSION = '0.10.14';
const MP_SOURCES = {
  lib: { base: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/`, ok: /^(vision_bundle\.mjs|wasm\/vision_wasm_internal\.(js|wasm)|wasm\/vision_wasm_nosimd_internal\.(js|wasm))$/ },
  models: { base: 'https://storage.googleapis.com/mediapipe-models/', ok: /^(pose_landmarker\/pose_landmarker_(lite|full|heavy)|hand_landmarker\/hand_landmarker|face_landmarker\/face_landmarker)\/float16\/(1|latest)\/[a-z_]+\.task$/ },
};
const MP_CACHE = path.join(__dirname, 'cache', 'mediapipe');
const MP_TYPES = { '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.task': 'application/octet-stream' };
const mpInflight = new Map();

async function mediapipe(res, kind, rest) {
  const src = MP_SOURCES[kind];
  if (!src || !src.ok.test(rest)) return send(res, 404, 'text/plain', 'Not allowed');
  const file = path.join(MP_CACHE, kind === 'lib' ? MP_VERSION : 'models', ...rest.split('/'));
  const type = MP_TYPES[path.extname(file)] || 'application/octet-stream';
  try {
    if (!fs.existsSync(file)) {
      if (!mpInflight.has(file)) {
        mpInflight.set(file, (async () => {
          console.log(`  Downloading tracking file: ${rest}`);
          const r = await fetch(src.base + rest);
          if (!r.ok) throw new Error(`download failed (${r.status})`);
          const body = Buffer.from(await r.arrayBuffer());
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(`${file}.part`, body);
          fs.renameSync(`${file}.part`, file);
        })().finally(() => mpInflight.delete(file)));
      }
      await mpInflight.get(file);
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'max-age=86400' });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    send(res, 502, 'text/plain', `Couldn't get tracking file: ${err.message}`);
  }
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveStatic(res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'text/plain', 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'text/plain', 'Not found');
    send(res, 200, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', data);
  });
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');
  if (u.pathname.startsWith('/vortex/')) return proxy(req, res, u.pathname.slice('/vortex/'.length), u.search);
  if (u.pathname === '/faces.json') return faces(res);
  const mp = u.pathname.match(/^\/mp\/(lib|models)\/(.+)$/);
  if (mp) return mediapipe(res, mp[1], mp[2]);
  serveStatic(res, u.pathname);
});

// ---------- Minimal WebSocket relay ----------
const clients = new Set();
let lastConfig = null; // replayed to overlays that connect later

function frame(text) {
  const payload = Buffer.from(text);
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x81, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
}

function broadcast(from, text) {
  const data = frame(text);
  for (const c of clients) if (c !== from && !c.destroyed) c.write(data);
}

// ---------- Key presses for the avatar's keyboard ----------
// Only read while a control page has the keyboard turned on. They go to VorTuber's own pages and are never saved.
const keyUsers = new Map(); // control page -> { hide }
let reader = null;
let keyStatus = { state: 'off' };
// Keys to show instead when the real ones are hidden: letters, numbers and the ones around them.
const ANY_KEY = ['2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '1e', '1f', '20', '21', '22', '23', '24', '25', '26', '2c', '2d', '2e', '2f', '30', '31', '32', '33', '34'];
const shownAs = new Map(); // real key -> the key that is shown

function setKeyStatus(state, message) {
  keyStatus = { state, message };
  const data = frame(JSON.stringify({ type: 'keys', ...keyStatus }));
  for (const c of keyUsers.keys()) if (!c.destroyed) c.write(data);
}

function sendKey(code, down) {
  if (down) {
    const hide = [...keyUsers.values()].some((u) => u.hide);
    shownAs.set(code, hide ? ANY_KEY[crypto.randomInt(ANY_KEY.length)] : code);
  }
  const shown = shownAs.get(code);
  if (!shown) return;
  if (!down) shownAs.delete(code);
  broadcast(null, JSON.stringify({ type: 'key', code: shown, down }));
}

function startKeys() {
  if (reader) return;
  if (process.platform !== 'win32') return setKeyStatus('error', 'The keyboard only works on Windows.');
  setKeyStatus('starting');
  const run = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'keys.ps1'), String(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  reader = run;
  let rest = '';
  let problem = '';
  run.stdout.on('data', (chunk) => {
    if (run !== reader) return;
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      if (line === 'ready') { setKeyStatus('on'); continue; }
      const m = line.match(/^([du]) ([0-9a-f]{1,4})$/);
      if (m) sendKey(m[2], m[1] === 'd');
    }
  });
  run.stderr.on('data', (chunk) => { problem = (problem + chunk).slice(-500); });
  const ended = (why) => {
    if (run !== reader) return; // turned off on purpose
    reader = null;
    releaseKeys();
    setKeyStatus('error', `Couldn't read the keyboard. ${why || problem}`.trim());
  };
  run.on('error', (err) => ended(err.message));
  run.on('close', () => ended(''));
}

function releaseKeys() { for (const code of [...shownAs.keys()]) sendKey(code, false); }

function stopKeys() {
  if (!reader) return;
  const run = reader;
  reader = null;
  run.kill();
  releaseKeys();
}

function keyRequest(socket, m) {
  if (m.on) {
    keyUsers.set(socket, { hide: !!m.hide });
    if (reader) setKeyStatus(keyStatus.state); else startKeys();
  } else {
    keyUsers.delete(socket);
    if (!keyUsers.size) stopKeys();
  }
}

// Only VorTuber's own pages may connect. Otherwise any website you visit could listen in.
const OWN_PAGES = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);

server.on('upgrade', (req, socket) => {
  if (!OWN_PAGES.has(req.headers.origin)) return socket.destroy();
  if (new URL(req.url, 'http://localhost').pathname !== '/ws' || !req.headers['sec-websocket-key']) return socket.destroy();
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  clients.add(socket);
  if (lastConfig) socket.write(frame(lastConfig));

  let buf = Buffer.alloc(0);
  let parts = [];
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80;
      const op = buf[0] & 0x0f;
      const masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const maskOff = off;
      if (masked) off += 4;
      if (buf.length < off + len) return;
      const payload = Buffer.from(buf.subarray(off, off + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= buf[maskOff + (i & 3)];
      buf = buf.subarray(off + len);

      if (op === 8) { socket.end(Buffer.from([0x88, 0])); return; }
      if (op === 9) { socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload])); continue; }
      if (op === 1 || op === 0) {
        parts.push(payload);
        if (!fin) continue;
        const text = Buffer.concat(parts).toString();
        parts = [];
        if (text.startsWith('{"type":"keys"')) { try { keyRequest(socket, JSON.parse(text)); } catch { /* not a real request */ } continue; }
        if (text.startsWith('{"type":"config"')) lastConfig = text;
        broadcast(socket, text);
      }
    }
  });
  const drop = () => { clients.delete(socket); if (keyUsers.delete(socket) && !keyUsers.size) stopKeys(); };
  socket.on('close', drop);
  socket.on('error', drop);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log('');
    console.log(`  VorTuber is already running (port ${PORT} is in use), so this window isn't needed.`);
    console.log(`  Use the page at http://localhost:${PORT}/ . To restart, close the other VorTuber window first.`);
    console.log(`  (If another program uses port ${PORT}, start with a different one:  set PORT=7421 & node server.js)`);
    process.exit(0);
  }
  throw err;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('  VorTuber is running.');
  console.log(`  Control page (open in Chrome/Edge):  http://localhost:${PORT}/`);
  console.log(`  OBS Browser Source URL:              http://localhost:${PORT}/overlay.html`);
  console.log('');
  console.log('  Leave this window open while streaming. Press Ctrl+C to stop.');
});
