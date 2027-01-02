// The desktop app: runs server.js, shows the control page in a window, and stays in the tray when that is closed.
// main.js starts it. This file is part of the updates.
'use strict';
const { app, BrowserWindow, Menu, Notification, Tray, dialog, nativeImage, net, powerMonitor, shell, session, systemPreferences, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const NAME = 'VorTuber'; // in the title of the window and next to the clock. The name in Windows itself is productName in package.json.
const PORT = Number(process.env.PORT) || 7420;
const PAGE = `http://localhost:${PORT}`;
const KEY = crypto.randomBytes(24).toString('hex'); // the server only gives the control page to this app

// Resolves once the server is up.
function runServer(dir, data, onStop) {
  return new Promise((resolve, reject) => {
    const server = utilityProcess.fork(path.join(dir, 'server.js'), [], { stdio: 'pipe', serviceName: 'VorTuber server', env: { ...process.env, PORT: String(PORT), VORTUBER_FILES: data, VORTUBER_KEY: KEY, VORTUBER_VIDEOS: process.env.VORTUBER_VIDEOS || path.join(app.getPath('videos'), NAME), ...((MAC || LINUX) && { VORTUBER_KEYS: path.join(process.resourcesPath, 'keys') }) } });
    let up = false;
    let problem = '';
    const timer = setTimeout(() => { reject(new Error('The server took too long to start.')); server.kill(); }, 20000);
    server.stdout.on('data', (text) => { if (!up && String(text).includes('VorTuber is running')) { up = true; clearTimeout(timer); resolve(server); } });
    server.stderr.on('data', (text) => { problem = (problem + text).slice(-600); });
    server.on('exit', (code) => {
      clearTimeout(timer);
      if (up) return onStop();
      const busy = code === 98;
      reject(Object.assign(new Error(busy ? `VorTuber is already running somewhere else, or another program uses port ${PORT}.\n\nClose that, then open VorTuber again.` : problem || 'The server stopped.'), { code: busy ? 'BUSY' : 'FAILED' }));
    });
  });
}

// Older .exe files don't bring their own way to look for the newest commit.
async function askGitHub() {
  const r = await net.fetch('https://api.github.com/repos/igakojp/Vortuber/commits/main', { headers: { 'User-Agent': 'VorTuber', Accept: 'application/vnd.github.sha' }, cache: 'no-store', signal: AbortSignal.timeout(6000) });
  const commit = (await r.text()).trim();
  if (!r.ok || !/^[0-9a-f]{40}$/.test(commit)) throw new Error(`GitHub answered ${r.status}`);
  return commit;
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };

// Everyone updates right away, also while they are live, when the number in this file went up.
const FORCE_FILE = 'public/force-update.txt';
const FORCE_FROM = 'https://raw.githubusercontent.com/igakojp/Vortuber';
const numberIn = (text) => Number(/^\d{1,9}/.exec(text.trim())?.[0] || 0);
const IDLE = Number(process.env.VORTUBER_IDLE) || 180; // seconds without touching the PC before it restarts by itself
const WARNING = Number(process.env.VORTUBER_WARNING) || 60; // seconds between telling about it and doing it

// ---------- The .exe itself ----------
// Most of VorTuber updates as single files. What is inside the .exe (its name, icon, main.js, Electron) comes as a new
// installer from the latest release. Opening VorTuber downloads and installs it, but only when there is a newer one.
// The Mac and Linux apps come from their own releases, as a .zip and an .AppImage, and take the place of the old one.
const RELEASE = `https://github.com/igakojp/Vortuber/releases/${MAC ? 'download/mac' : LINUX ? 'download/linux' : 'latest/download'}`;
const PACKAGE = MAC ? 'VorTuber-Mac.zip' : LINUX ? 'VorTuber-Linux.AppImage' : 'VorTuber-Setup.exe';
const SETUP = MAC ? 'setup.zip' : LINUX ? 'setup.AppImage' : 'setup.exe';
const builtAt = () => readJson(path.join(process.resourcesPath, 'vortuber', 'build.json')).built || 0;
const macApp = () => path.resolve(process.resourcesPath, '..', '..'); // VorTuber.app
const appImage = () => process.env.APPIMAGE || ''; // the file on Linux that was opened
const canReplace = () => app.isPackaged && !process.env.VORTUBER_DATA && (!MAC || canMove(macApp())) && (!LINUX || (!!appImage() && canMove(appImage()))); // not while trying things out
// Not when it was opened from the .dmg, or from a place macOS made up because it wasn't moved to Applications yet.
function canMove(bundle) {
  if (bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) return false;
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); return true; } catch { return false; }
}

async function hashOf(file) {
  const hash = crypto.createHash('sha256');
  for await (const part of fs.createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}

let getting = null; // one download at a time
let damaged = ''; // don't keep downloading an installer that isn't right

// True once a newer installer is complete and ready to run.
async function getInstaller(data, onProgress) {
  if (!canReplace()) return false;
  const r = await net.fetch(`${RELEASE}/app.json`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!r.ok) return false; // a release from before this existed
  const { built, sha256 } = await r.json();
  if (!Number.isFinite(built) || !/^[0-9a-f]{64}$/.test(sha256) || built <= builtAt() || sha256 === damaged) return false;
  const folder = path.join(data, 'installer');
  const ready = readJson(path.join(folder, 'ready.json'));
  if (ready.sha256 === sha256) return ready.tries < 2;
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const file = await net.fetch(`${RELEASE}/${PACKAGE}`, { cache: 'no-store', signal: AbortSignal.timeout(30 * 60000) });
  if (!file.ok) throw new Error(`GitHub answered ${file.status}`);
  const setup = path.join(folder, SETUP);
  const total = Number(file.headers.get('content-length')) || 120e6;
  let done = 0;
  const count = new Transform({ transform(part, _, next) { done += part.length; onProgress(Math.min(1, done / total)); next(null, part); } });
  await pipeline(Readable.fromWeb(file.body), count, fs.createWriteStream(setup));
  if (await hashOf(setup) !== sha256) { damaged = sha256; throw new Error('the installer arrived damaged'); }
  fs.writeFileSync(path.join(folder, 'ready.json'), JSON.stringify({ built, sha256, tries: 0 }));
  return true;
}

let onProgress = () => {};
const newInstaller = (data) => (getting ||= getInstaller(data, (p) => onProgress(p)).finally(() => { getting = null; }));

// Unpacks the new Mac app, and gives its path once it's complete.
async function unpackMac(zip, folder) {
  const run = promisify(execFile);
  const into = path.join(folder, 'new');
  fs.rmSync(into, { recursive: true, force: true });
  await run('/usr/bin/ditto', ['-x', '-k', zip, into]);
  const name = fs.readdirSync(into).find((n) => n.endsWith('.app'));
  if (!name) throw new Error('there is no app in it');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', path.join(into, name)]);
  return path.join(into, name);
}
// Waits until this app is closed, puts the new one in its place and opens it. If that fails, the old one comes back.
const SWAP = 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; rm -rf "$4"; if mv "$2" "$4"; then mv "$3" "$2" && rm -rf "$4" || { rm -rf "$2"; mv "$4" "$2"; }; fi; exec "$5" "$2"';
const swapMac = (bundle, fresh, pid = process.pid, open = '/usr/bin/open') => ['/bin/sh', ['-c', SWAP, 'sh', String(pid), bundle, fresh, path.join(path.dirname(fresh), 'old.app'), open]];

// Without the folders of this app, which are gone by the time another program looks there.
function cleanEnv() {
  const env = { ...process.env };
  for (const name of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) delete env[name];
  for (const name of ['PATH', 'XDG_DATA_DIRS']) if (env[name] && process.env.APPDIR) env[name] = env[name].split(':').filter((p) => p && !p.startsWith(process.env.APPDIR)).join(':');
  return env;
}
// Waits until this app is closed and opens the .AppImage again, with a new one in its place if there is one.
const SWAP_LINUX = 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; if [ -n "$3" ]; then cp "$3" "$2.new" && chmod +x "$2.new" && mv -f "$2.new" "$2" || rm -f "$2.new"; fi; exec "$2"';
const swapLinux = (file, fresh = '', pid = process.pid) => ['/bin/sh', ['-c', SWAP_LINUX, 'sh', String(pid), file, fresh]];

// Puts VorTuber in the menu with the other programs. An .AppImage is only a file, so nothing else does that.
function addToMenu(data, icon) {
  const file = appImage();
  if (!LINUX || !file || process.env.VORTUBER_DATA) return;
  try {
    const picture = path.join(data, 'icon.png');
    fs.copyFileSync(icon, picture);
    const exec = `"${file.replace(/(["`$\\])/g, '\\$1').replaceAll('\\', '\\\\').replaceAll('%', '%%')}"`;
    const text = `[Desktop Entry]\nType=Application\nName=${NAME}\nComment=Move a Vortex avatar with your webcam\nExec=${exec}\nTryExec=${file.replaceAll('\\', '\\\\')}\nIcon=${picture}\nCategories=AudioVideo;\nTerminal=false\nActions=quit;\n\n[Desktop Action quit]\nName=Quit\nExec=${exec} --quit\n`;
    const entry = path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'applications', 'vortuber.desktop');
    if (fs.existsSync(entry) && fs.readFileSync(entry, 'utf8') === text) return;
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, text);
  } catch { /* it works without */ }
}

// Runs the installer that is ready, which opens VorTuber again when it's done. An installer gets two tries.
async function install(data) {
  if (!canReplace()) return false;
  const folder = path.join(data, 'installer');
  const setup = path.join(folder, SETUP);
  const ready = readJson(path.join(folder, 'ready.json'));
  try {
    if (!(ready.built > builtAt()) || await hashOf(setup) !== ready.sha256) { fs.rmSync(folder, { recursive: true, force: true }); return false; }
    if (ready.tries >= 2) return false;
    fs.writeFileSync(path.join(folder, 'ready.json'), JSON.stringify({ ...ready, tries: ready.tries + 1 }));
    const [program, words] = MAC ? swapMac(macApp(), await unpackMac(setup, folder)) : LINUX ? swapLinux(appImage(), setup) : [setup, ['--updated', '--force-run']];
    await new Promise((ok, no) => {
      const run = spawn(program, words, { detached: true, stdio: 'ignore', ...(LINUX && { env: cleanEnv() }) });
      run.once('spawn', () => { run.unref(); ok(); });
      run.once('error', no);
    });
    return true;
  } catch { return false; } // open the version that's here
}

// A Mac app only updates itself and keeps its permissions when it's in Applications.
async function moveToApplications() {
  if (!MAC || !app.isPackaged || process.env.VORTUBER_DATA || app.isInApplicationsFolder()) return false;
  const { response } = await dialog.showMessageBox({ type: 'question', message: 'Move VorTuber to Applications?', detail: 'It can only update itself from there.', buttons: ['Move it', 'Not now'], defaultId: 0, cancelId: 1 });
  try { return response === 0 && app.moveToApplicationsFolder(); } catch { return false; }
}

async function start({ dir, data, newest = askGitHub }) {
  if (LINUX && process.argv.includes('--quit')) { app.exit(0); return new Promise(() => {}); } // from the menu, while it isn't open
  if (await moveToApplications()) return new Promise(() => {}); // it opens again from there
  // main.js still shows its little window here, so the progress goes there.
  const box = BrowserWindow.getAllWindows()[0];
  let shown = '';
  onProgress = (p) => {
    const text = `Updating… ${Math.round(p * 100)}%`;
    if (text !== shown && box && !box.isDestroyed()) box.webContents.executeJavaScript(`document.getElementById('t').textContent = ${JSON.stringify(text)}`).catch(() => {});
    shown = text;
  };
  // With slow internet VorTuber opens after a while. The download goes on, and the next opening installs it.
  await Promise.race([newInstaller(data).catch(() => {}), new Promise((ok) => setTimeout(ok, 3 * 60000))]);
  onProgress = () => {};
  if (await install(data)) { app.exit(0); return new Promise(() => {}); }
  let quitting = false;
  let restarts = 0;
  const keepRunning = () => {
    if (quitting) return;
    if (++restarts > 5) return app.quit();
    setTimeout(() => runServer(dir, data, keepRunning).catch(() => keepRunning()), 500);
  };
  await runServer(dir, data, keepRunning);

  // The control page may use the camera, the mic and copying. Nothing else may.
  const ALLOWED = ['media', 'clipboard-sanitized-write'];
  const ours = (url) => { try { return new URL(url).origin === PAGE; } catch { return false; } };
  session.defaultSession.setPermissionRequestHandler((contents, what, answer, info) => {
    const ok = ALLOWED.includes(what) && ours(info.requestingUrl || contents.getURL());
    if (!MAC || !ok || what !== 'media' || process.env.VORTUBER_DATA) return answer(ok);
    // macOS asks you itself, the first time.
    Promise.all((info.mediaTypes || []).map((type) => systemPreferences.askForMediaAccess(type === 'video' ? 'camera' : 'microphone'))).then((all) => answer(all.every(Boolean)), () => answer(false));
  });
  session.defaultSession.setPermissionCheckHandler((contents, what, origin) => ALLOWED.includes(what) && ours(origin));

  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${PAGE}/*`] }, (request, answer) => answer({ requestHeaders: { ...request.requestHeaders, 'X-VorTuber': KEY } }));

  // On a Mac, copying and pasting only work with a menu that has them.
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  const icon = nativeImage.createFromPath(path.join(dir, 'desktop', 'icon.png'));
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 560, minHeight: 480, show: false, backgroundColor: '#151617', title: `${NAME} ${app.getVersion()}`, icon,
    webPreferences: { backgroundThrottling: false },
  });
  win.on('page-title-updated', (e) => e.preventDefault()); // keep the version in the title
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'vortuber:update') restart();
    else if (url === 'vortuber:check') check();
    else if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) e.preventDefault(); });
  win.webContents.on('render-process-gone', () => { if (!quitting) win.webContents.reload(); });

  const show = () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (Date.now() - checkedAt > 30000) check(); };
  const restart = () => {
    // An .AppImage is unpacked somewhere else every time, so the file itself has to be opened again.
    if (LINUX && appImage()) { const [program, words] = swapLinux(appImage()); spawn(program, words, { detached: true, stdio: 'ignore', env: cleanEnv() }).unref(); } else app.relaunch();
    app.quit();
  };
  // VorTuber.exe was opened while it already runs, often only in the tray. That gets a new version too, unless the
  // camera, the mic or a VR headset is on: then you may be live, so it only tells you about it.
  const openAgain = async () => {
    checkedAt = Date.now();
    show();
    await check();
    if (news.state !== 'new' || quitting) return;
    const busy = await win.webContents.executeJavaScript("['camToggle', 'micToggle', 'recToggle'].some((id) => document.getElementById(id).getAttribute('aria-pressed') === 'true') || !!document.querySelector('#vrToggle.live')").catch(() => true);
    if (!busy) restart();
  };
  const small = (size) => icon.resize({ width: size, height: size, quality: 'best' });
  const trayIcon = MAC ? nativeImage.createEmpty() : small(32);
  if (MAC) for (const scaleFactor of [1, 2]) trayIcon.addRepresentation({ scaleFactor, width: 18 * scaleFactor, height: 18 * scaleFactor, buffer: small(18 * scaleFactor).toPNG() });
  const tray = new Tray(trayIcon);
  tray.setToolTip(`${NAME} ${app.getVersion()}`);
  const menu = (label) => tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Open ${NAME}`, click: show },
    { label, click: restart },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
  menu('Restart and update');
  if (!MAC) tray.on('click', show); // on a Mac a click opens the menu

  // Closing the window leaves everything running.
  let told = false;
  let finished = false;
  app.on('before-quit', (e) => {
    quitting = true;
    if (finished || win.isDestroyed()) return;
    e.preventDefault(); // a recording that still runs is finished first
    Promise.race([win.webContents.executeJavaScript('window.endRecording?.()'), new Promise((ok) => setTimeout(ok, 8000))])
      .catch(() => {}).finally(() => { finished = true; app.quit(); });
  });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!told && LINUX) new Notification({ title: `${NAME} is still running`, body: 'Your camera and mic stay on if you turned them on. Open it again to see the window. To quit, right-click its icon.', icon }).show();
    else if (!told && !MAC) tray.displayBalloon({ title: `${NAME} is still running`, content: 'Your camera and mic stay on if you turned them on. Right-click this icon to quit.', icon });
    told = true;
  });
  app.on('will-quit', () => tray.destroy());

  // Look for a new version while it runs too. It's only installed at a restart, so it never interrupts anything.
  const have = /^[0-9a-f]{40}$/.test(path.basename(dir)) ? path.basename(dir) : readJson(path.join(dir, 'build.json')).commit;
  let checkedAt = 0;
  let news = { state: 'checking', app: app.getVersion(), version: String(have || '').slice(0, 7) };
  const tell = (state) => {
    news = { ...news, state, soon: warnedAt > 0 };
    if (!win.isDestroyed()) win.webContents.executeJavaScript(`window.showUpdate?.(${JSON.stringify(news)})`).catch(() => {});
  };
  let installer = false; // a newer .exe is ready
  async function checkInstaller() {
    if (installer) return;
    try {
      installer = await newInstaller(data);
      if (installer) { menu('Restart and update (new version)'); tell('new'); }
    } catch { /* the next check tries again */ }
  }
  // Updates by itself. While you use the PC or are live it waits, unless the new version is one that everyone needs now.
  const autoFile = path.join(data, 'auto.json'), resumeFile = path.join(data, 'resume.json');
  let wanted = ''; // the newest commit
  let urgent = false;
  let warnedAt = 0;
  async function autoUpdate() {
    if (news.state !== 'new' || quitting || win.isDestroyed()) return;
    const now = await win.webContents.executeJavaScript('window.whatIsOn?.()').catch(() => null);
    if (!now || now.recording) return; // a recording is never cut off
    // When a version doesn't arrive, it only tries once more, half an hour later.
    const tried = readJson(autoFile), key = `${wanted} ${installer}`, tries = tried.key === key ? tried.tries : 0;
    if (tries >= 2 || (tries && Date.now() - tried.at < 30 * 60000)) return;
    if (urgent && !warnedAt) {
      warnedAt = Date.now();
      tell('new');
      const text = { title: `${NAME} restarts in a minute`, body: 'There is a new version that everyone needs. What you have on comes back by itself.' };
      if (MAC || LINUX) new Notification({ ...text, icon }).show(); else tray.displayBalloon({ title: text.title, content: text.body, icon });
      setTimeout(autoUpdate, WARNING * 1000 + 100);
    }
    if (urgent ? Date.now() - warnedAt < WARNING * 1000 : now.camera || now.mic || now.vr || powerMonitor.getSystemIdleTime() < IDLE) return;
    fs.writeFileSync(autoFile, JSON.stringify({ key, tries: tries + 1, at: Date.now() }));
    fs.writeFileSync(resumeFile, JSON.stringify({ at: Date.now(), window: !win.isVisible() ? 'hidden' : win.isMinimized() ? 'minimized' : 'open', on: now }));
    restart();
  }
  setInterval(autoUpdate, 30000);
  async function isUrgent(commit) {
    const r = await net.fetch(`${FORCE_FROM}/${commit}/${FORCE_FILE}`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (!r.ok) return false;
    let mine = 0;
    try { mine = numberIn(fs.readFileSync(path.join(dir, FORCE_FILE), 'utf8')); } catch { /* from before this existed */ }
    return numberIn(await r.text()) > mine;
  }
  async function check() {
    checkInstaller();
    checkedAt = Date.now();
    if (news.state !== 'new') tell('checking');
    try {
      const commit = await newest();
      const { bad } = readJson(path.join(data, 'version.json')); // one that didn't start
      const isNew = installer || (commit !== have && commit !== bad);
      menu(isNew ? 'Restart and update (new version)' : 'Restart and update');
      tell(isNew ? 'new' : 'same');
      wanted = commit;
      if (isNew && commit !== have && commit !== bad && !urgent) urgent = await isUrgent(commit).catch(() => false);
      autoUpdate();
    } catch { if (news.state !== 'new') tell('failed'); }
  }
  // While nobody can see the window, the page doesn't draw the avatar, which saves a lot of power.
  const tellSight = () => { if (!win.isDestroyed()) win.webContents.executeJavaScript(`window.setInSight?.(${win.isVisible() && !win.isMinimized()})`).catch(() => {}); };
  for (const change of ['show', 'hide', 'minimize', 'restore']) win.on(change, tellSight);
  win.webContents.on('did-finish-load', () => { tell(news.state); tellSight(); });
  setInterval(check, 5 * 60000);

  // A reload while the page is still opening is fine.
  await win.loadURL(`${PAGE}/`).catch((err) => { if (err.code !== 'ERR_ABORTED') throw err; });
  // After updating by itself everything is like it was before.
  const before = readJson(resumeFile);
  fs.rmSync(resumeFile, { force: true });
  if (Date.now() - before.at < 10 * 60000) {
    win.webContents.executeJavaScript(`window.turnOnAgain?.(${JSON.stringify(before.on)})`).catch(() => {});
    if (before.window === 'minimized') win.minimize();
    else if (before.window === 'open') win.showInactive();
    check();
  } else show();
  app.on('activate', show); // a click on it in the Dock
  if (LINUX) app.on('second-instance', (e, words) => { if (words.includes('--quit')) app.quit(); }); // not every desktop shows the tray
  addToMenu(data, path.join(dir, 'desktop', 'icon.png'));
  return { show: openAgain, win };
}

module.exports = { start, unpackMac, swapMac, swapLinux };
