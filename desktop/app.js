// The desktop app: runs server.js, shows the control page in a window, and stays in the tray when that is closed.
// main.js starts it. This file is part of the updates.
'use strict';
const { app, BrowserWindow, Menu, Tray, nativeImage, shell, session, utilityProcess } = require('electron');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 7420;
const PAGE = `http://localhost:${PORT}`;
const KEY = crypto.randomBytes(24).toString('hex'); // the server only gives the control page to this app

// Resolves once the server is up.
function runServer(dir, data, onStop) {
  return new Promise((resolve, reject) => {
    const server = utilityProcess.fork(path.join(dir, 'server.js'), [], { stdio: 'pipe', serviceName: 'VorTuber server', env: { ...process.env, PORT: String(PORT), VORTUBER_FILES: data, VORTUBER_KEY: KEY } });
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

async function start({ dir, data }) {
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
  session.defaultSession.setPermissionRequestHandler((contents, what, answer, info) => answer(ALLOWED.includes(what) && ours(info.requestingUrl || contents.getURL())));
  session.defaultSession.setPermissionCheckHandler((contents, what, origin) => ALLOWED.includes(what) && ours(origin));

  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${PAGE}/*`] }, (request, answer) => answer({ requestHeaders: { ...request.requestHeaders, 'X-VorTuber': KEY } }));

  Menu.setApplicationMenu(null);
  const icon = nativeImage.createFromPath(path.join(dir, 'desktop', 'icon.png'));
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 560, minHeight: 480, show: false, backgroundColor: '#151617', title: 'VorTuber', icon,
    webPreferences: { backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) e.preventDefault(); });
  win.webContents.on('render-process-gone', () => { if (!quitting) win.webContents.reload(); });

  const show = () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  const tray = new Tray(icon.resize({ width: 32, height: 32, quality: 'best' }));
  tray.setToolTip('VorTuber');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open VorTuber', click: show },
    { label: 'Restart and update', click: () => { app.relaunch(); app.quit(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', show);

  // Closing the window leaves everything running.
  let told = false;
  app.on('before-quit', () => { quitting = true; });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!told) tray.displayBalloon({ title: 'VorTuber is still running', content: 'Your camera and mic stay on if you turned them on. Right-click this icon to quit.', icon });
    told = true;
  });
  app.on('will-quit', () => tray.destroy());

  // A reload while the page is still opening is fine.
  await win.loadURL(`${PAGE}/`).catch((err) => { if (err.code !== 'ERR_ABORTED') throw err; });
  show();
  return { show, win };
}

module.exports = { start };
