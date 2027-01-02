// Tries out the Mac app that build-mac.sh made: opens it, clicks through it, and lets one copy replace another.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';

const root = path.resolve(import.meta.dirname, '..');
const built = path.join(process.env.TMPDIR || '/tmp', 'vortuber-mac/dist/mac-universal/VorTuber.app');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vortuber-test-'));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const line = (text) => String(text).slice(0, 2500).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A');
let failed = 0;
// must: the app isn't released without it. The others depend on what GitHub's Macs have, and are only shown.
function check(name, ok, detail = '', must = true) {
  if (!ok && must) failed++;
  console.log(`::${ok ? 'notice' : must ? 'error' : 'warning'} title=${ok ? 'OK' : 'Not OK'}: ${name}::${line(detail || (ok ? 'yes' : 'no'))}`);
}
const PORT = 7450;
const DEBUG = 9450;

// ---------- The files ----------
const kinds = (file) => execFileSync('lipo', ['-archs', file]).toString().trim();
check('works on both kinds of Mac', ['Contents/MacOS/VorTuber', 'Contents/Resources/keys'].every((f) => /x86_64/.test(kinds(path.join(built, f))) && /arm64/.test(kinds(path.join(built, f)))), kinds(path.join(built, 'Contents/Resources/keys')));
try { execFileSync('codesign', ['--verify', '--deep', '--strict', built], { stdio: 'pipe' }); check('signature', true); } catch (err) { check('signature', false, err.stderr); }

// ---------- The app ----------
const app = spawn(path.join(built, 'Contents/MacOS/VorTuber'), [`--remote-debugging-port=${DEBUG}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  { env: { ...process.env, PORT: String(PORT), VORTUBER_DATA: path.join(tmp, 'data'), VORTUBER_VIDEOS: path.join(tmp, 'videos') } });
let said = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => { said = (said + d).slice(-4000); });
let page = null;
for (let i = 0; i < 300 && !page; i++) {
  await wait(300);
  page = (await fetch(`http://127.0.0.1:${DEBUG}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.url.startsWith('http://localhost'));
}
check('opens', !!page, page ? '' : said);
if (page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok) => { ws.onopen = ok; });
  let n = 0;
  const answers = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); answers.get(m.id)?.(m.result); };
  const cmd = (method, params = {}) => new Promise((ok) => { answers.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = async (code) => { const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${code}})()`, returnByValue: true, awaitPromise: true, userGesture: true }); return r.exceptionDetails ? `ERROR ${r.exceptionDetails.exception?.description}` : r.result?.value; };
  const until = async (code, ms) => { const from = Date.now(); let v; do { v = await run(code); if (v && !String(v).startsWith('ERROR')) return v; await wait(200); } while (Date.now() - from < ms); return false; };
  const text = (id) => run(`return document.getElementById('${id}').textContent`);
  const click = (id) => run(`document.getElementById('${id}').click()`);
  const picture = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r?.data) fs.writeFileSync(path.join(root, 'dist', `${name}.png`), Buffer.from(r.data, 'base64')); };
  await cmd('Runtime.enable');

  check('connects to its server', await until("return document.getElementById('linkStatus').textContent === 'Connected'", 20000));
  check('shows the avatar', await until("return document.getElementById('userMsg').textContent.startsWith('Showing')", 40000), await text('userMsg'), false);
  check('knows that it is a Mac', /Mac/.test(await run('return navigator.platform')));
  check('the page for OBS', (await fetch(`http://localhost:${PORT}/overlay.html`)).ok);
  await picture('open');

  await click('keyToggle');
  await wait(2500);
  const keys = await run("return document.getElementById('keyMsg').textContent + '|' + document.getElementById('keyToggle').getAttribute('aria-pressed')");
  check('the keyboard works, or asks for permission', keys === '|true' || keys.includes('Input Monitoring'), keys);
  await click('keyToggle');

  // VR: what a headset does.
  await click('vrToggle');
  const address = await until("return (document.getElementById('vrMsg').textContent.match(/https:\\/\\/\\S+/) || [])[0]", 25000);
  check('shows an address for the headset', !!address, address || await text('vrMsg'));
  if (address) {
    const url = new URL(address);
    const get = (at) => execFileSync('curl', ['-ks', '-m', '10', '-w', '\n%{http_code}', at]).toString();
    check('the headset page', /Connecting[\s\S]*\n200$/.test(get(address)) && /\n404$/.test(get(`${url.origin}/000`)));
    const socket = tls.connect({ host: url.hostname, port: Number(url.port), rejectUnauthorized: false });
    socket.on('error', () => {});
    socket.write(`GET ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${url.origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\n\r\n`);
    await wait(800);
    const q = [0, 0, 0, 1];
    const timer = setInterval(() => {
      const body = Buffer.from(JSON.stringify({ devices: [{ kind: 1, used: true, p: [0, 1.6, 0], q }, { kind: 2, hand: 1, used: true, p: [-0.3, 1.2, -0.3], q }, { kind: 2, hand: 2, used: true, p: [0.3, 1.7, -0.2], q }] }));
      socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | 126, body.length >> 8, body.length & 255, 0, 0, 0, 0]), body]));
    }, 30);
    check('the avatar follows the headset', await until("return document.getElementById('vrState').textContent === 'On'", 10000), await text('vrSeen'));
    await picture('vr');
    clearInterval(timer);
    socket.destroy();
  }
  await click('vrToggle');

  await click('camToggle');
  const camera = await until("return document.getElementById('camToggle').getAttribute('aria-pressed') === 'true' && !/Starting|Loading/.test(document.getElementById('camToggle').textContent) && document.getElementById('camToggle').textContent", 90000);
  check('the camera and the tracking start', !!camera && camera !== true, `${camera} ${await text('camMsg')}`, false);
  await picture('camera');
  check('no errors on the page', !errors.length, errors.join('\n'));
  ws.close();
}
app.kill();
await wait(1500);
app.kill('SIGKILL');

// ---------- A new app takes the place of the old one ----------
try {
  const require = createRequire(import.meta.url);
  const Module = require('node:module');
  const load = Module._load;
  Module._load = (name, ...rest) => (name === 'electron' ? { app: {} } : load(name, ...rest));
  const { unpackMac, swapMac } = require('./app.js');
  const place = path.join(tmp, 'My Apps'), old = path.join(place, 'VorTuber.app'), folder = path.join(tmp, 'installer');
  fs.mkdirSync(path.join(old, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(old, 'Contents', 'old.txt'), 'old');
  fs.mkdirSync(folder);
  const fresh = await unpackMac(path.join(root, 'dist', 'VorTuber-Mac.zip'), folder);
  const busy = spawn('sleep', ['2']); // stands for the app that is still open
  const [program, words] = swapMac(old, fresh, busy.pid, '/bin/echo');
  const swap = spawn(program, words);
  let echoed = '';
  swap.stdout.on('data', (d) => { echoed += d; });
  await wait(700);
  const waited = fs.existsSync(path.join(old, 'Contents', 'old.txt'));
  await new Promise((ok) => swap.on('close', ok));
  execFileSync('codesign', ['--verify', '--deep', '--strict', old]);
  check('replaces itself', waited && fs.existsSync(path.join(old, 'Contents/MacOS/VorTuber')) && !fs.existsSync(path.join(old, 'Contents', 'old.txt')) && echoed.trim() === old, echoed);
  // A new one that isn't there: the old one has to come back.
  const again = spawn(...swapMac(old, path.join(folder, 'new', 'missing.app'), 999999, '/bin/echo'));
  await new Promise((ok) => again.on('close', ok));
  check('goes back when that fails', fs.existsSync(path.join(old, 'Contents/MacOS/VorTuber')));
} catch (err) { check('replaces itself', false, err.stack); }

console.log(failed ? `${failed} checks failed` : 'All good');
process.exit(failed ? 1 : 0);
