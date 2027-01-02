// Tries out the Linux app that build-linux.sh made: opens it, clicks through it, types, restarts it and lets one copy replace another.
// Needs a screen (xvfb-run), xdotool and, for the devices themselves, python3-evdev and sudo without a password.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vortuber-test-'));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const line = (text) => String(text).slice(0, 2500).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A');
let failed = 0;
// must: the app isn't released without it. The others depend on what GitHub's computers have, and are only shown.
function check(name, ok, detail = '', must = true) {
  if (!ok && must) failed++;
  console.log(`::${ok ? 'notice' : must ? 'error' : 'warning'} title=${ok ? 'OK' : 'Not OK'}: ${name}::${line(detail || (ok ? 'yes' : 'no'))}`);
}
const PORT = 7450;
const DEBUG = 9450;
// In a folder with a space, as people have them.
const place = path.join(tmp, 'My Apps');
fs.mkdirSync(place);
const file = path.join(place, 'VorTuber-Linux.AppImage');
fs.copyFileSync(path.join(root, 'dist/VorTuber-Linux.AppImage'), file);
fs.chmodSync(file, 0o755);

// ---------- What reads the keyboard and the mouse ----------
const reader = (command, env) => {
  const run = spawn(command[0], command.slice(1), { env: { ...process.env, ...env } });
  const r = { text: '', code: undefined, run };
  for (const s of [run.stdout, run.stderr]) s.on('data', (d) => { r.text += d; });
  run.on('close', (code) => { r.code = code; });
  return r;
};
const keys = path.join(root, 'dist/keys');
{
  const r = reader([keys], { XDG_SESSION_TYPE: 'x11', WAYLAND_DISPLAY: '' });
  await wait(800);
  r.run.stdin.write('mouse 1\n');
  await wait(300);
  for (const words of [['key', 'a'], ['key', 'Right'], ['mousemove', '300', '300'], ['mousemove', '900', '500'], ['click', '1'], ['click', '3'], ['click', '4']]) { execFileSync('xdotool', words); await wait(120); }
  r.run.stdin.write('mouse 0\n');
  await wait(300);
  execFileSync('xdotool', ['click', '1']);
  await wait(300);
  const all = ['ready', 'd 1e', 'u 1e', 'd e04d', 'u e04d', 'b 1 1', 'b 1 0', 'b 2 1', 'b 2 0', 'w 1'];
  check('keys and mouse on X11', all.every((x) => r.text.split('\n').includes(x)) && /^m 64\d 55\d 64\d 55\d /m.test(r.text) && r.text.split('\n').filter((x) => x === 'b 1 1').length === 1, r.text);
  r.run.stdin.end();
  await wait(300);
  check('the reader stops with the server', r.code === 0, String(r.code));
}
{
  const r = reader([keys], { XDG_SESSION_TYPE: 'wayland' });
  await wait(800);
  check('asks for permission on Wayland', r.code === 3 && r.text.includes('permission'), `${r.code} ${r.text}`, false);
  r.run.kill();
}
{
  spawnSync('sudo', ['modprobe', 'uinput']);
  const r = reader(['sudo', 'env', 'XDG_SESSION_TYPE=wayland', keys], {});
  await wait(800);
  r.run.stdin.write('mouse 1\n');
  const device = spawnSync('sudo', ['python3', '-c', `
import time
from evdev import UInput, ecodes as e
ui = UInput({e.EV_KEY: [e.KEY_A, e.KEY_RIGHT, e.BTN_LEFT, e.BTN_SIDE], e.EV_REL: [e.REL_X, e.REL_Y, e.REL_WHEEL]}, name='test')
time.sleep(5)
for kind, code, value in [(e.EV_KEY, e.KEY_A, 1), (e.EV_KEY, e.KEY_A, 2), (e.EV_KEY, e.KEY_A, 0), (e.EV_KEY, e.KEY_RIGHT, 1), (e.EV_KEY, e.KEY_RIGHT, 0), (e.EV_KEY, e.BTN_SIDE, 1), (e.EV_KEY, e.BTN_SIDE, 0), (e.EV_REL, e.REL_X, 192), (e.EV_REL, e.REL_WHEEL, -1), (e.EV_KEY, e.KEY_A, 1)]:
    ui.write(kind, code, value); ui.syn(); time.sleep(0.05)
time.sleep(0.3)
ui.close()
`]);
  await wait(800);
  const said = r.text.trim().split('\n');
  check('keys and mouse from the devices', ['ready', 'd e04d', 'b 4 1', 'b 4 0', 'w -1', 'm 600 500 600 500 192 0'].every((x) => said.includes(x)) && said.filter((x) => x === 'd 1e').length === 2 && said.filter((x) => x === 'u 1e').length === 2, `${r.text}\n${device.stderr}`, device.status === 0);
  r.run.stdin.end();
}

// ---------- The app ----------
const env = { ...process.env, PORT: String(PORT), VORTUBER_DATA: path.join(tmp, 'data'), VORTUBER_VIDEOS: path.join(tmp, 'videos'), XDG_SESSION_TYPE: 'x11' };
const app = spawn(file, [`--remote-debugging-port=${DEBUG}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], { env, detached: true });
let said = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => { said = (said + d).slice(-4000); });
const up = () => fetch(`http://localhost:${PORT}/overlay.html`).then((r) => r.ok, () => false);
const untilUp = async (want, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await up() === want) return true; await wait(150); } return false; };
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
  check('knows that it is Linux', /Linux/.test(await run('return navigator.platform')));
  check('the page for OBS', await up());
  const sandbox = execFileSync('ps', ['-eo', 'args']).toString().split('\n').find((l) => l.includes(`--remote-debugging-port=${DEBUG}`) && l.includes('--no-sandbox'));
  console.log(`The sandbox is ${sandbox ? 'off, because this system does not allow it' : 'on'}`);
  await picture('open');

  // The app reads keys, and its pages hear about them.
  await run("window.heard = []; const w = new WebSocket('ws://' + location.host + '/ws'); w.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'key') heard.push(m.code + m.down); }");
  await click('keyToggle');
  const on = await until("return document.getElementById('keyState').textContent === 'On'", 10000);
  execFileSync('xdotool', ['key', 'a']);
  await wait(600);
  const heard = await run('return heard.join()');
  check('the avatar types along', on && heard === '1etrue,1efalse', `${heard} ${await text('keyMsg')}`);
  await picture('keyboard');
  await click('keyToggle');

  await click('vrToggle');
  const address = await until("return (document.getElementById('vrMsg').textContent.match(/https:\\/\\/\\S+/) || [])[0]", 25000);
  check('shows an address for the headset', !!address, address || await text('vrMsg'));
  if (address) check('the headset page', /Connecting[\s\S]*\n200$/.test(execFileSync('curl', ['-ks', '-m', '10', '-w', '\n%{http_code}', address]).toString()));
  await click('vrToggle');

  await click('camToggle');
  const camera = await until("return document.getElementById('camToggle').getAttribute('aria-pressed') === 'true' && !/Starting|Loading/.test(document.getElementById('camToggle').textContent) && document.getElementById('camToggle').textContent", 90000);
  check('the camera and the tracking start', !!camera, `${camera} ${await text('camMsg')}`, false);
  await picture('camera');
  check('no errors on the page', !errors.length, errors.join('\n'));

  // Restarting opens the same file again, and the entry in the menu can close it.
  run("window.open('vortuber:update')").catch(() => {});
  const closed = await untilUp(false, 20000);
  check('restarts', closed && await untilUp(true, 60000));
  await wait(3000);
  spawnSync(file, ['--quit'], { env, timeout: 30000 });
  check('quits from the menu', await untilUp(false, 15000));
}
try { process.kill(-app.pid, 'SIGKILL'); } catch { /* it's closed already */ }

// ---------- A new file takes the place of the old one ----------
try {
  const require = createRequire(import.meta.url);
  const Module = require('node:module');
  const load = Module._load;
  Module._load = (name, ...rest) => (name === 'electron' ? { app: {} } : load(name, ...rest));
  const { swapLinux } = require('./app.js');
  const old = path.join(place, 'Old one.AppImage'), fresh = path.join(tmp, 'setup.AppImage');
  const script = (word) => `#!/bin/sh\necho ${word}\n`;
  fs.writeFileSync(old, script('old'), { mode: 0o755 });
  fs.writeFileSync(fresh, script('new'));
  const swap = async (...words) => { const r = spawn(...swapLinux(...words)); let t = ''; r.stdout.on('data', (d) => { t += d; }); await new Promise((ok) => r.on('close', ok)); return t.trim(); };
  const busy = spawn('sleep', ['1.5']); // stands for the app that is still open
  const first = swap(old, fresh, busy.pid);
  await wait(600);
  const waited = fs.readFileSync(old, 'utf8') === script('old');
  check('replaces itself', waited && await first === 'new' && fs.readdirSync(place).length === 2);
  check('keeps the old one when that fails', await swap(old, path.join(tmp, 'missing'), 999999) === 'new' && fs.readdirSync(place).length === 2);
} catch (err) { check('replaces itself', false, err.stack); }

console.log(failed ? `${failed} checks failed` : 'All good');
process.exit(failed ? 1 : 0);
