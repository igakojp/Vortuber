// VorTuber's local server. The desktop app starts it (desktop/app.js).
//  - Serves the pages in ./public: the control page only to the app, the overlay to OBS
//  - Forwards /vortex/... to https://playvortex.io/... (Vortex sends no CORS headers, so the browser can't fetch it directly)
//  - Downloads the MediaPipe tracking models once and serves them from ./cache (/mp/...)
//  - Relays live tracking data from the control page to every OBS overlay over a WebSocket at /ws
//  - Reads the keys and the mouse for the avatar's keyboard and the shortcuts while those are used (keys.ps1, desktop/keys.c on a Mac and desktop/keys-linux.c on Linux)
//  - Saves the recordings that the control page makes
//  - Reads where the VR headset, controllers and trackers are while a control page uses VR (vr.ps1).
//    On a Mac and on Linux the headset's own browser sends it (public/headset.html)
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 7420;
const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const PUBLIC = path.join(__dirname, 'public');
const FILES = process.env.VORTUBER_FILES || __dirname; // where downloads are kept
const CONTROL = path.join(PUBLIC, 'index.html');
const KEY = process.env.VORTUBER_KEY; // the app sends this along, so the control page only opens there
const VORTEX = 'https://playvortex.io';

// Changes whenever one of the pages does. OBS keeps its page open during an update, so that is how the page finds out.
const VERSION = (() => {
  const hash = crypto.createHash('sha1');
  const add = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = path.join(dir, f.name);
      if (f.isDirectory()) add(at); else hash.update(path.relative(PUBLIC, at)).update(fs.readFileSync(at));
    }
  };
  add(PUBLIC);
  return hash.digest('hex');
})();

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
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
const MP_CACHE = path.join(FILES, 'cache', 'mediapipe');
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

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'text/plain', 'Forbidden');
  if (file.toLowerCase() === CONTROL.toLowerCase() && (!KEY || req.headers['x-vortuber'] !== KEY)) return send(res, 403, 'text/plain; charset=utf-8', 'Open the VorTuber app to change your settings. For OBS, use /overlay.html');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'text/plain', 'Not found');
    send(res, 200, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', data);
  });
}

// ---------- Recordings: the control page makes the video, and this saves it as it comes in ----------
const VIDEOS = process.env.VORTUBER_VIDEOS || path.join(require('os').homedir(), 'Videos', 'VorTuber');
let recording = null; // { file, handle }
async function record(req, res, what, at) {
  if (!KEY || req.headers['x-vortuber'] !== KEY) return send(res, 403, 'text/plain', 'Forbidden');
  try {
    if (what === 'start') {
      if (recording) await recording.handle.close().catch(() => {});
      recording = null;
      fs.mkdirSync(VIDEOS, { recursive: true });
      const d = new Date(), two = (n) => String(n).padStart(2, '0');
      const name = `VorTuber ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
      for (let n = 1; !recording; n++) {
        const file = path.join(VIDEOS, `${name}${n > 1 ? ` (${n})` : ''}.webm`);
        try { recording = { file, handle: await fs.promises.open(file, 'wx') }; } catch (err) { if (err.code !== 'EEXIST') throw err; }
      }
      return send(res, 200, 'text/plain; charset=utf-8', path.basename(recording.file));
    }
    if (what === 'write') {
      if (!recording || !Number.isSafeInteger(at) || at < 0) return send(res, 409, 'text/plain', 'Nothing is being recorded.');
      const { handle } = recording;
      for await (const part of req) { await handle.write(part, 0, part.length, at); at += part.length; }
      return send(res, 200, 'text/plain', 'ok');
    }
    if (what === 'end') {
      const done = recording;
      recording = null;
      if (done) {
        const { size } = await done.handle.stat();
        await done.handle.close();
        if (size <= 1024) fs.unlinkSync(done.file); // only the start of a file, without any picture
      }
      return send(res, 200, 'text/plain', 'ok');
    }
    if (what === 'show') {
      fs.mkdirSync(VIDEOS, { recursive: true });
      const name = path.basename(u8(await readAll(req)));
      const file = path.join(VIDEOS, name);
      if (LINUX) spawn('xdg-open', [VIDEOS], { stdio: 'ignore', env: { ...process.env, LD_LIBRARY_PATH: undefined } }).on('error', () => {});
      // Explorer wants its quotes exactly like this.
      else if (MAC) spawn('open', name && fs.existsSync(file) ? ['-R', file] : [VIDEOS]).on('error', () => {});
      else if (name && fs.existsSync(file)) spawn('explorer.exe', [`/select,"${file}"`], { windowsVerbatimArguments: true }).on('error', () => {});
      else spawn('explorer.exe', [VIDEOS]).on('error', () => {});
      return send(res, 200, 'text/plain', 'ok');
    }
    send(res, 404, 'text/plain', 'Not found');
  } catch (err) {
    send(res, 500, 'text/plain; charset=utf-8', err.code === 'ENOSPC' ? 'the disk is full.' : err.message);
  }
}
const u8 = (body) => body.toString('utf8');
async function readAll(req) { const parts = []; for await (const p of req) parts.push(p); return Buffer.concat(parts); }

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && u.pathname.startsWith('/record/')) return record(req, res, u.pathname.slice('/record/'.length), Number(u.searchParams.get('at')));
  if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');
  if (u.pathname.startsWith('/vortex/')) return proxy(req, res, u.pathname.slice('/vortex/'.length), u.search);
  if (u.pathname === '/faces.json') return faces(res);
  const mp = u.pathname.match(/^\/mp\/(lib|models)\/(.+)$/);
  if (mp) return mediapipe(res, mp[1], mp[2]);
  serveStatic(req, res, u.pathname);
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

// ---------- Keys and mouse for the avatar's keyboard ----------
// Only read while a control page has the keyboard turned on or a shortcut is set. With only shortcuts, no keys are
// passed on. With the keyboard on, they go to VorTuber's own pages. They are never saved.
const keyUsers = new Map(); // control page -> { on, hide, mouse, shortcuts, pause }
const someUser = (test) => [...keyUsers.values()].some(test);
let reader = null;
let keyStatus = { state: 'off' };
let keysAgain = null; // macOS doesn't allow it yet, so try again soon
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
    if (!someUser((u) => u.on)) return;
    const hide = someUser((u) => u.on && u.hide);
    shownAs.set(code, hide ? ANY_KEY[crypto.randomInt(ANY_KEY.length)] : code);
  }
  const shown = shownAs.get(code);
  if (!shown) return;
  if (!down) shownAs.delete(code);
  broadcast(null, JSON.stringify({ type: 'key', code: shown, down }));
}

// ---------- Expressions: a shortcut turns one on, and the same one again turns it off ----------
let expression = null; // the id of the one that is on
const heldKeys = new Set(); // the real keys that are down
const MODIFIERS = { ctrl: ['1d', 'e01d'], alt: ['38', 'e038'], shift: ['2a', '36'] };

function setExpression(id) {
  expression = typeof id === 'string' ? id : null;
  broadcast(null, JSON.stringify({ type: 'expression', id: expression }));
}

// ---------- Glitch: off when VorTuber opens, and its shortcut turns it on and off ----------
const GLITCH = 'glitch'; // the id of its shortcut
let glitchAt = null; // when it was turned on

function setGlitch(on) {
  glitchAt = on ? glitchAt ?? Date.now() : null;
  broadcast(null, JSON.stringify({ type: 'glitch', at: glitchAt }));
}

// ---------- Sitting down: works the same way, and the app remembers it ----------
const SIT = 'sit';
let sitting = null; // null until the app says how it was

function setSitting(on) {
  sitting = on;
  broadcast(null, JSON.stringify({ type: 'sit', on: sitting }));
}

function checkShortcut(code) {
  if (someUser((u) => u.pause)) return;
  const hits = [...keyUsers.values()].flatMap((u) => u.shortcuts)
    .filter((s) => s.code === code && s.mods.every((m) => MODIFIERS[m].some((k) => heldKeys.has(k))))
    .sort((a, b) => b.mods.length - a.mods.length); // Ctrl + F1 goes before F1
  if (!hits.length) return;
  if (hits[0].id === GLITCH) setGlitch(glitchAt === null);
  else if (hits[0].id === SIT) setSitting(!sitting);
  else setExpression(hits[0].id === expression ? null : hits[0].id);
}

const heldButtons = new Set();
function sendClick(button, down) {
  if (down) heldButtons.add(button); else heldButtons.delete(button);
  broadcast(null, JSON.stringify({ type: 'click', button, down }));
}

function readLine(line) {
  if (line === 'ready') return setKeyStatus('on');
  const [kind, ...v] = line.split(' ');
  if ((kind === 'd' || kind === 'u') && /^[0-9a-f]{1,4}$/.test(v[0])) {
    if (kind === 'd') { heldKeys.add(v[0]); checkShortcut(v[0]); } else heldKeys.delete(v[0]);
    return sendKey(v[0], kind === 'd');
  }
  const n = v.map(Number);
  if (!n.every(Number.isFinite)) return;
  if (kind === 'b') sendClick(n[0], n[1] === 1);
  else if (kind === 'w') broadcast(null, JSON.stringify({ type: 'wheel', by: n[0] }));
  else if (kind === 'm' && n.length === 6) broadcast(null, JSON.stringify({ type: 'mouse', all: [n[0] / 1000, n[1] / 1000], one: [n[2] / 1000, n[3] / 1000], move: [n[4], n[5]] }));
}

// The mouse is only read while a page shows it.
function askMouse() { if (reader) reader.stdin.write(`mouse ${someUser((u) => u.on && u.mouse) ? 1 : 0}\n`); }

const KEY_READER = process.env.VORTUBER_KEYS; // on a Mac and on Linux it's a program inside the app
const NOT_ALLOWED = MAC ? 'Allow VorTuber in System Settings, under Privacy & Security, Input Monitoring. If it is already on there, restart VorTuber.'
  : 'Your desktop uses Wayland, which hides the keys from VorTuber. Open a terminal, type: sudo usermod -aG input $USER and restart the PC. Or pick X11 or Xorg where you log in.';
function startKeys(again = false) {
  if (reader) return;
  clearTimeout(keysAgain);
  if (MAC || LINUX ? !KEY_READER : process.platform !== 'win32') return setKeyStatus('error', "The keyboard doesn't work on this computer.");
  if (!again) setKeyStatus('starting');
  const run = MAC || LINUX ? spawn(KEY_READER, again ? ['--again'] : [], { stdio: ['pipe', 'pipe', 'pipe'] })
    : spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'keys.ps1'), String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  reader = run;
  const startedAt = Date.now();
  run.stdin.on('error', () => {}); // it already stopped
  askMouse();
  let rest = '';
  let problem = '';
  run.stdout.on('data', (chunk) => {
    if (run !== reader) return;
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(readLine);
  });
  run.stderr.on('data', (chunk) => { problem = (problem + chunk).slice(-500); });
  const ended = (why, code) => {
    if (run !== reader) return; // turned off on purpose
    reader = null;
    heldKeys.clear();
    releaseKeys();
    if ((MAC || LINUX) && code === 3) {
      setKeyStatus('error', NOT_ALLOWED);
      keysAgain = setTimeout(() => { if (keyUsers.size) startKeys(true); }, 3000);
      return;
    }
    if (Date.now() - startedAt > 20000 && keyUsers.size) return startKeys(); // it worked until now, so start it again
    setKeyStatus('error', `Couldn't read the keyboard. ${why || problem}`.trim());
  };
  run.on('error', (err) => ended(err.message));
  run.on('close', (code) => ended('', code));
}

function releaseKeys() {
  for (const code of [...shownAs.keys()]) sendKey(code, false);
  for (const button of [...heldButtons]) sendClick(button, false);
}

function stopKeys() {
  clearTimeout(keysAgain);
  heldKeys.clear();
  if (!reader) return;
  const run = reader;
  reader = null;
  run.kill();
  releaseKeys();
}

function keyRequest(socket, m) {
  const shortcuts = (Array.isArray(m.shortcuts) ? m.shortcuts : [])
    .filter((s) => s && typeof s.id === 'string' && typeof s.code === 'string' && Array.isArray(s.mods) && s.mods.every((k) => Object.hasOwn(MODIFIERS, k)));
  if (m.on || shortcuts.length) {
    keyUsers.set(socket, { on: !!m.on, hide: !!m.hide, mouse: !!m.mouse, shortcuts, pause: !!m.pause });
    if (reader) { askMouse(); setKeyStatus(keyStatus.state); } else startKeys();
    if (!someUser((u) => u.on)) releaseKeys();
  } else dropUser(socket);
}

function dropUser(socket) {
  if (!keyUsers.delete(socket)) return;
  if (!keyUsers.size) return stopKeys();
  askMouse();
  if (!someUser((u) => u.on)) releaseKeys();
}

// ---------- VR: only read while a control page has it turned on. It goes to that page, not to OBS ----------
const vrUsers = new Set();
const vrNames = new Map(); // device number -> { kind, hand, used, type, serial, battery }
let vrReader = null;
let vrStatus = { state: 'off' };
let vrAgain = null;
const tellVr = (message) => { const data = frame(JSON.stringify(message)); for (const c of vrUsers) if (!c.destroyed && c.writableLength < 65536) c.write(data); };

function setVrStatus(state, message) {
  vrStatus = { state, message };
  tellVr({ type: 'vr', ...vrStatus });
}

function readVr(line) {
  const [kind, ...v] = line.split(' ');
  if (kind === 's') return setVrStatus(v[0]);
  if (kind === 'n') { vrNames.set(Number(v[0]), { kind: Number(v[1]), hand: Number(v[2]), used: v[3] === '1', type: v[4] || '-', serial: v[5] && v[5] !== '-' ? v[5] : '', battery: Number(v[6] ?? -1) }); return; }
  const n = v.map(Number);
  if (kind !== 'f' || n.length % 9 || !n.every(Number.isFinite)) return;
  const devices = [];
  for (let i = 0; i < n.length; i += 9) {
    const name = vrNames.get(n[i]);
    if (name) devices.push({ id: n[i], ...name, ok: n[i + 1] === 1, p: n.slice(i + 2, i + 5).map((x) => x / 1000), q: n.slice(i + 5, i + 9).map((x) => x / 10000) });
  }
  tellVr({ type: 'vrplace', devices });
}

function startVr() {
  if (vrReader) return;
  if (HEADSET_PAGE) return startHeadset();
  if (process.platform !== 'win32') return setVrStatus('error', "VR doesn't work on this computer.");
  if (vrStatus.state !== 'error') setVrStatus('starting');
  const run = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'vr.ps1'), String(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  vrReader = run;
  const startedAt = Date.now();
  let rest = '';
  let problem = '';
  run.stdout.on('data', (chunk) => {
    if (run !== vrReader) return;
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(readVr);
  });
  run.stderr.on('data', (chunk) => { problem = (problem + chunk).slice(-500); });
  const ended = (why) => {
    if (run !== vrReader) return; // turned off on purpose
    vrReader = null;
    vrNames.clear();
    // SteamVR can take it along when it closes, so start it again.
    if (Date.now() - startedAt > 10000 && vrUsers.size) return startVr();
    setVrStatus('error', `Couldn't use SteamVR. ${why || problem}`.trim());
    clearTimeout(vrAgain);
    vrAgain = setTimeout(() => { if (vrUsers.size) startVr(); }, 10000); // nobody can click with a headset on
  };
  run.on('error', (err) => ended(err.message));
  run.on('close', () => ended(''));
}

function dropVrUser(socket) {
  if (!vrUsers.delete(socket) || vrUsers.size) return;
  const run = vrReader;
  vrReader = null;
  vrNames.clear();
  vrStatus = { state: 'off' };
  if (run) run.kill();
}

function vrRequest(socket, m) {
  if (!m.on) return dropVrUser(socket);
  vrUsers.add(socket);
  if (vrReader) setVrStatus(vrStatus.state, vrStatus.message); else startVr();
}

// ---------- VR on a Mac and on Linux: the headset opens a page in its own browser, which sends where it and the hands are ----------
// Browsers only share that over https, so there is a second server with a certificate it makes itself. It only runs
// while VR is on, only has that one page, and only answers to an address with the right code.
const HEADSET_PAGE = MAC || LINUX || !!process.env.VORTUBER_HEADSET; // the second one is for trying things out
const HEADSET_PORT = PORT + 1;
const HEADSET_FILES = path.join(FILES, 'headset');

const CERTIFICATE = `[req]
distinguished_name = name
x509_extensions = use
prompt = no
[name]
CN = VorTuber
[use]
subjectAltName = DNS:vortuber.local
extendedKeyUsage = serverAuth
basicConstraints = critical, CA:FALSE
`;

// -> { key, cert, code }. They stay the same, so the headset can keep the address.
async function headsetFiles() {
  const at = (name) => path.join(HEADSET_FILES, name);
  const old = () => { try { return Date.now() - fs.statSync(at('cert.pem')).mtimeMs > 700 * 86400000; } catch { return true; } };
  if (old()) {
    fs.mkdirSync(HEADSET_FILES, { recursive: true, mode: 0o700 });
    fs.writeFileSync(at('cert.conf'), CERTIFICATE);
    await new Promise((ok, no) => execFile(MAC ? '/usr/bin/openssl' : 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '800', '-config', at('cert.conf'), '-keyout', at('key.pem'), '-out', at('cert.pem')],
      { timeout: 20000, env: { ...process.env, LD_LIBRARY_PATH: undefined } }, (err) => (err ? no(new Error(err.code === 'ENOENT' ? 'install openssl first' : "the certificate couldn't be made")) : ok())));
    fs.chmodSync(at('key.pem'), 0o600);
  }
  let code = '';
  try { code = fs.readFileSync(at('code.txt'), 'utf8').trim(); } catch { /* the first time */ }
  if (!/^\d{6}$/.test(code)) { code = String(crypto.randomInt(1e6)).padStart(6, '0'); fs.writeFileSync(at('code.txt'), code, { mode: 0o600 }); }
  return { key: fs.readFileSync(at('key.pem')), cert: fs.readFileSync(at('cert.pem')), code };
}

// This computer's address on the Wi-Fi or the cable, and not one of a virtual network.
function ownAddress() {
  const all = Object.entries(os.networkInterfaces()).filter(([name]) => (MAC ? name.startsWith('en') : !LINUX || /^(en|eth|wl)/.test(name))).sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([, list]) => list).filter((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'));
  return (all.find((n) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(n.address)) || all[0])?.address || '';
}

// Some headsets also work out where the rest of the body is. Those places count as trackers.
const BODY_PARTS = ['waist', 'chest', 'left_elbow', 'right_elbow', 'left_knee', 'right_knee', 'left_foot', 'right_foot'];

// What the page sends, or null when it isn't right.
function headsetPlaces(text) {
  let list;
  try { list = JSON.parse(text).devices; } catch { return null; }
  const numbers = (v, n, most) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) <= most);
  if (!Array.isArray(list) || list.length > 3 + BODY_PARTS.length) return null;
  return list.filter((d) => d && (d.kind === 1 || (d.kind === 2 && (d.hand === 1 || d.hand === 2)) || (d.kind === 3 && BODY_PARTS.includes(d.part))) && numbers(d.p, 3, 100) && numbers(d.q, 4, 1.1))
    .map((d) => ({
      id: d.kind === 1 ? 0 : d.kind === 2 ? d.hand : 3 + BODY_PARTS.indexOf(d.part), kind: d.kind, hand: d.kind === 2 ? d.hand : 0, used: d.used === true, ok: d.ok !== false,
      type: d.kind === 3 ? `vive_tracker_${d.part}` : 'browser', serial: d.kind === 3 ? `headset-${d.part}` : '', battery: -1, p: d.p, q: d.q,
    }));
}

async function startHeadset() {
  const run = { kill() { clearInterval(run.timer); run.headset?.destroy(); run.server?.close(); run.server?.closeAllConnections(); } };
  vrReader = run;
  setVrStatus('starting');
  const failed = (why) => { if (run !== vrReader) return; run.kill(); vrReader = null; setVrStatus('error', `Couldn't get ready for your headset: ${why}`); };
  let files;
  try { files = await headsetFiles(); } catch (err) { return failed(err.message); }
  if (run !== vrReader) return; // turned off meanwhile

  let wrong = []; // when somebody tried a wrong code
  const right = (url) => {
    wrong = wrong.filter((at) => Date.now() - at < 60000);
    if (wrong.length >= 20) return false; // somebody is guessing
    if (url === `/${files.code}`) return true;
    if (url !== '/favicon.ico') wrong.push(Date.now());
    return false;
  };
  const say = () => { const address = ownAddress(); setVrStatus('page', address && `https://${address}:${HEADSET_PORT}/${files.code}`); };

  run.server = https.createServer({ key: files.key, cert: files.cert }, (req, res) => {
    if (req.method !== 'GET' || !right(req.url)) return send(res, 404, 'text/plain; charset=utf-8', 'Type the whole address that VorTuber shows, also the number at the end.');
    fs.readFile(path.join(PUBLIC, 'headset.html'), (err, page) => (err ? send(res, 500, 'text/plain', 'Not found') : send(res, 200, TYPES['.html'], page)));
  });
  run.server.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    if (req.headers.origin !== `https://${req.headers.host}` || !req.headers['sec-websocket-key'] || !right(req.url)) return socket.destroy();
    run.headset?.destroy(); // the newest one counts
    run.headset = socket;
    acceptSocket(req, socket);
    readFrames(socket, (text) => {
      const devices = run === vrReader && run.headset === socket && headsetPlaces(text);
      if (!devices) return;
      if (vrStatus.state !== 'on') setVrStatus('on');
      tellVr({ type: 'vrplace', devices });
    }, 8192);
    socket.on('close', () => { if (run.headset !== socket) return; run.headset = null; if (run === vrReader) say(); });
  });
  run.server.on('error', (err) => failed(err.code === 'EADDRINUSE' ? `another program uses port ${HEADSET_PORT}.` : err.message));
  run.server.listen(HEADSET_PORT, () => { if (run === vrReader) say(); });
  run.timer = setInterval(() => { if (vrStatus.state === 'page') say(); }, 5000); // the address changes with the Wi-Fi
}

// Only VorTuber's own pages may connect. Otherwise any website you visit could listen in.
const OWN_PAGES = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);

function acceptSocket(req, socket) {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
}

// Calls onText with every message. most: how long one may be.
function readFrames(socket, onText, most = Infinity) {
  let buf = Buffer.alloc(0);
  let parts = [];
  let size = 0;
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
      if (size + len > most) return socket.destroy();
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
        size += len;
        if (!fin) continue;
        const text = Buffer.concat(parts).toString();
        parts = [];
        size = 0;
        onText(text);
      }
    }
  });
}

server.on('upgrade', (req, socket) => {
  if (!OWN_PAGES.has(req.headers.origin)) return socket.destroy();
  if (new URL(req.url, 'http://localhost').pathname !== '/ws' || !req.headers['sec-websocket-key']) return socket.destroy();
  acceptSocket(req, socket);
  clients.add(socket);
  socket.write(frame(JSON.stringify({ type: 'version', id: VERSION })));
  if (lastConfig) socket.write(frame(lastConfig));
  socket.write(frame(JSON.stringify({ type: 'expression', id: expression })));
  socket.write(frame(JSON.stringify({ type: 'glitch', at: glitchAt })));
  socket.write(frame(JSON.stringify({ type: 'sit', on: sitting })));

  readFrames(socket, (text) => {
    if (text.startsWith('{"type":"keys"')) { try { keyRequest(socket, JSON.parse(text)); } catch { /* not a real request */ } return; }
    if (text.startsWith('{"type":"vr"')) { try { vrRequest(socket, JSON.parse(text)); } catch { /* not a real request */ } return; }
    if (text.startsWith('{"type":"expression"')) { try { setExpression(JSON.parse(text).id); } catch { /* not a real request */ } return; }
    if (text.startsWith('{"type":"glitch"')) { try { setGlitch(JSON.parse(text).on === true); } catch { /* not a real request */ } return; }
    if (text.startsWith('{"type":"sit"')) { try { setSitting(JSON.parse(text).to === true); } catch { /* not a real request */ } return; }
    if (text.startsWith('{"type":"config"')) lastConfig = text;
    broadcast(socket, text);
  });
  const drop = () => { clients.delete(socket); dropUser(socket); dropVrUser(socket); };
  socket.on('close', drop);
  socket.on('error', drop);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Port ${PORT} is already in use.`);
    process.exit(98); // the desktop app looks for this number
  }
  throw err;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('VorTuber is running.'); // the desktop app waits for this line
});
